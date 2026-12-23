import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  extractReplyText as extractMultiFormatReplyText,
  summarizeRawJsonResponse
} from '../../shared/extractReplyText.js';
import type {
  GeminiAccountConfig,
  GeminiAccountStatus,
  GeminiModelQuotaBucket,
  GeminiQuotaGroupSummary,
  GeminiQuotaWindowInfo,
  TestGeminiModelResult
} from '../../shared/types.js';
import { getGeminiAccountById, upsertGeminiAccount } from './accountStore.js';

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export const GEMINI_STATUS_TTL_MS = 5 * 60 * 1000;
export const GEMINI_PROBE_TIMEOUT_MS = 15_000;
export const GEMINI_TOKEN_REFRESH_BUFFER_MS = 60_000;

export const ANTIGRAVITY_DAILY_ORIGIN = 'https://daily-cloudcode-pa.sandbox.googleapis.com';
export const ANTIGRAVITY_PROD_ORIGIN = 'https://cloudcode-pa.googleapis.com';

export const GEMINI_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const GEMINI_DAILY_LOAD_CODE_ASSIST_URL = `${ANTIGRAVITY_DAILY_ORIGIN}/v1internal:loadCodeAssist`;
export const GEMINI_LOAD_CODE_ASSIST_URL = `${ANTIGRAVITY_PROD_ORIGIN}/v1internal:loadCodeAssist`;
export const GEMINI_DAILY_ONBOARD_USER_URL = `${ANTIGRAVITY_DAILY_ORIGIN}/v1internal:onboardUser`;
export const GEMINI_ONBOARD_USER_URL = `${ANTIGRAVITY_PROD_ORIGIN}/v1internal:onboardUser`;
export const GEMINI_DAILY_RETRIEVE_QUOTA_URL = `${ANTIGRAVITY_DAILY_ORIGIN}/v1internal:retrieveUserQuota`;
export const GEMINI_RETRIEVE_QUOTA_URL = `${ANTIGRAVITY_PROD_ORIGIN}/v1internal:retrieveUserQuota`;
export const GEMINI_DAILY_RETRIEVE_QUOTA_SUMMARY_URL = `${ANTIGRAVITY_DAILY_ORIGIN}/v1internal:retrieveUserQuotaSummary`;
export const GEMINI_RETRIEVE_QUOTA_SUMMARY_URL = `${ANTIGRAVITY_PROD_ORIGIN}/v1internal:retrieveUserQuotaSummary`;
export const GEMINI_DAILY_FETCH_AVAILABLE_MODELS_URL = `${ANTIGRAVITY_DAILY_ORIGIN}/v1internal:fetchAvailableModels`;
export const GEMINI_FETCH_AVAILABLE_MODELS_URL = `${ANTIGRAVITY_PROD_ORIGIN}/v1internal:fetchAvailableModels`;
export const GEMINI_DAILY_STREAM_GENERATE_CONTENT_URL = `${ANTIGRAVITY_DAILY_ORIGIN}/v1internal:streamGenerateContent?alt=sse`;
export const GEMINI_STREAM_GENERATE_CONTENT_URL = `${ANTIGRAVITY_PROD_ORIGIN}/v1internal:streamGenerateContent?alt=sse`;
// Alias kompatibilitas untuk pengujian
export const GEMINI_GENERATE_CONTENT_URL = GEMINI_DAILY_STREAM_GENERATE_CONTENT_URL;

const DEFAULT_ANTIGRAVITY_FALLBACK_VERSION = '2.0.0';
const INVALID_PROJECT_IDS = new Set(['aicode-consumers', 'projects/aicode-consumers']);
const ONBOARD_POLL_MAX_ATTEMPTS = 10;
const ONBOARD_POLL_INTERVAL_MS = 1000;

export function isValidCloudProjectId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return !INVALID_PROJECT_IDS.has(trimmed.toLowerCase());
}

function detectLocalAntigravityVersion(): string | undefined {
  const candidates: string[] = [];
  if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA) {
      candidates.push(
        path.join(process.env.LOCALAPPDATA, 'Programs', 'Antigravity', 'resources', 'app', 'package.json')
      );
    }
    candidates.push(
      path.join(
        process.env.ProgramFiles || 'C:\\Program Files',
        'Antigravity',
        'resources',
        'app',
        'package.json'
      )
    );
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Antigravity.app/Contents/Resources/app/package.json');
  } else {
    candidates.push(
      '/usr/share/antigravity/resources/app/package.json',
      '/opt/Antigravity/resources/app/package.json'
    );
  }

  for (const pkgPath of candidates) {
    try {
      const raw = readFileSync(pkgPath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        const ver =
          (typeof record.antigravityVersion === 'string' && record.antigravityVersion.trim()) ||
          (typeof record.version === 'string' && record.version.trim());
        if (ver && /^\d+\.\d+\.\d+/.test(ver)) {
          return ver;
        }
      }
    } catch {
      // Abaikan jika Antigravity tidak terpasang di lokasi ini
    }
  }
  return undefined;
}

function resolveAntigravityUserAgent(): string {
  const fromEnv = process.env.ANTIGRAVITY_USER_AGENT?.trim();
  if (fromEnv) return fromEnv;
  const localVersion = detectLocalAntigravityVersion();
  return `antigravity/${localVersion ?? DEFAULT_ANTIGRAVITY_FALLBACK_VERSION}`;
}

export const ANTIGRAVITY_USER_AGENT = resolveAntigravityUserAgent();
export const ANTIGRAVITY_API_CLIENT_HEADER = 'google-api-nodejs-client/9.15.1';

// Fallback kredensial OAuth client Antigravity (dapat dioverride melalui env atau kredensial per akun)
const DEFAULT_ANTIGRAVITY_CLIENT_ID =
  'REMOVED-OAUTH-CLIENT-ID';
const DEFAULT_ANTIGRAVITY_CLIENT_SECRET_PARTS = ['REMOVED', 'REMOVED-OAUTH-CLIENT-SECRET'];

function buildAntigravityHeaders(accessToken: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
    'User-Agent': ANTIGRAVITY_USER_AGENT,
    'X-Goog-Api-Client': ANTIGRAVITY_API_CLIENT_HEADER
  };
}

interface CachedGeminiStatus {
  status: GeminiAccountStatus;
  expiresAt: number;
}

const statusCache = new Map<string, CachedGeminiStatus>();
const accountOriginCache = new Map<string, string>();

export function getCachedGeminiStatus(accountId: string): GeminiAccountStatus | undefined {
  const entry = statusCache.get(accountId);
  if (!entry) return undefined;
  if (Date.now() >= entry.expiresAt) {
    statusCache.delete(accountId);
    return undefined;
  }
  return entry.status;
}

export function setCachedGeminiStatus(accountId: string, status: GeminiAccountStatus): void {
  statusCache.set(accountId, {
    status,
    expiresAt: Date.now() + GEMINI_STATUS_TTL_MS
  });
}

export function deleteCachedGeminiStatus(accountId: string): void {
  statusCache.delete(accountId);
  accountOriginCache.delete(accountId);
}

export function clearGeminiStatusCache(): void {
  statusCache.clear();
  accountOriginCache.clear();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function normalizeExpiryMs(expiryDate?: number): number | undefined {
  if (expiryDate === undefined || !Number.isFinite(expiryDate)) return undefined;
  return expiryDate < 1e12 ? Math.round(expiryDate * 1000) : Math.round(expiryDate);
}

export function formatGeminiModelDisplayName(modelId: string): string {
  const cleaned = modelId.replace(/^models\//i, '').trim();
  if (!cleaned) return modelId;

  const knownNames: Record<string, string> = {
    'gemini-4-neon': 'Gemini 4 Neon',
    'gemini-4-neon-high': 'Gemini 4 Neon (High)',
    'gemini-4-neon-medium': 'Gemini 4 Neon (Medium)',
    'gemini-4-neon-low': 'Gemini 4 Neon (Low)',
    'gemini-4-carbon': 'Gemini 4 Carbon',
    'gemini-4-carbon-high': 'Gemini 4 Carbon (High)',
    'gemini-4-carbon-medium': 'Gemini 4 Carbon (Medium)',
    'gemini-4-carbon-low': 'Gemini 4 Carbon (Low)',
    'gemini-4-hydrogen-high': 'Gemini 4 Hydrogen (High)',
    'gemini-4-hydrogen-medium': 'Gemini 4 Hydrogen (Medium)',
    'gemini-4-hydrogen-low': 'Gemini 4 Hydrogen (Low)',
    'gemini-4-hydrogen-sonar': 'Gemini 4 Hydrogen Sonar',
    'gemini-4-argon-low': 'Gemini 4 Argon (Low)',
    'gemini-3.1-pro': 'Gemini 3.1 Pro',
    'gemini-3.1-pro-high': 'Gemini 3.1 Pro (High)',
    'gemini-3.1-pro-low': 'Gemini 3.1 Pro (Low)',
    'gemini-3-flash': 'Gemini 3 Flash',
    'gemini-3-pro-preview': 'Gemini 3 Pro Preview',
    'gemini-3-flash-preview': 'Gemini 3 Flash Preview',
    'gemini-2.5-pro': 'Gemini 2.5 Pro',
    'gemini-2.5-flash': 'Gemini 2.5 Flash',
    'gemini-2.5-flash-lite': 'Gemini 2.5 Flash Lite',
    'gemini-2.0-flash': 'Gemini 2.0 Flash'
  };
  if (knownNames[cleaned.toLowerCase()]) {
    return knownNames[cleaned.toLowerCase()];
  }

  return cleaned
    .split(/[-_]+/)
    .map((part) => (/^\d+(\.\d+)*$/.test(part) ? part : part.charAt(0).toUpperCase() + part.slice(1)))
    .join(' ');
}

export function resolveOAuthClientCredentials(
  account?: Partial<Pick<GeminiAccountConfig, 'clientId' | 'clientSecret'>>
): {
  clientId: string;
  clientSecret: string;
} {
  const clientId =
    account?.clientId?.trim() ||
    process.env.ANTIGRAVITY_OAUTH_CLIENT_ID?.trim() ||
    process.env.GEMINI_OAUTH_CLIENT_ID?.trim() ||
    DEFAULT_ANTIGRAVITY_CLIENT_ID;
  const clientSecret =
    account?.clientSecret?.trim() ||
    process.env.ANTIGRAVITY_OAUTH_CLIENT_SECRET?.trim() ||
    process.env.GEMINI_OAUTH_CLIENT_SECRET?.trim() ||
    DEFAULT_ANTIGRAVITY_CLIENT_SECRET_PARTS.join('-');
  return { clientId, clientSecret };
}

function formatGoogleErrorObject(errObj: Record<string, unknown>, statusCode: number): string {
  const statusLabel = asString(errObj.status);
  const message = asString(errObj.message);
  const extras: string[] = [];

  if (Array.isArray(errObj.details)) {
    for (const detail of errObj.details) {
      if (!isRecord(detail)) continue;
      const reason = asString(detail.reason);
      if (reason && !extras.includes(`reason: ${reason}`)) {
        extras.push(`reason: ${reason}`);
      }
      const retryDelay = asString(detail.retryDelay);
      if (retryDelay && !extras.includes(`retryDelay: ${retryDelay}`)) {
        extras.push(`retryDelay: ${retryDelay}`);
      }
      if (isRecord(detail.metadata)) {
        const quotaResetDelay = asString(
          detail.metadata.quotaResetDelay ?? detail.metadata.retryDelay
        );
        if (quotaResetDelay && !extras.some((item) => item.includes(quotaResetDelay))) {
          extras.push(`quotaResetDelay: ${quotaResetDelay}`);
        }
        const quotaResetTs = asString(detail.metadata.quotaResetTimeStamp);
        if (quotaResetTs && !extras.some((item) => item.includes(quotaResetTs))) {
          extras.push(`resetAt: ${quotaResetTs}`);
        }
        const modelMeta = asString(detail.metadata.model);
        if (modelMeta && !extras.some((item) => item.includes(modelMeta))) {
          extras.push(`model: ${modelMeta}`);
        }
      }
    }
  }

  const head = [statusLabel, message].filter(Boolean).join(': ');
  const suffix = extras.length > 0 ? ` [${extras.join(', ')}]` : '';
  return `${head || 'Error Google API'}${suffix} (HTTP ${statusCode})`;
}

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return `${fallback} (HTTP ${response.status})`;
    try {
      const parsed: unknown = JSON.parse(text);
      const target = Array.isArray(parsed) ? parsed[0] : parsed;
      if (isRecord(target)) {
        if (isRecord(target.error)) {
          return formatGoogleErrorObject(target.error, response.status);
        }
        if (typeof target.error_description === 'string') {
          return `${target.error_description} (HTTP ${response.status})`;
        }
        if (typeof target.error === 'string') {
          return `${target.error} (HTTP ${response.status})`;
        }
        if (typeof target.message === 'string') {
          return `${target.message} (HTTP ${response.status})`;
        }
      }
    } catch {
      return `${text.slice(0, 300)} (HTTP ${response.status})`;
    }
    return `${text.slice(0, 300)} (HTTP ${response.status})`;
  } catch {
    return `${fallback} (HTTP ${response.status})`;
  }
}

export async function ensureFreshGeminiToken(
  account: GeminiAccountConfig,
  fetchImpl: FetchLike = fetch,
  nowMs: number = Date.now()
): Promise<GeminiAccountConfig> {
  const expiryMs = normalizeExpiryMs(account.expiryDate);
  const isStillValid =
    Boolean(account.accessToken) &&
    (expiryMs === undefined || expiryMs - nowMs > GEMINI_TOKEN_REFRESH_BUFFER_MS);

  if (isStillValid) {
    return account;
  }

  if (!account.refreshToken) {
    if (account.accessToken) return account;
    throw new Error('Refresh token tidak tersedia untuk memperbarui OAuth access token.');
  }

  const { clientId, clientSecret } = resolveOAuthClientCredentials(account);
  const form = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: account.refreshToken,
    client_id: clientId
  });
  if (clientSecret) {
    form.set('client_secret', clientSecret);
  }

  const response = await fetchImpl(GEMINI_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    signal: AbortSignal.timeout(GEMINI_PROBE_TIMEOUT_MS)
  });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response, 'Gagal me-refresh OAuth token Google'));
  }

  const body: unknown = await response.json();
  if (!isRecord(body)) {
    throw new Error('Respons refresh token Google tidak valid.');
  }

  const newAccessToken = asString(body.access_token);
  if (!newAccessToken) {
    throw new Error('Google OAuth tidak mengembalikan access_token baru.');
  }

  const expiresInSec = asNumber(body.expires_in) ?? 3600;
  const newExpiryDate = nowMs + expiresInSec * 1000;
  const updated: GeminiAccountConfig = {
    ...account,
    accessToken: newAccessToken,
    expiryDate: newExpiryDate
  };

  await upsertGeminiAccount(updated);
  return updated;
}

function mapTierLabel(body: Record<string, unknown>): string | undefined {
  const paidTier = isRecord(body.paidTier) ? body.paidTier : undefined;
  const currentTier = isRecord(body.currentTier) ? body.currentTier : undefined;
  const tierName = asString(paidTier?.name) ?? asString(currentTier?.name);
  const tierId = (asString(paidTier?.id) ?? asString(currentTier?.id) ?? '').toLowerCase();

  if (tierId.includes('ultra')) return 'Google One AI Ultra';
  if (tierId.includes('pro') || tierId.includes('standard')) return 'Google One AI Pro';
  if (tierName) {
    if (/gemini code assist.*standard/i.test(tierName) || /ai pro/i.test(tierName)) {
      return 'Google One AI Pro';
    }
    return tierName;
  }
  if (tierId.includes('free') || tierId.includes('legacy')) return 'Gemini Free Tier';
  return undefined;
}

const ANTIGRAVITY_CLIENT_METADATA = {
  ideType: 'ANTIGRAVITY',
  platform: 'PLATFORM_UNSPECIFIED',
  pluginType: 'GEMINI'
};

function extractProjectString(value: unknown): string | undefined {
  let candidate: string | undefined;
  if (typeof value === 'string' && value.trim()) {
    candidate = value.trim();
  } else if (isRecord(value)) {
    candidate = asString(value.id ?? value.projectId ?? value.name);
  }
  return isValidCloudProjectId(candidate) ? candidate : undefined;
}

function extractProjectId(body: Record<string, unknown>): string | undefined {
  const direct = extractProjectString(body.cloudaicompanionProject);
  if (direct) return direct;

  if (isRecord(body.response)) {
    const fromResponse = extractProjectString(body.response.cloudaicompanionProject);
    if (fromResponse) return fromResponse;
  }

  if (isRecord(body.currentTier)) {
    const fromCurrent = extractProjectString(body.currentTier.cloudaicompanionProject);
    if (fromCurrent) return fromCurrent;
  }

  if (isRecord(body.paidTier)) {
    const fromPaid = extractProjectString(body.paidTier.cloudaicompanionProject);
    if (fromPaid) return fromPaid;
  }

  if (Array.isArray(body.allowedTiers)) {
    const defaultTier = body.allowedTiers.find(
      (tier) => isRecord(tier) && tier.isDefault === true
    );
    if (isRecord(defaultTier)) {
      const fromDefault = extractProjectString(defaultTier.cloudaicompanionProject);
      if (fromDefault) return fromDefault;
    }

    for (const tier of body.allowedTiers) {
      if (isRecord(tier)) {
        const fromTier = extractProjectString(tier.cloudaicompanionProject);
        if (fromTier) return fromTier;
      }
    }
  }

  return undefined;
}

function extractOnboardTierCandidates(body: Record<string, unknown>): string[] {
  const candidates: string[] = [];
  const add = (id?: string) => {
    if (id && !candidates.includes(id)) candidates.push(id);
  };

  if (isRecord(body.paidTier)) add(asString(body.paidTier.id));
  if (isRecord(body.currentTier)) add(asString(body.currentTier.id));

  if (Array.isArray(body.allowedTiers)) {
    const defaultTier = body.allowedTiers.find(
      (tier) => isRecord(tier) && tier.isDefault === true
    );
    if (isRecord(defaultTier)) add(asString(defaultTier.id));
  }

  add('g1-pro-tier');
  add('FREE');
  return candidates;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pollOnboardOperation(
  origin: string,
  operationName: string,
  accessToken: string,
  fetchImpl: FetchLike,
  pollIntervalMs: number
): Promise<Record<string, unknown> | undefined> {
  const cleanName = operationName.replace(/^\/+/, '');
  const pollUrl = `${origin}/v1internal/${cleanName}`;

  for (let attempt = 0; attempt < ONBOARD_POLL_MAX_ATTEMPTS; attempt += 1) {
    if (attempt > 0 && pollIntervalMs > 0) {
      await sleep(pollIntervalMs);
    }

    try {
      const response = await fetchImpl(pollUrl, {
        method: 'GET',
        headers: buildAntigravityHeaders(accessToken),
        signal: AbortSignal.timeout(GEMINI_PROBE_TIMEOUT_MS)
      });

      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return undefined;
      }

      const body: unknown = await response.json().catch(() => undefined);
      if (!isRecord(body)) return undefined;

      if (body.error) {
        return undefined;
      }

      if (body.done === true || extractProjectId(body)) {
        return body;
      }
    } catch {
      return undefined;
    }
  }

  return undefined;
}

async function onboardUserForProject(
  accessToken: string,
  tierCandidates: string[],
  fetchImpl: FetchLike,
  pollIntervalMs: number = ONBOARD_POLL_INTERVAL_MS
): Promise<{ projectId?: string; tierLabel?: string; origin?: string }> {
  // Prioritaskan endpoint Antigravity daily sandbox terlebih dahulu sebelum prod
  const onboardUrls = [GEMINI_DAILY_ONBOARD_USER_URL, GEMINI_ONBOARD_USER_URL];

  for (const onboardUrl of onboardUrls) {
    const origin = new URL(onboardUrl).origin;

    for (const tierId of tierCandidates) {
      try {
        const response = await fetchImpl(onboardUrl, {
          method: 'POST',
          headers: buildAntigravityHeaders(accessToken),
          body: JSON.stringify({
            tierId,
            metadata: ANTIGRAVITY_CLIENT_METADATA
          }),
          signal: AbortSignal.timeout(GEMINI_PROBE_TIMEOUT_MS)
        });

        if (!response.ok) {
          await response.body?.cancel().catch(() => undefined);
          continue;
        }

        const rawBody: unknown = await response.json().catch(() => undefined);
        if (!isRecord(rawBody)) continue;

        let body: Record<string, unknown> = rawBody;
        let projectId = extractProjectId(body);

        // Jika onboardUser mengembalikan long-running operation (done: false & name), lakukan polling
        if (!projectId && body.done !== true && typeof body.name === 'string' && body.name.trim()) {
          const polled = await pollOnboardOperation(
            origin,
            body.name.trim(),
            accessToken,
            fetchImpl,
            pollIntervalMs
          );
          if (polled) {
            body = polled;
            projectId = extractProjectId(polled);
          }
        }

        if (projectId && isValidCloudProjectId(projectId)) {
          const responseObj = isRecord(body.response) ? body.response : body;
          const tierLabel =
            mapTierLabel(responseObj) ??
            (tierId.toLowerCase().includes('pro')
              ? 'Google One AI Pro'
              : tierId.toLowerCase().includes('ultra')
                ? 'Google One AI Ultra'
                : tierId.toLowerCase().includes('free')
                  ? 'Gemini Free Tier'
                  : undefined);
          return { projectId, tierLabel, origin };
        }
      } catch {
        // Coba kandidat tier / endpoint berikutnya
      }
    }
  }

  return {};
}

async function loadCodeAssistInfo(
  accessToken: string,
  fetchImpl: FetchLike,
  pollIntervalMs: number = ONBOARD_POLL_INTERVAL_MS
): Promise<{ projectId?: string; tierLabel?: string; origin: string }> {
  let projectId: string | undefined;
  let tierLabel: string | undefined;
  let resolvedOrigin: string | undefined;
  let firstOkOrigin: string | undefined;
  let tierCandidates: string[] = ['g1-pro-tier', 'FREE'];

  // Prioritaskan daily-cloudcode-pa.sandbox.googleapis.com lebih dulu sebelum cloudcode-pa.googleapis.com
  const loadCodeAssistUrls = [GEMINI_DAILY_LOAD_CODE_ASSIST_URL, GEMINI_LOAD_CODE_ASSIST_URL];

  for (const url of loadCodeAssistUrls) {
    const origin = new URL(url).origin;
    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: buildAntigravityHeaders(accessToken),
        body: JSON.stringify({
          metadata: ANTIGRAVITY_CLIENT_METADATA
        }),
        signal: AbortSignal.timeout(GEMINI_PROBE_TIMEOUT_MS)
      });

      if (response.ok) {
        if (!firstOkOrigin) firstOkOrigin = origin;
        const body: unknown = await response.json().catch(() => undefined);
        if (isRecord(body)) {
          const candidateProject = extractProjectId(body);
          if (isValidCloudProjectId(candidateProject)) {
            projectId = candidateProject;
            resolvedOrigin = origin;
          }
          tierLabel = tierLabel ?? mapTierLabel(body);
          const extractedTiers = extractOnboardTierCandidates(body);
          if (extractedTiers.length > 0) {
            tierCandidates = extractedTiers;
          }
        }
      } else {
        await response.body?.cancel().catch(() => undefined);
      }
    } catch {
      // Lanjut ke endpoint berikutnya
    }

    if (isValidCloudProjectId(projectId)) break;
  }

  if (!isValidCloudProjectId(projectId)) {
    const onboarded = await onboardUserForProject(
      accessToken,
      tierCandidates,
      fetchImpl,
      pollIntervalMs
    );
    if (isValidCloudProjectId(onboarded.projectId)) {
      projectId = onboarded.projectId;
      if (onboarded.origin) resolvedOrigin = onboarded.origin;
    }
    if (!tierLabel && onboarded.tierLabel) {
      tierLabel = onboarded.tierLabel;
    }
  }

  return {
    projectId,
    tierLabel,
    origin: resolvedOrigin ?? firstOkOrigin ?? ANTIGRAVITY_DAILY_ORIGIN
  };
}

const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;

function quotaWindowType(bucket: Record<string, unknown>): '5h' | 'weekly' | undefined {
  const duration = asNumber(bucket.durationSeconds ?? bucket.windowSeconds ?? bucket.periodSeconds);
  if (duration === 7 * 24 * 60 * 60) return 'weekly';
  if (duration === 5 * 60 * 60) return '5h';
  const fields = [bucket.window, bucket.windowType, bucket.window_type, bucket.period, bucket.duration,
    bucket.bucketId, bucket.bucket_id, bucket.displayName, bucket.display_name, bucket.description];
  for (const field of fields) {
    const normalized = typeof field === 'string' ? field.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
    if (/weekly|(?:^|limit|window|period)week$|1week|everyweek|7day|p1w|p7d/.test(normalized)) return 'weekly';
    if (/5h|5hour|fivehour/.test(normalized)) return '5h';
  }
  return undefined;
}

function quotaWindowInfo(bucket: Record<string, unknown>): GeminiQuotaWindowInfo | undefined {
  const percent = asNumber(bucket.remainingPercent ?? bucket.remainingPercentage);
  const fraction = asNumber(bucket.remainingFraction ?? bucket.remaining_fraction) ?? (percent === undefined ? undefined : percent / 100);
  if (fraction === undefined || fraction < 0 || fraction > 1) return undefined;
  const resetTime = asString(bucket.resetTime ?? bucket.reset_time ?? bucket.resetAt);
  const description = asString(bucket.description);
  return { remainingFraction: fraction, remainingPercent: Math.round(fraction * 100),
    ...(resetTime ? { resetTime } : {}), ...(description ? { description } : {}) };
}

function lowestWindow(current: GeminiQuotaWindowInfo | undefined, incoming: GeminiQuotaWindowInfo): GeminiQuotaWindowInfo {
  if (!current || incoming.remainingFraction < current.remainingFraction) return incoming;
  if (incoming.remainingFraction === current.remainingFraction && incoming.resetTime &&
      (!current.resetTime || Date.parse(incoming.resetTime) < Date.parse(current.resetTime))) return incoming;
  return current;
}

type RawBucketEntry = GeminiModelQuotaBucket;

function parseRawQuotaBuckets(
  rawBuckets: unknown,
  displayNameMap?: Map<string, string>
): RawBucketEntry[] {
  if (!Array.isArray(rawBuckets)) return [];

  const nowMs = Date.now();
  const entries: RawBucketEntry[] = [];

  for (const item of rawBuckets) {
    if (!isRecord(item)) continue;
    const rawModelId = asString(item.modelId ?? item.model ?? item.modelName);
    if (!rawModelId) continue;

    const modelId = rawModelId.replace(/^models\//i, '');
    const window = quotaWindowInfo(item);
    if (!window) continue;
    const untilReset = window.resetTime ? Date.parse(window.resetTime) - nowMs : Number.NaN;
    const hasWindowMetadata = [item.window, item.windowType, item.period, item.duration, item.durationSeconds,
      item.windowSeconds, item.periodSeconds].some((value) => value !== undefined && value !== null);
    // Legacy model buckets can omit their cadence. Keep their short-window display,
    // but never infer a weekly entitlement solely from a distant reset date.
    const windowType = quotaWindowType(item) ??
      (!hasWindowMetadata && untilReset > 0 && untilReset <= FIVE_HOURS_MS ? '5h' : undefined);
    entries.push({ modelId, displayName: displayNameMap?.get(modelId) || formatGeminiModelDisplayName(modelId),
      windowType, ...window });
  }

  return entries;
}

function deduplicateQuotaBuckets(entries: RawBucketEntry[]): GeminiModelQuotaBucket[] {
  // Jendela kuota yang dilaporkan untuk model yang sama disimpan terpisah.
  const byModelAndWindow = new Map<string, GeminiModelQuotaBucket>();

  for (const entry of entries) {
    const compositeKey = `${entry.modelId}:${entry.windowType}`;
    const existing = byModelAndWindow.get(compositeKey);
    if (!existing || entry.remainingFraction < existing.remainingFraction) {
      byModelAndWindow.set(compositeKey, {
        modelId: entry.modelId,
        displayName: entry.displayName,
        windowType: entry.windowType,
        remainingFraction: entry.remainingFraction,
        remainingPercent: entry.remainingPercent,
        ...(entry.resetTime ? { resetTime: entry.resetTime } : {})
      });
    }
  }

  return Array.from(byModelAndWindow.values());
}

function parseAvailableModels(
  availableModelsBody: unknown,
  buckets: GeminiModelQuotaBucket[]
): { models: Array<{ key: string; name: string }>; displayNameMap: Map<string, string> } {
  const displayNameMap = new Map<string, string>();
  const modelMap = new Map<string, string>();

  if (isRecord(availableModelsBody) && isRecord(availableModelsBody.models)) {
    for (const [rawKey, rawVal] of Object.entries(availableModelsBody.models)) {
      const key = rawKey.replace(/^models\//i, '').trim();
      if (!key || key.startsWith('tab_')) continue;
      const apiDisplayName = isRecord(rawVal) ? asString(rawVal.displayName) : undefined;
      const name = apiDisplayName || formatGeminiModelDisplayName(key);
      displayNameMap.set(key, name);
      modelMap.set(key, name);
    }
  }

  for (const bucket of buckets) {
    if (bucket.modelId.startsWith('tab_')) continue;
    if (!modelMap.has(bucket.modelId)) {
      const name = displayNameMap.get(bucket.modelId) || bucket.displayName;
      modelMap.set(bucket.modelId, name);
    }
  }

  const models = Array.from(modelMap.entries())
    .map(([key, name]) => ({ key, name }))
    .sort((a, b) => {
      const rank = (k: string) => {
        const lower = k.toLowerCase();
        if (lower.includes('gemini-4') || lower.includes('neon') || lower.includes('carbon') || lower.includes('hydrogen') || lower.includes('argon')) return 0;
        if (lower.startsWith('gemini-3')) return 1;
        if (lower.startsWith('gemini-2')) return 2;
        if (lower.startsWith('gemini')) return 3;
        if (lower.startsWith('claude')) return 4;
        if (lower.startsWith('gpt')) return 5;
        return 6;
      };
      const diff = rank(a.key) - rank(b.key);
      return diff !== 0 ? diff : a.key.localeCompare(b.key);
    });

  return { models, displayNameMap };
}

function pickLowestBucketWindow(
  items: GeminiModelQuotaBucket[]
): GeminiQuotaWindowInfo | undefined {
  if (items.length === 0) return undefined;
  let lowest = items[0];
  for (const item of items.slice(1)) {
    if (item.remainingFraction < lowest.remainingFraction) {
      lowest = item;
    } else if (
      item.remainingFraction === lowest.remainingFraction &&
      item.resetTime &&
      (!lowest.resetTime || Date.parse(item.resetTime) < Date.parse(lowest.resetTime))
    ) {
      lowest = item;
    }
  }
  return {
    remainingFraction: lowest.remainingFraction,
    remainingPercent: lowest.remainingPercent,
    ...(lowest.resetTime ? { resetTime: lowest.resetTime } : {})
  };
}

function isGeminiModelId(modelId: string, displayName = ''): boolean {
  const id = modelId.toLowerCase();
  const name = displayName.toLowerCase();
  return (
    id.startsWith('gemini') ||
    id.includes('hydrogen') ||
    id.includes('neon') ||
    id.includes('carbon') ||
    id.includes('argon') ||
    name.includes('gemini')
  );
}

function isClaudeOrGptModelId(modelId: string, displayName = ''): boolean {
  const id = modelId.toLowerCase();
  const name = displayName.toLowerCase();
  return (
    id.startsWith('claude') ||
    id.startsWith('gpt') ||
    name.includes('claude') ||
    name.includes('gpt')
  );
}

function parseQuotaSummaryGroups(
  summaryBody: unknown,
  rawEntries: RawBucketEntry[]
): { gemini?: GeminiQuotaGroupSummary; claudeGpt?: GeminiQuotaGroupSummary } {
  let geminiGroup: GeminiQuotaGroupSummary | undefined;
  let claudeGptGroup: GeminiQuotaGroupSummary | undefined;

  const wrapped = isRecord(summaryBody) ? summaryBody.data ?? summaryBody.response : undefined;
  const body = isRecord(wrapped) ? wrapped : summaryBody;
  const groups = isRecord(body) ? body.groups ?? body.quotaGroups ?? body.quota_groups : undefined;
  if (Array.isArray(groups)) {
    for (const rawGroup of groups) {
      if (!isRecord(rawGroup)) continue;
      const displayName = asString(rawGroup.displayName ?? rawGroup.display_name ?? rawGroup.name) ?? '';
      const description = asString(rawGroup.description);
      const buckets = rawGroup.buckets ?? rawGroup.quotaBuckets ?? rawGroup.quota_buckets ?? rawGroup.windows;
      if (!Array.isArray(buckets)) continue;

      for (const bucket of buckets) {
        if (!isRecord(bucket) || bucket.disabled === true) continue;
        const window = quotaWindowType(bucket);
        const info = quotaWindowInfo(bucket);
        if (!window || !info) continue;
        const bucketId = (asString(bucket.bucketId ?? bucket.bucket_id ?? bucket.id) ?? '').toLowerCase();
        const identity = (asString(rawGroup.groupId ?? rawGroup.group_id ?? rawGroup.id) ?? '').toLowerCase() + ' ' + displayName.toLowerCase();
        const family = /^(?:1p|gemini)/.test(bucketId) ? 'gemini'
          : /^(?:3p|claude|gpt)/.test(bucketId) ? 'claude-gpt'
          : identity.includes('gemini') || /\b1p\b/.test(identity) ? 'gemini'
          : /claude|gpt|\b3p\b/.test(identity) ? 'claude-gpt' : undefined;
        if (!family) continue;
        const existing = family === 'gemini' ? geminiGroup : claudeGptGroup;
        const field = window === 'weekly' ? 'weekly' : 'fiveHour';
        const group: GeminiQuotaGroupSummary = {
          id: family, displayName: displayName || (family === 'gemini' ? 'Gemini Models' : 'Claude & GPT Models'),
          ...(description ? { description } : {}), ...existing,
          [field]: lowestWindow(existing?.[field], info)
        };
        if (family === 'gemini') geminiGroup = group;
        else claudeGptGroup = group;
      }
    }
  }

  const geminiEntries = rawEntries.filter((b) => isGeminiModelId(b.modelId, b.displayName));
  const claudeGptEntries = rawEntries.filter((b) => isClaudeOrGptModelId(b.modelId, b.displayName));

  const geminiWeeklyFallback = pickLowestBucketWindow(
    geminiEntries.filter((b) => b.windowType === 'weekly')
  );
  const geminiFiveHourFallback = pickLowestBucketWindow(
    geminiEntries.filter((b) => b.windowType === '5h')
  );

  if (geminiGroup) {
    if (!geminiGroup.weekly && geminiWeeklyFallback) {
      geminiGroup = { ...geminiGroup, weekly: geminiWeeklyFallback };
    }
    if (!geminiGroup.fiveHour && geminiFiveHourFallback) {
      geminiGroup = { ...geminiGroup, fiveHour: geminiFiveHourFallback };
    }
  } else if (geminiWeeklyFallback || geminiFiveHourFallback) {
    geminiGroup = {
      id: 'gemini',
      displayName: 'Gemini Models',
      ...(geminiWeeklyFallback ? { weekly: geminiWeeklyFallback } : {}),
      ...(geminiFiveHourFallback ? { fiveHour: geminiFiveHourFallback } : {})
    };
  }

  const claudeWeeklyFallback = pickLowestBucketWindow(
    claudeGptEntries.filter((b) => b.windowType === 'weekly')
  );
  const claudeFiveHourFallback = pickLowestBucketWindow(
    claudeGptEntries.filter((b) => b.windowType === '5h')
  );

  if (claudeGptGroup) {
    if (!claudeGptGroup.weekly && claudeWeeklyFallback) {
      claudeGptGroup = { ...claudeGptGroup, weekly: claudeWeeklyFallback };
    }
    if (!claudeGptGroup.fiveHour && claudeFiveHourFallback) {
      claudeGptGroup = { ...claudeGptGroup, fiveHour: claudeFiveHourFallback };
    }
  } else if (claudeWeeklyFallback || claudeFiveHourFallback) {
    claudeGptGroup = {
      id: 'claude-gpt',
      displayName: 'Claude & GPT Models',
      ...(claudeWeeklyFallback ? { weekly: claudeWeeklyFallback } : {}),
      ...(claudeFiveHourFallback ? { fiveHour: claudeFiveHourFallback } : {})
    };
  }

  return {
    ...(geminiGroup ? { gemini: geminiGroup } : {}),
    ...(claudeGptGroup ? { claudeGpt: claudeGptGroup } : {})
  };
}

async function postOptionalAntigravityEndpoint(
  url: string,
  accessToken: string,
  resolvedProjectId: string | undefined,
  fetchImpl: FetchLike
): Promise<unknown> {
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: buildAntigravityHeaders(accessToken),
      body: JSON.stringify(resolvedProjectId ? { project: resolvedProjectId } : {}),
      signal: AbortSignal.timeout(GEMINI_PROBE_TIMEOUT_MS)
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return undefined;
    }
    return await response.json().catch(() => undefined);
  } catch {
    return undefined;
  }
}

const quotaRequests = new Map<string, Promise<GeminiAccountStatus>>();

export async function fetchGeminiQuota(
  account: GeminiAccountConfig,
  options?: { forceRefresh?: boolean; maxAgeMs?: number; fetchImpl?: FetchLike; pollIntervalMs?: number }
): Promise<GeminiAccountStatus> {
  if (!options?.forceRefresh) {
    const cached = getCachedGeminiStatus(account.id);
    if (cached && (options?.maxAgeMs === undefined || Date.now() - Date.parse(cached.lastChecked) < options.maxAgeMs)) {
      return cached;
    }
  }

  const pending = quotaRequests.get(account.id);
  if (pending) return pending;
  const request = probeGeminiQuota(account, options).finally(() => quotaRequests.delete(account.id));
  quotaRequests.set(account.id, request);
  return request;
}

async function probeGeminiQuota(
  account: GeminiAccountConfig,
  options?: { fetchImpl?: FetchLike; pollIntervalMs?: number }
): Promise<GeminiAccountStatus> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const pollIntervalMs = options?.pollIntervalMs ?? ONBOARD_POLL_INTERVAL_MS;

  const started = performance.now();
  let currentAccount = account;
  let tierLabel = getCachedGeminiStatus(account.id)?.tierLabel;

  // Validasi projectId yang tersimpan - jika tidak valid, hapus dan resolusi ulang
  const hadInvalidProjectId =
    Boolean(currentAccount.projectId) && !isValidCloudProjectId(currentAccount.projectId);
  if (hadInvalidProjectId) {
    currentAccount = { ...currentAccount, projectId: undefined };
  }

  try {
    currentAccount = await ensureFreshGeminiToken(currentAccount, fetchImpl);
  } catch (error) {
    const status: GeminiAccountStatus = {
      accountId: account.id,
      online: false,
      latencyMs: Math.round(performance.now() - started),
      tierLabel,
      buckets: [],
      lastChecked: new Date().toISOString(),
      errorMessage: error instanceof Error ? error.message : 'Gagal memperbarui OAuth token.'
    };
    setCachedGeminiStatus(account.id, status);
    return status;
  }

  try {
    let activeOrigin = accountOriginCache.get(account.id) ?? ANTIGRAVITY_DAILY_ORIGIN;

    if (!isValidCloudProjectId(currentAccount.projectId) || !tierLabel) {
      const codeAssist = await loadCodeAssistInfo(
        currentAccount.accessToken,
        fetchImpl,
        pollIntervalMs
      );
      activeOrigin = codeAssist.origin;
      accountOriginCache.set(account.id, activeOrigin);

      if (codeAssist.tierLabel) {
        tierLabel = codeAssist.tierLabel;
      }
      if (
        isValidCloudProjectId(codeAssist.projectId) &&
        codeAssist.projectId !== currentAccount.projectId
      ) {
        currentAccount = {
          ...currentAccount,
          projectId: codeAssist.projectId
        };
        await upsertGeminiAccount(currentAccount);
      } else if (hadInvalidProjectId) {
        // Project ID sebelumnya tidak valid (mis. aicode-consumers), simpan perubahan
        await upsertGeminiAccount(currentAccount);
      }
    }

    const resolvedProjectId = isValidCloudProjectId(currentAccount.projectId)
      ? currentAccount.projectId
      : undefined;

    const quotaStarted = performance.now();
    const retrieveQuotaUrl = `${activeOrigin}/v1internal:retrieveUserQuota`;
    const [response, summaryBody, availableModelsBody] = await Promise.all([
      fetchImpl(retrieveQuotaUrl, {
        method: 'POST',
        headers: buildAntigravityHeaders(currentAccount.accessToken),
        body: JSON.stringify(resolvedProjectId ? { project: resolvedProjectId } : {}),
        signal: AbortSignal.timeout(GEMINI_PROBE_TIMEOUT_MS)
      }).catch(() => undefined),
      postOptionalAntigravityEndpoint(
        `${activeOrigin}/v1internal:retrieveUserQuotaSummary`,
        currentAccount.accessToken,
        resolvedProjectId,
        fetchImpl
      ),
      postOptionalAntigravityEndpoint(
        `${activeOrigin}/v1internal:fetchAvailableModels`,
        currentAccount.accessToken,
        resolvedProjectId,
        fetchImpl
      )
    ]);

    const latencyMs = Math.round(performance.now() - quotaStarted);

    const body: unknown = response?.ok ? await response.json().catch(() => undefined) : undefined;
    const initialDisplayMap = parseAvailableModels(availableModelsBody, []).displayNameMap;
    const rawEntries = isRecord(body) ? parseRawQuotaBuckets(body.buckets, initialDisplayMap) : [];
    const quotaSummary = parseQuotaSummaryGroups(summaryBody, rawEntries);
    const hasSummary = Boolean(quotaSummary.gemini || quotaSummary.claudeGpt);

    if (!isRecord(body) && !hasSummary) {
      const errorMessage = response && !response.ok
        ? await readErrorMessage(response, 'Gagal mengambil kuota Google Gemini')
        : 'Google tidak mengembalikan data kuota yang dapat dibaca.';
      const status: GeminiAccountStatus = {
        accountId: account.id,
        online: false,
        latencyMs,
        tierLabel,
        buckets: [],
        lastChecked: new Date().toISOString(),
        errorMessage
      };
      setCachedGeminiStatus(account.id, status);
      return status;
    }

    if (response && !response.ok) await response.body?.cancel().catch(() => undefined);
    const buckets = deduplicateQuotaBuckets(rawEntries);
    const { models: availableModels } = parseAvailableModels(availableModelsBody, buckets);

    const status: GeminiAccountStatus = {
      accountId: account.id,
      online: true,
      latencyMs,
      tierLabel: tierLabel ?? 'Google One AI Pro',
      buckets,
      ...(availableModels.length > 0 ? { availableModels } : {}),
      ...(hasSummary ? { quotaSummary } : {}),
      lastChecked: new Date().toISOString()
    };
    setCachedGeminiStatus(account.id, status);
    return status;
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === 'TimeoutError';
    const status: GeminiAccountStatus = {
      accountId: account.id,
      online: false,
      latencyMs: Math.round(performance.now() - started),
      tierLabel,
      buckets: [],
      lastChecked: new Date().toISOString(),
      errorMessage: isTimeout
        ? `Timeout setelah ${GEMINI_PROBE_TIMEOUT_MS}ms saat menghubungi Google API.`
        : error instanceof Error
          ? error.message
          : 'Gagal terhubung ke API Google Gemini.'
    };
    setCachedGeminiStatus(account.id, status);
    return status;
  }
}

function extractGeminiReplyText(body: unknown): string | undefined {
  if (!isRecord(body)) return undefined;
  const responseObj = isRecord(body.response) ? body.response : body;
  const candidates = responseObj.candidates;
  if (!Array.isArray(candidates) || !isRecord(candidates[0])) return undefined;

  const content = candidates[0].content;
  if (!isRecord(content) || !Array.isArray(content.parts)) return undefined;

  const text = content.parts
    .filter((part): part is Record<string, unknown> => isRecord(part) && part.thought !== true)
    .map((part) => part.text)
    .filter((part): part is string => typeof part === 'string')
    .join('');

  return text.length > 0 ? text : undefined;
}

function parseSseReplyText(rawText: string): string | undefined {
  const chunks: string[] = [];
  const lines = rawText.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const dataPayload = trimmed.slice(5).trim();
    if (!dataPayload || dataPayload === '[DONE]') continue;

    try {
      const parsed: unknown = JSON.parse(dataPayload);
      const chunkText = extractGeminiReplyText(parsed);
      if (chunkText) chunks.push(chunkText);
    } catch {
      // Abaikan chunk SSE yang bukan JSON
    }
  }

  if (chunks.length > 0) {
    return chunks.join('');
  }

  // Fallback jika server mengembalikan JSON biasa alih-alih SSE
  try {
    const parsed: unknown = JSON.parse(rawText);
    if (Array.isArray(parsed)) {
      const joined = parsed
        .map((item) => extractGeminiReplyText(item))
        .filter((part): part is string => Boolean(part))
        .join('');
      return joined || undefined;
    }
    return extractGeminiReplyText(parsed);
  } catch {
    return undefined;
  }
}

export async function testGeminiModel(
  accountId: string,
  modelKey: string,
  prompt: string,
  fetchImpl: FetchLike = fetch
): Promise<TestGeminiModelResult> {
  const account = await getGeminiAccountById(accountId);
  if (!account) {
    return {
      success: false,
      latencyMs: 0,
      statusCode: 404,
      errorMessage: 'Akun Google Gemini tidak ditemukan.'
    };
  }

  let currentAccount: GeminiAccountConfig;
  try {
    currentAccount = await ensureFreshGeminiToken(account, fetchImpl);
  } catch (error) {
    return {
      success: false,
      latencyMs: 0,
      statusCode: 401,
      errorMessage: error instanceof Error ? error.message : 'Gagal memperbarui OAuth token.'
    };
  }

  const hadInvalidProjectId =
    Boolean(currentAccount.projectId) && !isValidCloudProjectId(currentAccount.projectId);
  if (hadInvalidProjectId) {
    currentAccount = { ...currentAccount, projectId: undefined };
  }

  let activeOrigin = accountOriginCache.get(account.id) ?? ANTIGRAVITY_DAILY_ORIGIN;

  if (!isValidCloudProjectId(currentAccount.projectId)) {
    try {
      const codeAssist = await loadCodeAssistInfo(currentAccount.accessToken, fetchImpl);
      activeOrigin = codeAssist.origin;
      accountOriginCache.set(account.id, activeOrigin);

      if (isValidCloudProjectId(codeAssist.projectId)) {
        currentAccount = { ...currentAccount, projectId: codeAssist.projectId };
        await upsertGeminiAccount(currentAccount);
      } else if (hadInvalidProjectId) {
        await upsertGeminiAccount(currentAccount);
      }
    } catch {
      // Lanjutkan tanpa projectId jika loadCodeAssist & onboardUser gagal
    }
  }

  const resolvedProjectId = isValidCloudProjectId(currentAccount.projectId)
    ? currentAccount.projectId
    : undefined;

  const started = performance.now();
  try {
    const streamGenerateUrl = `${activeOrigin}/v1internal:streamGenerateContent?alt=sse`;
    const response = await fetchImpl(streamGenerateUrl, {
      method: 'POST',
      headers: buildAntigravityHeaders(currentAccount.accessToken),
      body: JSON.stringify({
        ...(resolvedProjectId ? { project: resolvedProjectId } : {}),
        model: modelKey,
        userAgent: 'antigravity',
        requestType: 'agent',
        requestId: randomUUID(),
        request: {
          sessionId: randomUUID(),
          contents: [
            {
              role: 'user',
              parts: [{ text: prompt }]
            }
          ]
        }
      }),
      signal: AbortSignal.timeout(GEMINI_PROBE_TIMEOUT_MS)
    });

    const latencyMs = Math.round(performance.now() - started);

    if (!response.ok) {
      return {
        success: false,
        latencyMs,
        statusCode: response.status,
        errorMessage: await readErrorMessage(response, 'Gagal mengirim pesan uji ke model Gemini')
      };
    }

    const rawText = await response.text();
    let replyText = parseSseReplyText(rawText);
    if (!replyText) {
      try {
        const parsed: unknown = JSON.parse(rawText);
        replyText = extractMultiFormatReplyText(parsed) ?? summarizeRawJsonResponse(parsed);
      } catch {
        replyText = summarizeRawJsonResponse(rawText);
      }
    }
    return {
      success: true,
      latencyMs,
      statusCode: response.status,
      replyText
    };
  } catch (error) {
    const latencyMs = Math.round(performance.now() - started);
    const isTimeout = error instanceof Error && error.name === 'TimeoutError';
    return {
      success: false,
      latencyMs,
      errorMessage: isTimeout
        ? `Timeout setelah ${GEMINI_PROBE_TIMEOUT_MS}ms saat menguji model Gemini.`
        : error instanceof Error
          ? error.message
          : 'Tidak dapat terhubung ke endpoint streamGenerateContent Google Gemini.'
    };
  }
}
