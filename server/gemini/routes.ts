import { randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type {
  GeminiAccountConfig,
  GeminiAccountStatus,
  GeminiAccountViewModel,
  GeminiOAuthStatusResult
} from '../../shared/types.js';
import {
  deleteGeminiAccount,
  getGeminiAccountById,
  getGeminiAccounts,
  maskGeminiToken,
  revealGeminiToken,
  upsertGeminiAccount
} from './accountStore.js';
import {
  GEMINI_OAUTH_TOKEN_URL,
  GEMINI_PROBE_TIMEOUT_MS,
  deleteCachedGeminiStatus,
  fetchGeminiQuota,
  formatGeminiModelDisplayName,
  getCachedGeminiStatus,
  isValidCloudProjectId,
  resolveOAuthClientCredentials,
  testGeminiModel,
  type FetchLike
} from './geminiProbe.js';
import { classifyHealthStatus, recordHealthLog } from '../history/store.js';
import { requireLoopback } from '../middleware/origin.js';
import { readAgyUsage } from './agyUsage.js';

const GOOGLE_OAUTH_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
const GOOGLE_OAUTH_SCOPES =
  'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/userinfo.email';
const DEFAULT_OAUTH_CALLBACK_PORT = 8085;
const OAUTH_CALLBACK_PATH = '/oauth2callback';
const OAUTH_SESSION_TTL_MS = 5 * 60 * 1000;

const DEFAULT_GEMINI_MODELS = [
  { key: 'gemini-3.1-pro', name: 'Gemini 3.1 Pro' },
  { key: 'gemini-3-flash', name: 'Gemini 3 Flash' },
  { key: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
  { key: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' }
];

const upsertGeminiAccountSchema = z.object({
  id: z.string().trim().min(1).optional(),
  label: z.string().trim().min(1, 'Label akun wajib diisi.'),
  email: z.string().trim().optional(),
  accessToken: z.string().trim().optional(),
  refreshToken: z.string().trim().optional(),
  clientId: z.string().trim().optional(),
  clientSecret: z.string().trim().optional(),
  expiryDate: z.number().optional(),
  projectId: z.string().trim().optional()
});

const startOAuthSchema = z.object({
  label: z.string().trim().optional()
});

const exchangeOAuthSchema = z.object({
  label: z.string().trim().optional(),
  callbackUrlOrCode: z.string().trim().min(1, 'URL redirect atau kode OAuth wajib diisi.'),
  state: z.string().trim().optional()
});

const testGeminiModelSchema = z.object({
  accountId: z.string().trim().min(1),
  modelKey: z.string().trim().min(1),
  prompt: z.string().trim().min(1)
});

interface OAuthPendingSession {
  state: string;
  status: 'pending' | 'success' | 'error';
  label?: string;
  redirectUri: string;
  createdAt: number;
  account?: GeminiAccountViewModel;
  errorMessage?: string;
}

export interface RegisterGeminiRoutesOptions {
  fetchImpl?: FetchLike;
  callbackPort?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return undefined;
}

function decodeEmailFromIdToken(idToken: unknown): string | undefined {
  if (typeof idToken !== 'string') return undefined;
  const parts = idToken.split('.');
  if (parts.length < 2) return undefined;
  try {
    const payload: unknown = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return isRecord(payload) ? asString(payload.email) : undefined;
  } catch {
    return undefined;
  }
}

function slugifyAccountId(seed: string): string {
  const base = seed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const suffix = Date.now().toString(36).slice(-4);
  return `${base || 'gemini-account'}-${suffix}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderCallbackHtml(title: string, message: string, autoCloseMs = 300): string {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #020617;
      color: #f8fafc;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    .card {
      max-width: 420px;
      padding: 28px 32px;
      border-radius: 16px;
      border: 1px solid rgba(148, 163, 184, 0.25);
      background: rgba(15, 23, 42, 0.9);
      text-align: center;
    }
    h1 { font-size: 18px; margin: 0 0 10px; }
    p { font-size: 14px; color: #94a3b8; margin: 0; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(message)}</p>
  </div>
  <script>
    setTimeout(function () { window.close(); }, ${autoCloseMs});
  </script>
</body>
</html>`;
}

export function extractOAuthCallbackParams(
  callbackUrlOrCode: string,
  defaultRedirectUri: string
): { code: string; state?: string; redirectUri: string } | null {
  const trimmed = callbackUrlOrCode.trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const code = parsed.searchParams.get('code')?.trim();
      if (!code) return null;
      const state = parsed.searchParams.get('state')?.trim() || undefined;
      const redirectUri = `${parsed.origin}${parsed.pathname}`;
      return { code, state, redirectUri };
    } catch {
      return null;
    }
  }

  if (trimmed.includes('code=')) {
    const queryPart = trimmed.includes('?') ? trimmed.slice(trimmed.indexOf('?') + 1) : trimmed;
    const params = new URLSearchParams(queryPart);
    const code = params.get('code')?.trim();
    if (!code) return null;
    const state = params.get('state')?.trim() || undefined;
    return { code, state, redirectUri: defaultRedirectUri };
  }

  return { code: trimmed, redirectUri: defaultRedirectUri };
}

export function buildGeminiAccountViewModel(
  account: GeminiAccountConfig,
  status?: GeminiAccountStatus
): GeminiAccountViewModel {
  const modelMap = new Map<string, string>();

  // Gabungkan semua model dinamis yang dikembalikan Antigravity (fetchAvailableModels & retrieveUserQuota)
  for (const model of status?.availableModels ?? []) {
    if (!model.key.startsWith('tab_')) {
      modelMap.set(model.key, model.name);
    }
  }
  for (const bucket of status?.buckets ?? []) {
    if (!bucket.modelId.startsWith('tab_') && !modelMap.has(bucket.modelId)) {
      modelMap.set(
        bucket.modelId,
        bucket.displayName || formatGeminiModelDisplayName(bucket.modelId)
      );
    }
  }

  // Sertakan fallback model bawaan Antigravity bila daftar masih kosong atau melengkapi model dasar
  for (const def of DEFAULT_GEMINI_MODELS) {
    if (!modelMap.has(def.key)) {
      modelMap.set(def.key, def.name);
    }
  }

  return {
    id: account.id,
    label: account.label,
    email: account.email,
    ...(isValidCloudProjectId(account.projectId) ? { projectId: account.projectId } : {}),
    source: account.source,
    maskedToken: maskGeminiToken(account.accessToken || account.refreshToken),
    hasRefreshToken: Boolean(account.refreshToken),
    models: Array.from(modelMap.entries()).map(([key, name]) => ({ key, name })),
    ...(status ? { status } : {})
  };
}

async function exchangeAuthorizationCode(params: {
  code: string;
  redirectUri: string;
  label?: string;
  fetchImpl: FetchLike;
}): Promise<GeminiAccountViewModel> {
  const { clientId, clientSecret } = resolveOAuthClientCredentials();
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code: params.code,
    client_id: clientId,
    redirect_uri: params.redirectUri
  });
  if (clientSecret) {
    form.set('client_secret', clientSecret);
  }

  const tokenRes = await params.fetchImpl(GEMINI_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    signal: AbortSignal.timeout(GEMINI_PROBE_TIMEOUT_MS)
  });

  if (!tokenRes.ok) {
    let detail = `HTTP ${tokenRes.status}`;
    try {
      const errBody: unknown = await tokenRes.json();
      if (isRecord(errBody)) {
        detail =
          asString(errBody.error_description) ??
          asString(errBody.error) ??
          detail;
      }
    } catch {
      // Gunakan fallback status code
    }
    throw new Error(`Gagal menukar kode OAuth Google: ${detail}`);
  }

  const tokenBody: unknown = await tokenRes.json();
  if (!isRecord(tokenBody)) {
    throw new Error('Respons token OAuth Google tidak valid.');
  }

  const accessToken = asString(tokenBody.access_token);
  if (!accessToken) {
    throw new Error('Google OAuth tidak mengembalikan access_token.');
  }

  const refreshToken = asString(tokenBody.refresh_token) ?? '';
  const expiresInSec = asNumber(tokenBody.expires_in) ?? 3600;
  const expiryDate = Date.now() + expiresInSec * 1000;

  let email = decodeEmailFromIdToken(tokenBody.id_token);
  try {
    const userInfoRes = await params.fetchImpl(GOOGLE_USERINFO_URL, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(GEMINI_PROBE_TIMEOUT_MS)
    });
    if (userInfoRes.ok) {
      const userInfoBody: unknown = await userInfoRes.json();
      if (isRecord(userInfoBody)) {
        email = asString(userInfoBody.email) ?? email;
      }
    }
  } catch {
    // Tetap lanjut meski userinfo gagal
  }

  // Jika akun OAuth dengan email yang sama sudah terdaftar, perbarui token-nya
  const existingAccounts = await getGeminiAccounts();
  const existingByEmail = email
    ? existingAccounts.find(
        (acc) => acc.email?.toLowerCase() === email!.toLowerCase() && acc.source === 'google-oauth'
      )
    : undefined;

  const resolvedLabel =
    params.label?.trim() || existingByEmail?.label || email || 'Google AI Pro';
  const id = existingByEmail?.id ?? slugifyAccountId(email || resolvedLabel);

  const saved = await upsertGeminiAccount({
    id,
    label: resolvedLabel,
    email: email ?? existingByEmail?.email,
    source: 'google-oauth',
    accessToken,
    refreshToken: refreshToken || existingByEmail?.refreshToken || '',
    clientId: existingByEmail?.clientId,
    clientSecret: existingByEmail?.clientSecret,
    expiryDate,
    projectId: existingByEmail?.projectId
  });

  return buildGeminiAccountViewModel(saved, getCachedGeminiStatus(saved.id));
}

export async function registerGeminiRoutes(
  app: FastifyInstance,
  options: RegisterGeminiRoutesOptions = {}
): Promise<void> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const configuredPort =
    options.callbackPort ??
    (process.env.GEMINI_OAUTH_CALLBACK_PORT
      ? Number(process.env.GEMINI_OAUTH_CALLBACK_PORT)
      : DEFAULT_OAUTH_CALLBACK_PORT);

  const oauthSessions = new Map<string, OAuthPendingSession>();
  let callbackServer: http.Server | null = null;
  let callbackServerPort: number | null = null;
  let callbackShutdownTimer: NodeJS.Timeout | null = null;

  const cleanupExpiredSessions = () => {
    const now = Date.now();
    for (const [key, session] of oauthSessions.entries()) {
      if (now - session.createdAt > OAUTH_SESSION_TTL_MS) {
        if (session.status === 'pending') {
          session.status = 'error';
          session.errorMessage = 'Sesi login OAuth kedaluwarsa (melebihi 5 menit).';
        }
        if (now - session.createdAt > OAUTH_SESSION_TTL_MS * 2) {
          oauthSessions.delete(key);
        }
      }
    }
  };

  const hasPendingSessions = (): boolean => {
    cleanupExpiredSessions();
    for (const session of oauthSessions.values()) {
      if (session.status === 'pending') return true;
    }
    return false;
  };

  const stopCallbackServer = () => {
    if (callbackShutdownTimer) {
      clearTimeout(callbackShutdownTimer);
      callbackShutdownTimer = null;
    }
    const server = callbackServer;
    callbackServer = null;
    callbackServerPort = null;
    if (server) {
      server.close();
    }
  };

  const scheduleCallbackServerShutdown = (delayMs = OAUTH_SESSION_TTL_MS) => {
    if (callbackShutdownTimer) {
      clearTimeout(callbackShutdownTimer);
    }
    callbackShutdownTimer = setTimeout(() => {
      cleanupExpiredSessions();
      if (!hasPendingSessions()) {
        stopCallbackServer();
      } else {
        scheduleCallbackServerShutdown(OAUTH_SESSION_TTL_MS);
      }
    }, delayMs);
    callbackShutdownTimer.unref?.();
  };

  const ensureCallbackServer = async (): Promise<number> => {
    if (callbackServer && callbackServerPort !== null) {
      scheduleCallbackServerShutdown(OAUTH_SESSION_TTL_MS);
      return callbackServerPort;
    }

    const server = http.createServer((req, res) => {
      void (async () => {
        const reqUrl = new URL(req.url ?? '/', `http://localhost:${callbackServerPort ?? configuredPort}`);
        if (req.method !== 'GET' || reqUrl.pathname !== OAUTH_CALLBACK_PATH) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not Found');
          return;
        }

        const state = reqUrl.searchParams.get('state')?.trim() ?? '';
        const code = reqUrl.searchParams.get('code')?.trim() ?? '';
        const oauthError = reqUrl.searchParams.get('error')?.trim();
        const oauthErrorDesc = reqUrl.searchParams.get('error_description')?.trim();

        const session = state ? oauthSessions.get(state) : undefined;
        if (!session) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            renderCallbackHtml(
              'Sesi OAuth Tidak Valid',
              'State login tidak ditemukan atau sudah kedaluwarsa. Silakan ulangi login dari dashboard.',
              3000
            )
          );
          return;
        }

        if (oauthError) {
          session.status = 'error';
          session.errorMessage = oauthErrorDesc || `Login Google dibatalkan (${oauthError}).`;
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            renderCallbackHtml(
              'Login Google Dibatalkan',
              session.errorMessage,
              2500
            )
          );
          if (!hasPendingSessions()) {
            scheduleCallbackServerShutdown(500);
          }
          return;
        }

        if (!code) {
          session.status = 'error';
          session.errorMessage = 'Parameter code OAuth tidak ditemukan pada callback Google.';
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            renderCallbackHtml('Login Gagal', session.errorMessage, 3000)
          );
          if (!hasPendingSessions()) {
            scheduleCallbackServerShutdown(500);
          }
          return;
        }

        try {
          const account = await exchangeAuthorizationCode({
            code,
            redirectUri: session.redirectUri,
            label: session.label,
            fetchImpl
          });
          session.status = 'success';
          session.account = account;

          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            renderCallbackHtml(
              'Login berhasil!',
              'Login berhasil! Jendela ini akan tertutup otomatis...',
              250
            )
          );
        } catch (error) {
          session.status = 'error';
          session.errorMessage =
            error instanceof Error ? error.message : 'Gagal menyelesaikan autentikasi Google.';
          res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(renderCallbackHtml('Login Gagal', session.errorMessage, 3000));
        } finally {
          if (!hasPendingSessions()) {
            scheduleCallbackServerShutdown(500);
          }
        }
      })();
    });

    await new Promise<void>((resolveListen, rejectListen) => {
      server.once('error', rejectListen);
      server.listen(configuredPort, '127.0.0.1', () => {
        server.off('error', rejectListen);
        resolveListen();
      });
    });

    const address = server.address() as AddressInfo;
    callbackServer = server;
    callbackServerPort = address.port;
    scheduleCallbackServerShutdown(OAUTH_SESSION_TTL_MS);
    return address.port;
  };

  app.addHook('onClose', async () => {
    stopCallbackServer();
  });

  app.get('/api/gemini/local-cli-usage', { config: { cors: false } }, async (request, reply) => {
    const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
    if (process.env.DEPLOY_MODE === 'vps' || !loopback.includes(request.ip)) {
      return reply.code(404).send({ error: 'Sumber CLI hanya tersedia di perangkat lokal.' });
    }
    return reply.header('Cache-Control', 'no-store').send(await readAgyUsage());
  });

  app.get('/api/gemini/accounts', async (request, reply) => {
    try {
      const accounts = await getGeminiAccounts();
      const viewModels = accounts.map((account) =>
        buildGeminiAccountViewModel(account, getCachedGeminiStatus(account.id))
      );
      return reply.send({ accounts: viewModels });
    } catch (error) {
      request.log.error({ err: error }, 'Gagal membaca daftar akun Google Gemini');
      return reply.code(500).send({ error: 'Gagal membaca daftar akun Google Gemini.' });
    }
  });

  app.post('/api/gemini/oauth/start', async (request, reply) => {
    const parsed = startOAuthSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Payload start OAuth tidak valid.' });
    }

    let clientId: string;
    try {
      ({ clientId } = resolveOAuthClientCredentials());
    } catch (error) {
      request.log.error({ err: error }, 'Login OAuth Google tidak dapat dimulai.');
      return reply.code(500).send({
        error: error instanceof Error ? error.message : 'Kredensial OAuth Google belum dikonfigurasi.'
      });
    }

    cleanupExpiredSessions();

    let port = configuredPort || DEFAULT_OAUTH_CALLBACK_PORT;
    try {
      port = await ensureCallbackServer();
    } catch (error) {
      request.log.warn(
        { err: error, port },
        'Gagal menjalankan listener callback OAuth lokal; fallback tempel URL tetap tersedia.'
      );
    }

    const state = randomBytes(24).toString('hex');
    const redirectUri = `http://localhost:${port}${OAUTH_CALLBACK_PATH}`;

    oauthSessions.set(state, {
      state,
      status: 'pending',
      label: parsed.data.label || undefined,
      redirectUri,
      createdAt: Date.now()
    });

    const authParams = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      access_type: 'offline',
      prompt: 'consent',
      scope: GOOGLE_OAUTH_SCOPES,
      state
    });

    return reply.send({
      authUrl: `${GOOGLE_OAUTH_AUTH_URL}?${authParams.toString()}`,
      state,
      redirectUri
    });
  });

  app.get<{ Params: { state: string } }>(
    '/api/gemini/oauth/status/:state',
    async (request, reply) => {
      cleanupExpiredSessions();
      const session = oauthSessions.get(request.params.state);
      if (!session) {
        const result: GeminiOAuthStatusResult = {
          status: 'error',
          errorMessage: 'Sesi login OAuth tidak ditemukan atau sudah kedaluwarsa.'
        };
        return reply.send(result);
      }

      const result: GeminiOAuthStatusResult = {
        status: session.status,
        ...(session.account ? { account: session.account } : {}),
        ...(session.errorMessage ? { errorMessage: session.errorMessage } : {})
      };
      return reply.send(result);
    }
  );

  app.post('/api/gemini/oauth/exchange', async (request, reply) => {
    const parsed = exchangeOAuthSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Masukkan URL redirect Google atau kode otorisasi OAuth yang valid.'
      });
    }

    const activePort = callbackServerPort ?? (configuredPort || DEFAULT_OAUTH_CALLBACK_PORT);
    const defaultRedirectUri = `http://localhost:${activePort}${OAUTH_CALLBACK_PATH}`;
    const extracted = extractOAuthCallbackParams(
      parsed.data.callbackUrlOrCode,
      defaultRedirectUri
    );
    if (!extracted) {
      return reply.code(400).send({
        error: 'Parameter code tidak ditemukan pada URL redirect yang ditempel.'
      });
    }

    const sessionState = parsed.data.state || extracted.state;
    const matchedSession = sessionState ? oauthSessions.get(sessionState) : undefined;
    const redirectUri = matchedSession?.redirectUri ?? extracted.redirectUri;
    const label = parsed.data.label || matchedSession?.label;

    try {
      const account = await exchangeAuthorizationCode({
        code: extracted.code,
        redirectUri,
        label,
        fetchImpl
      });

      if (matchedSession) {
        matchedSession.status = 'success';
        matchedSession.account = account;
        if (!hasPendingSessions()) {
          scheduleCallbackServerShutdown(200);
        }
      }

      return reply.code(201).send({ account });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Gagal menukar kode OAuth Google.';
      if (matchedSession) {
        matchedSession.status = 'error';
        matchedSession.errorMessage = message;
      }
      return reply.code(400).send({ error: message });
    }
  });

  app.get<{ Params: { id: string } }>(
    '/api/gemini/accounts/:id/reveal-token',
    { onRequest: requireLoopback },
    async (request, reply) => {
      const token = await revealGeminiToken(request.params.id);
      if (!token) {
        return reply.code(404).send({ error: 'Akun tidak ditemukan atau access token kosong.' });
      }
      return reply.send({ accessToken: token, masked: maskGeminiToken(token) });
    }
  );

  app.post('/api/gemini/accounts', async (request, reply) => {
    const parsed = upsertGeminiAccountSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Payload akun Google Gemini tidak valid.',
        details: parsed.error.flatten()
      });
    }

    const input = parsed.data;
    const existing = input.id ? await getGeminiAccountById(input.id) : undefined;

    const accessToken = input.accessToken || existing?.accessToken || '';
    const refreshToken = input.refreshToken || existing?.refreshToken || '';

    if (!accessToken && !refreshToken) {
      return reply.code(400).send({
        error: 'Masukkan minimal Refresh Token atau Access Token.'
      });
    }

    const id = existing?.id ?? input.id ?? slugifyAccountId(input.label);
    const saved = await upsertGeminiAccount({
      id,
      label: input.label,
      email: input.email || existing?.email,
      source: existing?.source ?? 'manual',
      accessToken,
      refreshToken,
      clientId: input.clientId || existing?.clientId,
      clientSecret: input.clientSecret || existing?.clientSecret,
      expiryDate: input.expiryDate ?? existing?.expiryDate,
      projectId: input.projectId || existing?.projectId
    });

    const viewModel = buildGeminiAccountViewModel(saved, getCachedGeminiStatus(saved.id));
    return reply.code(existing ? 200 : 201).send({ account: viewModel });
  });

  app.delete<{ Params: { id: string } }>('/api/gemini/accounts/:id', async (request, reply) => {
    const deleted = await deleteGeminiAccount(request.params.id);
    if (!deleted) {
      return reply.code(404).send({ error: 'Akun Google Gemini tidak ditemukan.' });
    }
    deleteCachedGeminiStatus(request.params.id);
    return reply.send({ success: true });
  });

  app.post<{ Params: { id: string }; Querystring: { automatic?: string } }>(
    '/api/gemini/accounts/:id/refresh',
    async (request, reply) => {
      const account = await getGeminiAccountById(request.params.id);
      if (!account) {
        return reply.code(404).send({ error: 'Akun Google Gemini tidak ditemukan.' });
      }

      const automatic = request.query.automatic === 'true';
      const status = await fetchGeminiQuota(account, { forceRefresh: !automatic, maxAgeMs: 60_000, fetchImpl });
      if (!automatic) await recordHealthLog({
        providerId: account.id,
        providerName: account.label,
        source: 'gemini',
        kind: 'health-check',
        ...(typeof status.latencyMs === 'number' ? { latencyMs: status.latencyMs } : {}),
        status: classifyHealthStatus({
          success: status.online,
          errorMessage: status.errorMessage
        }),
        message: status.errorMessage
      }).catch((logError: unknown) => {
        request.log.warn({ err: logError }, 'Gagal mencatat riwayat refresh kuota Gemini');
      });
      const refreshedAccount = (await getGeminiAccountById(account.id)) ?? account;
      const viewModel = buildGeminiAccountViewModel(refreshedAccount, status);
      return reply.send({ account: viewModel, status });
    }
  );

  app.post('/api/gemini/test-model', async (request, reply) => {
    const parsed = testGeminiModelSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Body uji pesan model Gemini tidak valid.' });
    }

    try {
      const result = await testGeminiModel(
        parsed.data.accountId,
        parsed.data.modelKey,
        parsed.data.prompt,
        fetchImpl
      );
      const account = await getGeminiAccountById(parsed.data.accountId);
      await recordHealthLog({
        providerId: parsed.data.accountId,
        providerName: account?.label ?? parsed.data.accountId,
        source: 'gemini',
        kind: 'model-test',
        modelId: parsed.data.modelKey,
        latencyMs: result.latencyMs,
        status: classifyHealthStatus({
          success: result.success,
          httpStatus: result.statusCode,
          errorMessage: result.errorMessage
        }),
        httpStatus: result.statusCode,
        message: result.errorMessage
      }).catch((logError: unknown) => {
        request.log.warn({ err: logError }, 'Gagal mencatat riwayat uji model Gemini');
      });
      return reply.send(result);
    } catch (error) {
      request.log.error({ err: error }, 'Gagal menguji model Google Gemini');
      return reply.code(500).send({
        success: false,
        latencyMs: 0,
        statusCode: 500,
        errorMessage: 'Uji pesan model Gemini gagal karena kesalahan server.'
      });
    }
  });
}
