import type { ProviderQuota } from '../../shared/types.js';

/**
 * Auto-fetcher kuota multi-strategi.
 *
 * Modul ini dipakai setelah `probeBilling()` di `probeProvider.ts` gagal
 * menemukan data saldo. Strategi yang dicoba:
 *
 * 1. Endpoint billing khas OpenAI / relay (ditangani `probeBilling`).
 * 2. Endpoint user/self khas One-API / New-API (quota integer / 500000).
 * 3. Endpoint credits khas OpenRouter / SiliconFlow / DeepSeek / Moonshot.
 * 4. Header respons (rate limit, saldo kredit, sisa kuota).
 *
 * Semua endpoint kandidat dipanggil paralel dengan timeout pendek agar
 * pemanggilan status poller tidak tertahan lama. Nilai yang tidak ditemukan
 * dikembalikan sebagai `undefined` — pemanggil yang memutuskan untuk
 * menyembunyikan baris kuota.
 */

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface QuotaHeaderInspection {
  /** Sisa/limit request & token dari header rate limit. */
  quota?: ProviderQuota;
  /** Saldo kredit dari header non-standar (mis. `x-credits-remaining`). */
  remainingCredits?: number;
  /** Mata uang saldo kredit bila header menyebutkannya. */
  creditUnit?: string;
}

export interface QuotaApiResult {
  remainingCredits?: number;
  totalCredits?: number;
  usedCredits?: number;
  creditUnit?: string;
  quota?: ProviderQuota;
}

export const QUOTA_API_TIMEOUT_MS = 3500;
const ONE_API_QUOTA_DIVISOR = 500000;

const REQUEST_HEADERS = [
  'x-ratelimit-remaining-requests',
  'x-ratelimit-remaining',
  'ratelimit-remaining'
] as const;
const LIMIT_REQUEST_HEADERS = [
  'x-ratelimit-limit-requests',
  'x-ratelimit-limit',
  'ratelimit-limit'
] as const;
const TOKEN_HEADERS = ['x-ratelimit-remaining-tokens'] as const;
const LIMIT_TOKEN_HEADERS = ['x-ratelimit-limit-tokens'] as const;
const CREDIT_HEADERS = [
  'x-credits-remaining',
  'x-credit-remaining',
  'x-credits-balance',
  'x-credit-balance',
  'x-quota-remaining',
  'x-balance'
] as const;
const CREDIT_UNIT_HEADERS = ['x-credits-currency', 'x-credit-currency', 'x-currency'] as const;

const REMAINING_KEYS = [
  'remaining_credits',
  'remaining_balance',
  'remaining',
  'available_balance',
  'availableBalance',
  'total_balance',
  'totalBalance',
  'credit_balance',
  'credits_remaining',
  'balance',
  'charge_balance',
  'chargeBalance',
  'granted_balance',
  'grantedBalance',
  'topped_up_balance',
  'toppedUpBalance',
  'remain_quota',
  'quota'
] as const;
const TOTAL_KEYS = [
  'total_credits',
  'total_granted',
  'hard_limit_usd',
  'quota_limit',
  'credit_limit',
  'creditLimit'
] as const;
const USED_KEYS = [
  'total_usage',
  'used_quota',
  'used_credits',
  'used_balance',
  'used',
  'usage',
  'consumed',
  'spent'
] as const;
const CURRENCY_KEYS = [
  'currency',
  'credit_currency',
  'creditCurrency',
  'credit_unit',
  'creditUnit',
  'unit',
  'quota_unit'
] as const;
const WRAPPER_KEYS = ['data', 'result', 'user', 'account', 'billing', 'info', 'payload'] as const;

interface QuotaEndpoint {
  path: string;
  /** Mata uang default bila payload tidak menyebutkannya. */
  currency?: string;
}

const QUOTA_ENDPOINTS: readonly QuotaEndpoint[] = [
  { path: '/api/user/self' }, // One-API / New-API
  { path: '/api/v1/user/self' },
  { path: '/api/status' }, // Aggregator New-API / One-API status
  { path: '/v1/credits', currency: 'USD' }, // OpenRouter
  { path: '/api/v1/credits', currency: 'USD' },
  { path: '/v1/me' },
  { path: '/user/info', currency: 'CNY' }, // SiliconFlow
  { path: '/v1/user/info', currency: 'CNY' },
  { path: '/v1/user/balance', currency: 'CNY' }, // Moonshot
  { path: '/v1/users/me/balance', currency: 'CNY' },
  { path: '/user/balance' }, // DeepSeek
  { path: '/v1/balance' }
];

// Mendukung angka biasa ("120", "1,234.50", "$12.5") maupun format terstruktur ("remaining=120" / "r=120").
function parseHeaderNumber(value: string | null): number | undefined {
  if (value === null) return undefined;
  const cleaned = value.replace(/,/g, '');
  const match = /(?:remaining=|r=)?[$¥]?\s*(\d+(?:\.\d+)?)/i.exec(cleaned);
  return match ? Number(match[1]) : undefined;
}

function inferCurrencyFromHeader(headers: Headers, names: readonly string[]): string | undefined {
  for (const name of names) {
    const raw = headers.get(name);
    if (!raw) continue;
    if (raw.includes('$')) return 'USD';
    if (raw.includes('¥')) return 'CNY';
  }
  return undefined;
}

function firstHeaderNumber(headers: Headers, names: readonly string[]): number | undefined {
  for (const name of names) {
    const parsed = parseHeaderNumber(headers.get(name));
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

function firstHeaderString(headers: Headers, names: readonly string[]): string | undefined {
  for (const name of names) {
    const value = headers.get(name)?.trim();
    if (value) return value;
  }
  return undefined;
}

/**
 * Membaca kuota yang bisa disimpulkan langsung dari header respons HTTP.
 * Dipakai oleh `parseRateLimit()` di `probeProvider.ts` agar perilaku lama
 * tetap sama, sekaligus mendukung header saldo kredit.
 */
export function inspectQuotaHeaders(headers: Headers): QuotaHeaderInspection {
  const remainingRequests = firstHeaderNumber(headers, REQUEST_HEADERS);
  const limitRequests = firstHeaderNumber(headers, LIMIT_REQUEST_HEADERS);
  const remainingTokens = firstHeaderNumber(headers, TOKEN_HEADERS);
  const limitTokens = firstHeaderNumber(headers, LIMIT_TOKEN_HEADERS);
  const remainingCredits = firstHeaderNumber(headers, CREDIT_HEADERS);
  const creditUnit =
    normalizeCurrency(firstHeaderString(headers, CREDIT_UNIT_HEADERS)) ??
    inferCurrencyFromHeader(headers, CREDIT_HEADERS);

  const quota: ProviderQuota = {};
  if (remainingRequests !== undefined) quota.remainingRequests = remainingRequests;
  if (limitRequests !== undefined) quota.limitRequests = limitRequests;
  if (remainingTokens !== undefined) quota.remainingTokens = remainingTokens;
  if (limitTokens !== undefined) quota.limitTokens = limitTokens;

  const hasRateLimit =
    remainingRequests !== undefined ||
    limitRequests !== undefined ||
    remainingTokens !== undefined ||
    limitTokens !== undefined;

  return {
    ...(hasRateLimit ? { quota } : {}),
    ...(remainingCredits !== undefined ? { remainingCredits } : {}),
    ...(creditUnit ? { creditUnit } : {})
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim().replace(/[$,\s]/g, '');
    if (!trimmed) return undefined;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function pickNumber(record: Record<string, unknown>, keys: readonly string[]): number | undefined {
  for (const key of keys) {
    const value = toNumber(record[key]);
    if (value !== undefined) return value;
  }
  return undefined;
}

function pickString(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

function normalizeCurrency(raw?: string): string | undefined {
  if (!raw) return undefined;
  const upper = raw.trim().toUpperCase();
  if (!upper) return undefined;
  if (upper === '$' || upper === 'US$' || upper === 'USD') return 'USD';
  if (upper === '¥' || upper === 'RMB' || upper === 'CNY') return 'CNY';
  return upper;
}

function roundMoney(value: number): number {
  return Math.round(value * 10000) / 10000;
}

// DeepSeek: { balance_infos: [{ currency, total_balance, granted_balance, topped_up_balance }] }
function fromBalanceInfos(
  record: Record<string, unknown>,
  currencyHint?: string
): QuotaApiResult | undefined {
  const infos = record.balance_infos;
  if (!Array.isArray(infos)) return undefined;

  for (const info of infos) {
    if (!isRecord(info)) continue;
    const total =
      toNumber(info.total_balance) ??
      toNumber(info.balance) ??
      toNumber(info.granted_balance) ??
      toNumber(info.topped_up_balance);
    if (total === undefined) continue;
    const creditUnit =
      normalizeCurrency(pickString(info, CURRENCY_KEYS)) ?? normalizeCurrency(currencyHint);
    return {
      remainingCredits: roundMoney(total),
      ...(creditUnit ? { creditUnit } : {}),
      ...(creditUnit === 'USD' ? { quota: { remainingUsd: roundMoney(total) } } : {})
    };
  }

  return undefined;
}

// One-API / New-API: quota berupa integer unit token, 500000 unit = 1 USD.
function fromOneApi(record: Record<string, unknown>): QuotaApiResult | undefined {
  const quota = toNumber(record.quota) ?? toNumber(record.remain_quota);
  const usedQuota = toNumber(record.used_quota);
  if (quota === undefined) return undefined;

  const looksLikeUnits =
    usedQuota !== undefined || (Number.isInteger(quota) && Math.abs(quota) >= 1000);
  if (!looksLikeUnits) return undefined;

  const remainingCredits = roundMoney(quota / ONE_API_QUOTA_DIVISOR);
  const usedCredits = usedQuota !== undefined ? roundMoney(usedQuota / ONE_API_QUOTA_DIVISOR) : undefined;
  const totalCredits =
    usedCredits !== undefined ? roundMoney(remainingCredits + usedCredits) : undefined;

  return {
    remainingCredits,
    ...(usedCredits !== undefined ? { usedCredits } : {}),
    ...(totalCredits !== undefined ? { totalCredits } : {}),
    creditUnit: 'USD',
    quota: {
      remainingUsd: remainingCredits,
      ...(usedCredits !== undefined ? { usedUsd: usedCredits } : {}),
      ...(totalCredits !== undefined ? { hardLimitUsd: totalCredits } : {})
    }
  };
}

function fromGeneric(
  record: Record<string, unknown>,
  currencyHint?: string
): QuotaApiResult | undefined {
  const remaining = pickNumber(record, REMAINING_KEYS);
  const total = pickNumber(record, TOTAL_KEYS);
  const used = pickNumber(record, USED_KEYS);

  if (remaining === undefined && total === undefined && used === undefined) return undefined;

  let remainingCredits = remaining;
  let totalCredits = total;
  let usedCredits = used;

  if (remainingCredits === undefined && totalCredits !== undefined) {
    remainingCredits = Math.max(0, totalCredits - (usedCredits ?? 0));
  }
  if (usedCredits === undefined && totalCredits !== undefined && remainingCredits !== undefined) {
    usedCredits = Math.max(0, totalCredits - remainingCredits);
  }
  if (totalCredits === undefined && remainingCredits !== undefined && usedCredits !== undefined) {
    totalCredits = remainingCredits + usedCredits;
  }

  // Tanpa nilai saldo tersisa, baris kuota tidak bisa ditampilkan.
  if (remainingCredits === undefined) return undefined;

  const creditUnit =
    normalizeCurrency(pickString(record, CURRENCY_KEYS)) ?? normalizeCurrency(currencyHint);

  return {
    remainingCredits: roundMoney(remainingCredits),
    ...(totalCredits !== undefined ? { totalCredits: roundMoney(totalCredits) } : {}),
    ...(usedCredits !== undefined ? { usedCredits: roundMoney(usedCredits) } : {}),
    ...(creditUnit ? { creditUnit } : {}),
    ...(creditUnit === 'USD'
      ? {
          quota: {
            ...(totalCredits !== undefined ? { hardLimitUsd: roundMoney(totalCredits) } : {}),
            ...(usedCredits !== undefined ? { usedUsd: roundMoney(usedCredits) } : {}),
            remainingUsd: roundMoney(remainingCredits)
          }
        }
      : {})
  };
}

function normalizePayload(
  payload: unknown,
  currencyHint?: string,
  depth = 0
): QuotaApiResult | undefined {
  if (depth > 3 || !isRecord(payload)) return undefined;
  if (
    depth === 0 &&
    (payload.success === false || payload.ok === false || payload.status === false)
  ) {
    return undefined;
  }

  const balanceInfos = fromBalanceInfos(payload, currencyHint);
  if (balanceInfos) return balanceInfos;

  const oneApi = fromOneApi(payload);
  if (oneApi) return oneApi;

  const generic = fromGeneric(payload, currencyHint);
  if (generic) return generic;

  for (const key of WRAPPER_KEYS) {
    const nested = normalizePayload(payload[key], currencyHint, depth + 1);
    if (nested) return nested;
  }

  return undefined;
}

function getOrigin(baseURL: string): string | undefined {
  try {
    return new URL(baseURL).origin;
  } catch {
    return undefined;
  }
}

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
      signal: AbortSignal.timeout(timeoutMs)
    });
    const isJson = response.headers.get('content-type')?.includes('json') ?? false;
    if (!response.ok || !isJson) {
      await response.body?.cancel().catch(() => undefined);
      return undefined;
    }
    return await response.json();
  } catch {
    // Endpoint kuota bersifat opsional; kegagalan berarti datanya tidak tersedia.
    return undefined;
  }
}

/**
 * Mencoba seluruh endpoint kuota kandidat secara paralel dan mengembalikan
 * hasil valid pertama. `undefined` berarti tidak ada data saldo sama sekali.
 */
export async function fetchQuotaFromApis(
  baseURL: string,
  headers: Record<string, string>,
  fetchImpl: FetchLike = fetch,
  timeoutMs: number = QUOTA_API_TIMEOUT_MS
): Promise<QuotaApiResult | undefined> {
  const origin = getOrigin(baseURL);
  if (!origin) return undefined;

  const attempts = QUOTA_ENDPOINTS.map(async (endpoint) => {
    const payload = await getJson(`${origin}${endpoint.path}`, headers, fetchImpl, timeoutMs);
    if (payload === undefined) return undefined;
    return normalizePayload(payload, endpoint.currency);
  });

  const winner = await Promise.any(
    attempts.map(async (attempt) => {
      const result = await attempt;
      if (!result) throw new Error('no-quota-data');
      return result;
    })
  ).catch(() => undefined);

  return winner;
}
