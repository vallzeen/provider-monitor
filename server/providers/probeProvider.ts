import dotenv from 'dotenv';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  EXCLUDED_PROVIDERS,
  type OpenCodeConfigFile,
  type OpenCodeProviderConfig,
  type ProviderStatusInfo
} from '../../shared/types.js';

export const PROBE_TIMEOUT_MS = 8000;

export interface ProbeTarget {
  id: string;
  name: string;
  baseURL?: string;
  apiKey?: string;
  headers: Record<string, string>;
}

export interface ProviderQuota {
  remainingRequests?: number;
  remainingTokens?: number;
  hardLimitUsd?: number;
  usedUsd?: number;
  remainingUsd?: number;
}

export interface ProviderProbeResult extends ProviderStatusInfo {
  checkedAt: string;
  online: boolean;
  latencyMs?: number;
  httpStatus?: number;
  quotaSource: 'billing' | 'rate-limit' | 'manual';
  quota?: ProviderQuota;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

type Env = Record<string, string | undefined>;

const ENV_REF = /^\{env:([A-Za-z_][A-Za-z0-9_]*)\}$/;
const REQUEST_HEADERS = [
  'x-ratelimit-remaining-requests',
  'x-ratelimit-remaining',
  'ratelimit-remaining'
] as const;
const TOKEN_HEADERS = ['x-ratelimit-remaining-tokens'] as const;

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
    .map(([id, provider]) => ({
      id,
      name: provider.name ?? id,
      baseURL: provider.settings?.baseURL ?? provider.baseURL,
      apiKey: resolveSecret(provider.settings?.apiKey ?? provider.apiKey, env),
      headers: {
        ...resolveHeaders(provider.settings?.headers, env),
        ...resolveHeaders(provider.headers, env)
      }
    }));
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

// ---------- Kuota ----------

// Mendukung angka biasa ("120") maupun format terstruktur ("remaining=120" / "r=120").
function parseHeaderNumber(value: string | null): number | undefined {
  if (value === null) return undefined;
  const match = /(?:remaining=|r=)?(\d+(?:\.\d+)?)/i.exec(value);
  return match ? Number(match[1]) : undefined;
}

function firstHeaderNumber(headers: Headers, names: readonly string[]): number | undefined {
  for (const name of names) {
    const parsed = parseHeaderNumber(headers.get(name));
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

export function parseRateLimit(headers: Headers): ProviderQuota | undefined {
  const remainingRequests = firstHeaderNumber(headers, REQUEST_HEADERS);
  const remainingTokens = firstHeaderNumber(headers, TOKEN_HEADERS);
  if (remainingRequests === undefined && remainingTokens === undefined) return undefined;
  return { remainingRequests, remainingTokens };
}

function toNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function billingRoot(baseURL: string): string {
  return /\/v1$/i.test(baseURL) ? baseURL : `${baseURL}/v1`;
}

// Hanya membaca body JSON; respons lain (mis. halaman HTML fallback) dibuang tanpa dibaca.
async function getJson(
  url: string,
  headers: Record<string, string>,
  fetchImpl: FetchLike,
  timeoutMs: number
): Promise<unknown> {
  try {
    const response = await fetchImpl(url, { method: 'GET', headers, signal: AbortSignal.timeout(timeoutMs) });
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
  timeoutMs: number = PROBE_TIMEOUT_MS
): Promise<ProviderQuota | undefined> {
  const root = `${billingRoot(baseURL)}/dashboard/billing`;
  const subscription = await getJson(`${root}/subscription`, headers, fetchImpl, timeoutMs);
  if (!isRecord(subscription)) return undefined;

  const hardLimitUsd =
    toNumber(subscription.hard_limit_usd) ?? toNumber(subscription.system_hard_limit_usd);
  if (hardLimitUsd === undefined) return undefined;

  const start = new Date();
  start.setUTCDate(start.getUTCDate() - 99);
  const end = new Date();
  end.setUTCDate(end.getUTCDate() + 1);
  const usage = await getJson(
    `${root}/usage?start_date=${isoDay(start)}&end_date=${isoDay(end)}`,
    headers,
    fetchImpl,
    timeoutMs
  );

  // total_usage dilaporkan dalam sen USD.
  const totalCents = isRecord(usage) ? toNumber(usage.total_usage) : undefined;
  if (totalCents === undefined) return { hardLimitUsd };

  const usedUsd = Math.round(totalCents) / 100;
  return { hardLimitUsd, usedUsd, remainingUsd: Math.max(0, Math.round((hardLimitUsd - usedUsd) * 100) / 100) };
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
    return { status: 'unknown', online: false, message: 'baseURL tidak dikonfigurasi', checkedAt, quotaSource: 'manual' };
  }
  if (!target.apiKey) {
    return { status: 'unknown', online: false, message: 'API key tidak tersedia', checkedAt, quotaSource: 'manual' };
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
      status: 'error',
      online: false,
      message: isTimeout
        ? `Timeout setelah ${timeoutMs}ms`
        : `Gagal terhubung: ${error instanceof Error ? error.message : String(error)}`,
      checkedAt,
      latencyMs: Date.now() - started,
      quotaSource: 'manual'
    };
  }

  const latencyMs = Date.now() - started;
  // Daftar model tidak dipakai; body dibatalkan agar koneksi dan buffer segera dilepas.
  await response.body?.cancel().catch(() => undefined);

  const base = {
    ...statusFromHttp(response.status),
    online: true,
    checkedAt,
    latencyMs,
    httpStatus: response.status
  };
  const rateLimit = parseRateLimit(response.headers);
  // Billing hanya dicek jika key valid, agar provider mati/ditolak tidak memicu request tambahan.
  const billing = response.ok ? await probeBilling(baseURL, headers, fetchImpl, timeoutMs) : undefined;

  if (billing) return { ...base, quotaSource: 'billing', quota: { ...rateLimit, ...billing } };
  if (rateLimit) return { ...base, quotaSource: 'rate-limit', quota: rateLimit };
  return { ...base, quotaSource: 'manual' };
}
