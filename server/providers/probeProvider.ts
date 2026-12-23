import dotenv from 'dotenv';
import { lookup } from 'node:dns/promises';
import { readFile } from 'node:fs/promises';
import { BlockList, isIP } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  extractReplyText,
  extractReplyTextFromSse,
  summarizeRawJsonResponse
} from '../../shared/extractReplyText.js';
import {
  EXCLUDED_PROVIDERS,
  type OpenCodeConfigFile,
  type OpenCodeProviderConfig,
  type ProviderQuota,
  type ProviderStatusInfo,
  type QuotaSource,
  type TestConnectionPayload,
  type TestConnectionResult,
  type TestModelMessagePayload,
  type TestModelMessageResult
} from '../../shared/types.js';
import {
  fetchQuotaFromApis,
  inspectQuotaHeaders,
  QUOTA_API_TIMEOUT_MS
} from '../services/quotaAutoFetcher.js';

export type { ProviderQuota };

export const PROBE_TIMEOUT_MS = 8000;
export const QUOTA_PROBE_TIMEOUT_MS = 5000;
const ONE_API_QUOTA_DIVISOR = 500000;

export interface ProbeTarget {
  id: string;
  name: string;
  baseURL?: string;
  apiKey?: string;
  headers: Record<string, string>;
}

export interface BillingProbeData extends ProviderQuota {
  remainingCredits?: number;
  totalCredits?: number;
  usedCredits?: number;
  creditUnit: string;
}

export interface AutoQuotaResult {
  quotaSource: QuotaSource;
  remainingCredits?: number;
  totalCredits?: number;
  usedCredits?: number;
  creditUnit?: string;
  rateLimitRemaining?: string;
  quota?: ProviderQuota;
  /** `false` = tidak ada data saldo/kuota dari metode apa pun. */
  hasQuota?: boolean;
}

export interface ProviderProbeResult extends ProviderStatusInfo {
  checkedAt: string;
  online: boolean;
  latencyMs?: number;
  httpStatus?: number;
  quotaSource: QuotaSource;
  quota?: ProviderQuota;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

type Env = Record<string, string | undefined>;

const ENV_REF = /^\{env:([A-Za-z_][A-Za-z0-9_]*)\}$/;
const BLOCKED_NETWORKS = new BlockList();

for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4]
] as const) {
  BLOCKED_NETWORKS.addSubnet(network, prefix, 'ipv4');
}

for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['::ffff:0:0', 96],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
  ['2001:db8::', 32]
] as const) {
  BLOCKED_NETWORKS.addSubnet(network, prefix, 'ipv6');
}

// ---------- Konfigurasi ----------

export function resolveConfigDir(env: Env = process.env): string {
  return env.OPENCODE_CONFIG_DIR?.trim() || path.join(os.homedir(), '.config', 'opencode');
}

// Nilai berformat {env:NAMA} diambil dari environment; nilai lain dipakai apa adanya.
export function resolveSecret(value: string | undefined, env: Env): string | undefined {
  if (!value) return undefined;
  const match = ENV_REF.exec(value.trim());
  if (!match) return value;
  return env[match[1]] || undefined;
}

function resolveHeaders(value: unknown, env: Env): Record<string, string> {
  if (!value || typeof value !== 'object') return {};
  const headers: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw !== 'string') continue;
    const resolved = resolveSecret(raw, env);
    if (resolved !== undefined) headers[key] = resolved;
  }
  return headers;
}

export function toProbeTargets(config: OpenCodeConfigFile, env: Env): ProbeTarget[] {
  const providers: Record<string, OpenCodeProviderConfig> =
    config.providers ?? config.provider ?? {};
  const excluded = new Set<string>(EXCLUDED_PROVIDERS);

  return Object.entries(providers)
    .filter(([id]) => !excluded.has(id))
    .map(([id, provider]) => {
      const rawBaseURL =
        provider.settings?.baseURL ?? provider.options?.baseURL ?? provider.baseURL;
      const rawApiKey =
        provider.settings?.apiKey ?? provider.options?.apiKey ?? provider.apiKey;
      const envFallbackKey = (provider.env ?? [])
        .map((envName) => env[envName])
        .find((val): val is string => typeof val === 'string' && val.length > 0);
      const resolvedApiKey =
        resolveSecret(rawApiKey, env) ??
        (rawApiKey && /^env:([A-Za-z_][A-Za-z0-9_]*)$/.test(rawApiKey.trim())
          ? env[rawApiKey.trim().slice(4)] || undefined
          : undefined) ??
        envFallbackKey;

      return {
        id,
        name: provider.name ?? id,
        baseURL: resolveSecret(rawBaseURL, env),
        apiKey: resolvedApiKey,
        headers: {
          ...resolveHeaders(provider.settings?.headers, env),
          ...resolveHeaders(provider.options?.headers, env),
          ...resolveHeaders(provider.headers, env)
        }
      };
    });
}

async function readOptionalFile(filePath: string): Promise<string | undefined> {
  try {
    return await readFile(filePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

export async function loadProbeTargets(configDir: string = resolveConfigDir()): Promise<ProbeTarget[]> {
  const [rawConfig, rawEnv] = await Promise.all([
    readFile(path.join(configDir, 'opencode.json'), 'utf8'),
    readOptionalFile(path.join(configDir, '.env'))
  ]);
  const fileEnv = rawEnv ? dotenv.parse(rawEnv) : {};
  // Sama seperti dotenv: variabel yang sudah ada di process.env tidak ditimpa .env.
  return toProbeTargets(JSON.parse(rawConfig) as OpenCodeConfigFile, { ...fileEnv, ...process.env });
}

async function loadConnectionEnvironment(): Promise<Env> {
  const rawEnv = await readOptionalFile(path.join(resolveConfigDir(), '.env'));
  const fileEnv = rawEnv ? dotenv.parse(rawEnv) : {};
  return { ...fileEnv, ...process.env };
}

function resolveConnectionSecret(value: string | undefined, env: Env): string {
  if (!value) return '';
  const trimmed = value.trim();
  const envMatch = ENV_REF.exec(trimmed) ?? /^env:([A-Za-z_][A-Za-z0-9_]*)$/.exec(trimmed);
  return envMatch ? env[envMatch[1]] ?? '' : value;
}

async function loadRegisteredProviderConfig(
  providerId: string | undefined
): Promise<OpenCodeProviderConfig | undefined> {
  if (!providerId) return undefined;
  const rawConfig = await readOptionalFile(path.join(resolveConfigDir(), 'opencode.json'));
  if (!rawConfig) return undefined;
  const config = JSON.parse(rawConfig) as OpenCodeConfigFile;
  return (config.providers ?? config.provider ?? {})[providerId];
}

async function resolveTestApiKey(
  payload: TestConnectionPayload,
  env: Env,
  provider?: OpenCodeProviderConfig
): Promise<string> {
  if (payload.apiKey?.trim()) {
    return resolveConnectionSecret(payload.apiKey, env);
  }

  if (payload.envVarName) {
    const key = env[payload.envVarName];
    if (key) return key;
  }

  if (provider) {
    const configuredKey = resolveConnectionSecret(
      provider.settings?.apiKey ?? provider.options?.apiKey ?? provider.apiKey,
      env
    );
    if (configuredKey) return configuredKey;

    for (const envName of provider.env ?? []) {
      if (env[envName]) return env[envName]!;
    }
  }

  if (!payload.providerId) return '';
  const conventionalEnvName = `${payload.providerId.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`;
  return env[conventionalEnvName] ?? '';
}

function resolveConfiguredValue(value: unknown, env: Env): unknown {
  if (typeof value === 'string') {
    const match = ENV_REF.exec(value.trim()) ?? /^env:([A-Za-z_][A-Za-z0-9_]*)$/.exec(value.trim());
    return match && env[match[1]] !== undefined ? env[match[1]] : value;
  }
  if (Array.isArray(value)) return value.map((item) => resolveConfiguredValue(item, env));
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, resolveConfiguredValue(item, env)])
    );
  }
  return value;
}

function getProviderHeaders(
  provider: OpenCodeProviderConfig | undefined,
  env: Env,
  overrides?: Record<string, string>
): Record<string, string> {
  return {
    ...resolveHeaders(provider?.settings?.headers, env),
    ...resolveHeaders(provider?.options?.headers, env),
    ...resolveHeaders(provider?.headers, env),
    ...overrides
  };
}

function getProviderBody(
  provider: OpenCodeProviderConfig | undefined,
  env: Env
): Record<string, unknown> {
  const asResolvedRecord = (value: unknown) => {
    const resolved = resolveConfiguredValue(value, env);
    return isRecord(resolved) ? resolved : {};
  };
  return {
    ...asResolvedRecord(provider?.settings?.body),
    ...asResolvedRecord(provider?.options?.body),
    ...asResolvedRecord(provider?.body)
  };
}

function getProviderBaseURL(
  provider: OpenCodeProviderConfig | undefined,
  override: string | undefined,
  env: Env
): string {
  const rawBaseURL = override?.trim() ||
    provider?.settings?.baseURL ||
    provider?.options?.baseURL ||
    provider?.baseURL ||
    '';
  return resolveConnectionSecret(rawBaseURL, env);
}

function getProviderPackageName(
  provider: OpenCodeProviderConfig | undefined,
  override?: string
): string {
  return override?.trim() || provider?.package || provider?.npm || '';
}

function getFirstActiveModelId(provider: OpenCodeProviderConfig | undefined): string | undefined {
  for (const [key, model] of Object.entries(provider?.models ?? {})) {
    if (model.disabled === true) continue;
    const modelID = model.modelID ?? model.id;
    return typeof modelID === 'string' && modelID.trim() ? modelID : key;
  }
  return undefined;
}

function cleanBaseURL(baseURL: string): string {
  return baseURL
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(?:chat\/completions|responses)$/i, '')
    .replace(/\/+$/, '');
}

function parseHttpURL(baseURL: string): URL | undefined {
  try {
    const url = new URL(baseURL);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return undefined;
    return url;
  } catch {
    return undefined;
  }
}

async function isProviderUrlAllowed(url: URL): Promise<boolean> {
  return process.env.DEPLOY_MODE !== 'vps' || isPublicNetworkHost(url.hostname);
}

async function isPublicNetworkHost(hostname: string): Promise<boolean> {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return false;
  }

  const addresses = isIP(host)
    ? [{ address: host }]
    : await lookup(host, { all: true, verbatim: true });

  return addresses.length > 0 && addresses.every(({ address }) => {
    const version = isIP(address);
    return version !== 0 &&
      !BLOCKED_NETWORKS.check(address, version === 4 ? 'ipv4' : 'ipv6');
  });
}

export async function testProviderConnection(
  payload: TestConnectionPayload
): Promise<TestConnectionResult> {
  let env: Env;
  let provider: OpenCodeProviderConfig | undefined;
  try {
    env = await loadConnectionEnvironment();
    provider = await loadRegisteredProviderConfig(payload.providerId);
  } catch {
    return {
      success: false,
      latencyMs: 0,
      message: 'Gagal membaca konfigurasi provider atau file .env.'
    };
  }

  const cleanBaseUrl = cleanBaseURL(getProviderBaseURL(provider, payload.baseURL, env));
  if (!cleanBaseUrl) {
    return { success: false, latencyMs: 0, message: 'Base URL provider belum diatur.' };
  }
  const url = parseHttpURL(cleanBaseUrl);
  if (!url) return { success: false, latencyMs: 0, message: 'Base URL harus berupa URL HTTP(S) valid.' };

  const started = performance.now();
  try {
    if (!(await isProviderUrlAllowed(url))) {
      return {
        success: false,
        latencyMs: Math.round(performance.now() - started),
        message: 'Alamat provider mengarah ke jaringan lokal atau privat dan tidak dapat diuji.'
      };
    }
  } catch {
    return {
      success: false, latencyMs: Math.round(performance.now() - started),
      message: 'Host provider tidak dapat diverifikasi melalui DNS.'
    };
  }

  const resolvedKey = await resolveTestApiKey(payload, env, provider);
  const headers = {
    Authorization: `Bearer ${resolvedKey}`,
    ...getProviderHeaders(provider, env, payload.headers)
  };
  const configuredBody = getProviderBody(provider, env);
  const packageName = getProviderPackageName(provider, payload.packageName);

  const requestOptions: RequestInit = {
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
  };

  let response: Response;
  try {
    response = await fetch(`${cleanBaseUrl}/models`, requestOptions);
  } catch (error) {
    const latencyMs = Math.round(performance.now() - started);
    const isTimeout = error instanceof Error && error.name === 'TimeoutError';
    return {
      success: false,
      latencyMs,
      message: isTimeout
        ? `Timeout setelah ${PROBE_TIMEOUT_MS}ms. Periksa koneksi dan alamat provider.`
        : 'Tidak dapat terhubung ke provider. Periksa Base URL dan koneksi jaringan.'
    };
  }

  if (response.ok) {
    const latencyMs = Math.round(performance.now() - started);
    const detectedModels = await readDetectedModels(response);
    const autoQuota = await resolveAutoQuota(
      cleanBaseUrl,
      headers,
      response.headers,
      fetch,
      QUOTA_PROBE_TIMEOUT_MS,
      true
    );
    return {
      success: true,
      latencyMs,
      statusCode: response.status,
      message: 'Koneksi berhasil',
      ...(detectedModels ? { detectedModels } : {}),
      ...autoQuota
    };
  }

  if (response.status !== 404 && response.status !== 405) {
    const latencyMs = Math.round(performance.now() - started);
    const message = await getConnectionFailureMessage(response);
    const autoQuota = await resolveAutoQuota(
      cleanBaseUrl,
      headers,
      response.headers,
      fetch,
      QUOTA_PROBE_TIMEOUT_MS,
      false
    );
    return {
      success: false,
      latencyMs,
      statusCode: response.status,
      message,
      ...autoQuota
    };
  }

  await response.body?.cancel().catch(() => undefined);
  const useResponses = packageName.toLowerCase().includes('responses');
  const fallbackPath = useResponses ? '/responses' : '/chat/completions';
  const fallbackUrl = `${cleanBaseUrl}${fallbackPath}`;
  const testModel = payload.testModel?.trim() || getFirstActiveModelId(provider) || 'gpt-4o-mini';

  let fallbackResponse: Response;
  try {
    fallbackResponse = await fetch(fallbackUrl, {
      ...requestOptions,
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...configuredBody,
        model: testModel,
        messages: [{ role: 'user', content: 'hi' }],
        max_tokens: 1
      }),
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
    });
  } catch (error) {
    const latencyMs = Math.round(performance.now() - started);
    const isTimeout = error instanceof Error && error.name === 'TimeoutError';
    return {
      success: false,
      latencyMs,
      message: isTimeout
        ? `Timeout setelah ${PROBE_TIMEOUT_MS}ms. Periksa koneksi dan alamat provider.`
        : 'Tidak dapat terhubung ke endpoint fallback provider.'
    };
  }

  if (fallbackResponse.ok) {
    const latencyMs = Math.round(performance.now() - started);
    await fallbackResponse.body?.cancel().catch(() => undefined);
    const autoQuota = await resolveAutoQuota(
      cleanBaseUrl,
      headers,
      fallbackResponse.headers,
      fetch,
      QUOTA_PROBE_TIMEOUT_MS,
      true
    );
    return {
      success: true,
      latencyMs,
      statusCode: fallbackResponse.status,
      message: 'Koneksi terhubung (via endpoint chat, /models tidak tersedia)',
      ...autoQuota
    };
  }

  const fallbackError = await getResponseErrorText(fallbackResponse);
  if (fallbackResponse.status === 400 && isModelNotFoundError(fallbackError)) {
    const latencyMs = Math.round(performance.now() - started);
    const autoQuota = await resolveAutoQuota(
      cleanBaseUrl,
      headers,
      fallbackResponse.headers,
      fetch,
      QUOTA_PROBE_TIMEOUT_MS,
      true
    );
    return {
      success: true,
      latencyMs,
      statusCode: fallbackResponse.status,
      message: 'Koneksi terhubung (via endpoint chat, /models tidak tersedia)',
      ...autoQuota
    };
  }

  const latencyMs = Math.round(performance.now() - started);
  const failureMessage = getConnectionFailureMessageForStatus(
    fallbackResponse.status,
    fallbackError,
    fallbackPath
  );
  const autoQuota = await resolveAutoQuota(
    cleanBaseUrl,
    headers,
    fallbackResponse.headers,
    fetch,
    QUOTA_PROBE_TIMEOUT_MS,
    false
  );
  return {
    success: false,
    latencyMs,
    statusCode: fallbackResponse.status,
    message: failureMessage,
    ...autoQuota
  };
}

export async function testModelMessage(
  payload: TestModelMessagePayload
): Promise<TestModelMessageResult> {
  let env: Env;
  let provider: OpenCodeProviderConfig | undefined;
  try {
    env = await loadConnectionEnvironment();
    provider = await loadRegisteredProviderConfig(payload.providerId);
  } catch {
    return {
      success: false,
      latencyMs: 0,
      statusCode: 500,
      errorMessage: 'Gagal membaca konfigurasi provider atau file .env.'
    };
  }

  if (!provider) {
    return {
      success: false,
      latencyMs: 0,
      statusCode: 404,
      errorMessage: 'Provider tidak ditemukan di opencode.json.'
    };
  }

  const cleanBaseUrl = cleanBaseURL(getProviderBaseURL(provider, undefined, env));
  const url = parseHttpURL(cleanBaseUrl);
  if (!url) {
    return {
      success: false,
      latencyMs: 0,
      errorMessage: 'Base URL provider harus berupa URL HTTP(S) valid.'
    };
  }

  const started = performance.now();
  try {
    if (!(await isProviderUrlAllowed(url))) {
      return {
        success: false,
        latencyMs: Math.round(performance.now() - started),
        errorMessage: 'Alamat provider mengarah ke jaringan lokal atau privat dan tidak dapat diuji.'
      };
    }
  } catch {
    return {
      success: false,
      latencyMs: Math.round(performance.now() - started),
      errorMessage: 'Host provider tidak dapat diverifikasi melalui DNS.'
    };
  }

  const apiKey = await resolveTestApiKey({ providerId: payload.providerId }, env, provider);
  if (!apiKey) {
    return {
      success: false,
      latencyMs: Math.round(performance.now() - started),
      errorMessage: 'API key provider tidak ditemukan.'
    };
  }

  const modelConfig = provider.models?.[payload.modelKey];
  const configuredModelID = modelConfig?.modelID ?? modelConfig?.id;
  const targetModel =
    typeof configuredModelID === 'string' && configuredModelID.trim()
      ? configuredModelID
      : payload.modelKey;
  const packageName = getProviderPackageName(provider);
  const headers = {
    'Content-Type': 'application/json',
    ...getProviderHeaders(provider, env),
    Authorization: `Bearer ${apiKey}`
  };
  const configuredBody = getProviderBody(provider, env);

  const sendModelRequest = async (
    endpoint: '/chat/completions' | '/responses',
    requestBody: Record<string, unknown>
  ) =>
    fetch(`${cleanBaseUrl}${endpoint}`, {
      method: 'POST',
      headers:
        requestBody.stream === true
          ? { Accept: 'text/event-stream, application/json', ...headers }
          : headers,
      body: JSON.stringify(requestBody),
      redirect: 'manual',
      signal: AbortSignal.timeout(30000)
    });

  // Gunakan /chat/completions sebagai endpoint utama pengujian teks
  let endpoint: '/chat/completions' | '/responses' = '/chat/completions';
  let activeRequestBody: Record<string, unknown> = {
    ...configuredBody,
    model: targetModel,
    messages: [{ role: 'user', content: payload.prompt }],
    max_tokens: 512
  };

  let response: Response;
  try {
    response = await sendModelRequest(endpoint, activeRequestBody);
  } catch (error) {
    const latencyMs = Math.round(performance.now() - started);
    const isTimeout = error instanceof Error && error.name === 'TimeoutError';
    return {
      success: false,
      latencyMs,
      errorMessage: isTimeout
        ? 'Timeout setelah 30000ms saat mengirim pesan uji.'
        : 'Tidak dapat terhubung ke endpoint model provider.'
    };
  }

  // Fallback ke /responses jika endpoint mewajibkannya, dan/atau retry dengan stream: true
  // jika provider hanya menerima mode streaming.
  if (!response.ok) {
    let errorText = await getResponseErrorText(response);

    if (shouldFallbackToResponses(response.status, errorText, packageName)) {
      endpoint = '/responses';
      activeRequestBody = {
        ...configuredBody,
        model: targetModel,
        input: payload.prompt
      };
      try {
        response = await sendModelRequest(endpoint, activeRequestBody);
      } catch (error) {
        const latencyMs = Math.round(performance.now() - started);
        const isTimeout = error instanceof Error && error.name === 'TimeoutError';
        return {
          success: false,
          latencyMs,
          errorMessage: isTimeout
            ? 'Timeout setelah 30000ms saat mengirim pesan uji.'
            : 'Tidak dapat terhubung ke endpoint /responses provider.'
        };
      }

      if (!response.ok) {
        errorText = await getResponseErrorText(response);
      }
    }

    if (
      !response.ok &&
      activeRequestBody.stream !== true &&
      shouldRetryWithStream(response.status, errorText)
    ) {
      activeRequestBody = { ...activeRequestBody, stream: true };
      try {
        response = await sendModelRequest(endpoint, activeRequestBody);
      } catch (error) {
        const latencyMs = Math.round(performance.now() - started);
        const isTimeout = error instanceof Error && error.name === 'TimeoutError';
        return {
          success: false,
          latencyMs,
          errorMessage: isTimeout
            ? 'Timeout setelah 30000ms saat mengirim pesan uji streaming.'
            : `Tidak dapat terhubung ke endpoint ${endpoint} dalam mode streaming.`
        };
      }

      if (!response.ok) {
        errorText = await getResponseErrorText(response);
      }
    }

    if (!response.ok) {
      return {
        success: false,
        latencyMs: Math.round(performance.now() - started),
        statusCode: response.status,
        errorMessage: getConnectionFailureMessageForStatus(response.status, errorText, endpoint)
      };
    }
  }

  try {
    const rawText = await response.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      const sseText = extractReplyTextFromSse(rawText);
      if (sseText) {
        return {
          success: true,
          latencyMs: Math.round(performance.now() - started),
          statusCode: response.status,
          replyText: sseText
        };
      }
      return {
        success: false,
        latencyMs: Math.round(performance.now() - started),
        statusCode: response.status,
        errorMessage: 'Provider mengembalikan respons yang bukan JSON valid.'
      };
    }

    const extractedText = extractReplyText(parsed);
    const replyText = extractedText ?? summarizeRawJsonResponse(parsed);
    return {
      success: true,
      latencyMs: Math.round(performance.now() - started),
      statusCode: response.status,
      replyText
    };
  } catch {
    return {
      success: false,
      latencyMs: Math.round(performance.now() - started),
      statusCode: response.status,
      errorMessage: 'Gagal membaca respons dari provider.'
    };
  }
}

function shouldRetryWithStream(statusCode: number, errorText: string): boolean {
  if (statusCode !== 400 && statusCode !== 422 && statusCode !== 501) {
    return false;
  }
  return /stream(?:ing)?\s*(?:mode\s*)?(?:only|required|must\s+be\s+true)|set\s+["'`]?stream["'`]?\s*(?:to|=)\s*true|stream_required|只接受流式|仅支持流式|流式输出|stream\s*设为\s*true/i.test(
    errorText
  );
}

function shouldFallbackToResponses(
  statusCode: number,
  errorText: string,
  packageName: string
): boolean {
  if (statusCode === 404 || statusCode === 405) {
    return true;
  }
  if (statusCode === 400 || statusCode === 422 || statusCode === 501) {
    if (
      /\/responses\b|responses\s*(api|endpoint)|not\s+supported\s+in\s+.*chat\/completions|use\s+.*responses|only\s+supported\s+in\s+.*responses/i.test(
        errorText
      )
    ) {
      return true;
    }
    if (packageName.toLowerCase().includes('responses') && /\b(input|messages)\b/i.test(errorText)) {
      return true;
    }
  }
  return false;
}

async function readDetectedModels(response: Response): Promise<string[] | undefined> {
  try {
    const body: unknown = await response.json();
    if (!isRecord(body) || !Array.isArray(body.data)) return undefined;
    return Array.from(
      new Set(
        body.data
          .filter(isRecord)
          .map((model) => model.id)
          .filter((id): id is string => typeof id === 'string' && id.length > 0)
      )
    );
  } catch {
    return undefined;
  }
}

async function getResponseErrorText(response: Response): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return '';
    try {
      const body: unknown = JSON.parse(text);
      if (isRecord(body)) {
        const error = body.error;
        if (typeof error === 'string') return error;
        if (isRecord(error) && typeof error.message === 'string') return error.message;
        if (typeof body.message === 'string') return body.message;
      }
    } catch {
      return text;
    }
    return text;
  } catch {
    return '';
  }
}

function isModelNotFoundError(message: string): boolean {
  return /model.{0,60}(not found|does not exist|doesn't exist|unknown|invalid)|(?:not found|unknown|invalid).{0,60}model/i.test(
    message
  );
}

function getConnectionFailureMessageForStatus(
  statusCode: number,
  errorText: string,
  endpoint: string
): string {
  if (statusCode === 401 || statusCode === 403) {
    if (errorText) {
      return `Akses ditolak (HTTP ${statusCode}): ${errorText.slice(0, 240)}`;
    }
    return `API key ditolak (HTTP ${statusCode}). Periksa API key dan izin akses.`;
  }
  if (statusCode === 404 || statusCode === 405) {
    return `Endpoint ${endpoint} tidak tersedia (HTTP ${statusCode}). Periksa Base URL.`;
  }
  if (statusCode === 429) return 'Provider membatasi permintaan (HTTP 429). Coba lagi nanti.';
  if (statusCode >= 500) return `Server provider mengalami gangguan (HTTP ${statusCode}).`;
  if (errorText) return `Provider menolak permintaan (HTTP ${statusCode}): ${errorText.slice(0, 240)}`;
  return `Permintaan ditolak oleh provider (HTTP ${statusCode}).`;
}

async function getConnectionFailureMessage(response: Response): Promise<string> {
  const errorText = await getResponseErrorText(response);
  return getConnectionFailureMessageForStatus(response.status, errorText, '/models');
}

// ---------- Kuota ----------

export function parseRateLimit(headers: Headers): ProviderQuota | undefined {
  return inspectQuotaHeaders(headers).quota;
}

export function formatRateLimitRemaining(rateLimit?: ProviderQuota): string | undefined {
  if (!rateLimit) return undefined;
  const parts: string[] = [];

  if (rateLimit.remainingRequests !== undefined && rateLimit.limitRequests !== undefined) {
    parts.push(
      `${rateLimit.remainingRequests.toLocaleString('en-US')} / ${rateLimit.limitRequests.toLocaleString('en-US')} req`
    );
  } else if (rateLimit.remainingRequests !== undefined) {
    parts.push(`${rateLimit.remainingRequests.toLocaleString('en-US')} req`);
  } else if (rateLimit.limitRequests !== undefined) {
    parts.push(`Limit ${rateLimit.limitRequests.toLocaleString('en-US')} req`);
  }

  if (rateLimit.remainingTokens !== undefined && rateLimit.limitTokens !== undefined) {
    parts.push(
      `${rateLimit.remainingTokens.toLocaleString('en-US')} / ${rateLimit.limitTokens.toLocaleString('en-US')} tokens`
    );
  } else if (rateLimit.remainingTokens !== undefined) {
    parts.push(`${rateLimit.remainingTokens.toLocaleString('en-US')} tokens`);
  }

  return parts.length > 0 ? parts.join(' · ') : undefined;
}

function toNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function roundUsd(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function getOrigin(baseURL: string): string | undefined {
  try {
    return new URL(baseURL).origin;
  } catch {
    return undefined;
  }
}

// Hanya membaca body JSON; respons lain (mis. halaman HTML fallback) dibuang tanpa dibaca.
async function getJson(
  url: string,
  headers: Record<string, string>,
  fetchImpl: FetchLike,
  timeoutMs: number
): Promise<unknown> {
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs)
    });
    const isJson = response.headers.get('content-type')?.includes('json') ?? false;
    if (!response.ok || !isJson) {
      await response.body?.cancel().catch(() => undefined);
      return undefined;
    }
    return await response.json();
  } catch {
    // Endpoint billing bersifat opsional; kegagalan berarti datanya tidak tersedia.
    return undefined;
  }
}

export async function probeBilling(
  baseURL: string,
  headers: Record<string, string>,
  fetchImpl: FetchLike = fetch,
  timeoutMs: number = QUOTA_PROBE_TIMEOUT_MS
): Promise<BillingProbeData | undefined> {
  const origin = getOrigin(baseURL);
  if (!origin) return undefined;

  // 1a. OpenAI / Standard Billing: /v1/dashboard/billing/subscription + /v1/dashboard/billing/usage
  const billingV1Root = `${origin}/v1/dashboard/billing`;
  const subscription = await getJson(
    `${billingV1Root}/subscription`,
    headers,
    fetchImpl,
    timeoutMs
  );
  if (isRecord(subscription)) {
    const hardLimitUsd =
      toNumber(subscription.hard_limit_usd) ?? toNumber(subscription.system_hard_limit_usd);
    if (hardLimitUsd !== undefined) {
      const start = new Date();
      start.setUTCDate(start.getUTCDate() - 99);
      const end = new Date();
      end.setUTCDate(end.getUTCDate() + 1);
      const usage = await getJson(
        `${billingV1Root}/usage?start_date=${isoDay(start)}&end_date=${isoDay(end)}`,
        headers,
        fetchImpl,
        timeoutMs
      );

      // total_usage dilaporkan dalam sen USD.
      const totalCents = isRecord(usage) ? toNumber(usage.total_usage) : undefined;
      if (totalCents === undefined) {
        return {
          hardLimitUsd,
          totalCredits: hardLimitUsd,
          creditUnit: 'USD'
        };
      }

      const usedUsd = roundUsd(totalCents / 100);
      const remainingUsd = Math.max(0, roundUsd(hardLimitUsd - usedUsd));
      return {
        hardLimitUsd,
        usedUsd,
        remainingUsd,
        totalCredits: hardLimitUsd,
        usedCredits: usedUsd,
        remainingCredits: remainingUsd,
        creditUnit: 'USD'
      };
    }
  }

  // 1b. OpenAI / Standard Billing: /dashboard/billing/credit_grants
  const creditGrants = await getJson(
    `${origin}/dashboard/billing/credit_grants`,
    headers,
    fetchImpl,
    timeoutMs
  );
  if (isRecord(creditGrants)) {
    const totalAvailable = toNumber(creditGrants.total_available);
    const totalGranted = toNumber(creditGrants.total_granted);
    const totalUsed = toNumber(creditGrants.total_used);
    if (totalAvailable !== undefined || totalGranted !== undefined) {
      const remainingCredits =
        totalAvailable !== undefined
          ? roundUsd(totalAvailable)
          : totalGranted !== undefined && totalUsed !== undefined
            ? Math.max(0, roundUsd(totalGranted - totalUsed))
            : undefined;
      const totalCredits =
        totalGranted !== undefined ? roundUsd(totalGranted) : undefined;
      const usedCredits =
        totalUsed !== undefined
          ? roundUsd(totalUsed)
          : totalCredits !== undefined && remainingCredits !== undefined
            ? Math.max(0, roundUsd(totalCredits - remainingCredits))
            : undefined;

      return {
        ...(totalCredits !== undefined ? { hardLimitUsd: totalCredits } : {}),
        ...(usedCredits !== undefined ? { usedUsd: usedCredits } : {}),
        ...(remainingCredits !== undefined ? { remainingUsd: remainingCredits } : {}),
        totalCredits,
        usedCredits,
        remainingCredits,
        creditUnit: 'USD'
      };
    }
  }

  // 2. One-API / New-API Relay Billing: /api/user/self (data.quota / 500000)
  const relaySelf = await getJson(`${origin}/api/user/self`, headers, fetchImpl, timeoutMs);
  if (isRecord(relaySelf) && relaySelf.success !== false && isRecord(relaySelf.data)) {
    const rawQuota = toNumber(relaySelf.data.quota);
    if (rawQuota !== undefined) {
      const remainingCredits = roundUsd(rawQuota / ONE_API_QUOTA_DIVISOR);
      const rawUsedQuota = toNumber(relaySelf.data.used_quota);
      const usedCredits =
        rawUsedQuota !== undefined ? roundUsd(rawUsedQuota / ONE_API_QUOTA_DIVISOR) : undefined;
      const totalCredits =
        usedCredits !== undefined ? roundUsd(remainingCredits + usedCredits) : undefined;

      return {
        hardLimitUsd: totalCredits,
        ...(usedCredits !== undefined ? { usedUsd: usedCredits } : {}),
        remainingUsd: remainingCredits,
        totalCredits,
        usedCredits,
        remainingCredits,
        creditUnit: 'USD'
      };
    }
  }

  return undefined;
}

export async function resolveAutoQuota(
  baseURL: string,
  headers: Record<string, string>,
  responseHeaders?: Headers,
  fetchImpl: FetchLike = fetch,
  timeoutMs: number = QUOTA_PROBE_TIMEOUT_MS,
  checkBilling = true
): Promise<AutoQuotaResult> {
  const headerInspection = responseHeaders ? inspectQuotaHeaders(responseHeaders) : {};
  const rateLimit = headerInspection.quota;
  const rateLimitRemaining = formatRateLimitRemaining(rateLimit);

  const billing = checkBilling
    ? await probeBilling(baseURL, headers, fetchImpl, timeoutMs)
    : undefined;

  if (billing?.remainingCredits !== undefined) {
    return {
      quotaSource: 'billing-api',
      hasQuota: true,
      remainingCredits: billing.remainingCredits,
      totalCredits: billing.totalCredits,
      usedCredits: billing.usedCredits,
      creditUnit: billing.creditUnit,
      ...(rateLimitRemaining ? { rateLimitRemaining } : {}),
      quota: {
        ...rateLimit,
        ...(billing.hardLimitUsd !== undefined ? { hardLimitUsd: billing.hardLimitUsd } : {}),
        ...(billing.usedUsd !== undefined ? { usedUsd: billing.usedUsd } : {}),
        ...(billing.remainingUsd !== undefined ? { remainingUsd: billing.remainingUsd } : {})
      }
    };
  }

  // probeBilling gagal: coba endpoint kuota khas relay / aggregator China.
  const apiQuota = checkBilling
    ? await fetchQuotaFromApis(
        baseURL,
        headers,
        fetchImpl,
        Math.min(timeoutMs, QUOTA_API_TIMEOUT_MS)
      )
    : undefined;

  const remainingCredits = apiQuota?.remainingCredits ?? headerInspection.remainingCredits;
  const totalCredits = apiQuota?.totalCredits ?? (remainingCredits === undefined ? billing?.totalCredits : undefined);
  const usedCredits = apiQuota?.usedCredits ?? (remainingCredits === undefined ? billing?.usedCredits : undefined);
  const creditUnit = apiQuota?.creditUnit ?? headerInspection.creditUnit ?? (remainingCredits === undefined ? billing?.creditUnit : undefined);
  const mergedQuota =
    apiQuota?.quota || rateLimit ? { ...rateLimit, ...apiQuota?.quota } : undefined;
  const hasCreditValue = remainingCredits !== undefined || totalCredits !== undefined || usedCredits !== undefined;

  if (hasCreditValue || mergedQuota) {
    return {
      quotaSource: hasCreditValue || apiQuota?.quota ? 'billing-api' : 'rate-limit-header',
      hasQuota: true,
      ...(remainingCredits !== undefined ? { remainingCredits } : {}),
      ...(totalCredits !== undefined ? { totalCredits } : {}),
      ...(usedCredits !== undefined ? { usedCredits } : {}),
      ...(creditUnit ? { creditUnit } : {}),
      ...(rateLimitRemaining ? { rateLimitRemaining } : {}),
      ...(mergedQuota ? { quota: mergedQuota } : {})
    };
  }

  return { quotaSource: 'manual', hasQuota: false };
}

// ---------- Probe ----------

function statusFromHttp(code: number): Pick<ProviderStatusInfo, 'status' | 'message'> {
  if (code >= 200 && code < 300) return { status: 'active' };
  if (code === 401 || code === 403) return { status: 'inactive', message: `API key ditolak (HTTP ${code})` };
  if (code === 429) return { status: 'error', message: 'Rate limit tercapai (HTTP 429)' };
  return { status: 'error', message: `HTTP ${code}` };
}

export async function probeProvider(
  target: ProbeTarget,
  fetchImpl: FetchLike = fetch,
  timeoutMs: number = PROBE_TIMEOUT_MS
): Promise<ProviderProbeResult> {
  const checkedAt = new Date().toISOString();

  if (!target.baseURL) {
    return {
      providerId: target.id,
      status: 'unknown',
      online: false,
      message: 'baseURL tidak dikonfigurasi',
      checkedAt,
      lastChecked: checkedAt,
      quotaSource: 'manual',
      hasQuota: false
    };
  }
  if (!target.apiKey) {
    return {
      providerId: target.id,
      status: 'unknown',
      online: false,
      message: 'API key tidak tersedia',
      checkedAt,
      lastChecked: checkedAt,
      quotaSource: 'manual',
      hasQuota: false
    };
  }

  const baseURL = target.baseURL.replace(/\/+$/, '');
  const headers = { ...target.headers, Authorization: `Bearer ${target.apiKey}` };
  const started = Date.now();

  let response: Response;
  try {
    response = await fetchImpl(`${baseURL}/models`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === 'TimeoutError';
    return {
      providerId: target.id,
      status: 'error',
      online: false,
      message: isTimeout
        ? `Timeout setelah ${timeoutMs}ms`
        : `Gagal terhubung: ${error instanceof Error ? error.message : String(error)}`,
      checkedAt,
      lastChecked: checkedAt,
      latencyMs: Date.now() - started,
      quotaSource: 'manual',
      hasQuota: false
    };
  }

  const latencyMs = Date.now() - started;
  // Daftar model tidak dipakai; body dibatalkan agar koneksi dan buffer segera dilepas.
  await response.body?.cancel().catch(() => undefined);

  const base = {
    providerId: target.id,
    ...statusFromHttp(response.status),
    online: true,
    checkedAt,
    lastChecked: checkedAt,
    latencyMs,
    httpStatus: response.status
  };
  // Sebagian relay tidak menyediakan /models, namun masih memiliki endpoint saldo yang bisa dibaca.
  const autoQuota = await resolveAutoQuota(
    baseURL,
    headers,
    response.headers,
    fetchImpl,
    Math.min(timeoutMs, QUOTA_PROBE_TIMEOUT_MS),
    response.ok || response.status === 404 || response.status === 405
  );

  return { ...base, ...autoQuota };
}
