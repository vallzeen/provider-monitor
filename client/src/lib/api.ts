import type {
  ConfigBackupInfo,
  ConfigFileView,
  ConfigValidateResponse,
  ExchangeGeminiOAuthPayload,
  ExtendedProviderMeta,
  GeminiAccountStatus,
  GeminiAccountViewModel,
  GeminiOAuthStatusResult,
  HealthLogListResponse,
  HealthLogStatus,
  NormalizedCreditInfo,
  NormalizedModel,
  NormalizedProvider,
  NormalizedStatus,
  OpenCodeModelConfig,
  OpenCodeProviderConfig,
  OverviewRange,
  OverviewResponse,
  PlaygroundComparePayload,
  PlaygroundCompareResponse,
  PlaygroundCompareResult,
  QuickMetaPatch,
  RoutingConfig,
  RoutingNode,
  RoutingSavePayload,
  RoutingTestResponse,
  StartGeminiOAuthPayload,
  StartGeminiOAuthResult,
  TestConnectionPayload,
  TestConnectionResult,
  TestGeminiModelPayload,
  TestGeminiModelResult,
  TestModelMessagePayload,
  TestModelMessageResult,
  UpsertGeminiAccountPayload,
  UpsertProviderPayload
} from '../types';

export class ApiError extends Error {
  status: number;
  payload?: unknown;

  constructor(message: string, status: number, payload?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

export class UnauthorizedError extends ApiError {
  constructor(message = 'Sesi berakhir atau belum login.') {
    super(message, 401);
    this.name = 'UnauthorizedError';
  }
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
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

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0);
}

async function parseJsonSafe(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
}

function extractErrorMessage(payload: unknown, fallback: string): string {
  if (isRecord(payload)) {
    const msg = asString(payload.error) ?? asString(payload.message);
    if (msg) return msg;
  }
  return fallback;
}

async function request<T>(input: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(input, {
    credentials: 'include',
    ...init,
    headers
  });

  const payload = await parseJsonSafe(response);

  if (response.status === 401) {
    throw new UnauthorizedError(extractErrorMessage(payload, 'Autentikasi diperlukan.'));
  }

  if (!response.ok) {
    throw new ApiError(
      extractErrorMessage(payload, `Permintaan gagal (${response.status})`),
      response.status,
      payload
    );
  }

  return payload as T;
}

export function normalizeCreditInfo(
  raw: unknown,
  source: 'auto' | 'manual'
): NormalizedCreditInfo | undefined {
  if (!isRecord(raw)) return undefined;

  const nested =
    (isRecord(raw.credits) ? raw.credits : undefined) ??
    (isRecord(raw.credit) ? raw.credit : undefined) ??
    (isRecord(raw.quota) ? raw.quota : undefined) ??
    (isRecord(raw.usage) ? raw.usage : undefined) ??
    (isRecord(raw.billing) ? raw.billing : undefined);

  const src = nested ?? raw;

  const used = asNumber(
    src.used ??
      src.usedCredits ??
      src.usedUsd ??
      src.creditUsed ??
      src.manualLimitUsed ??
      src.manualCreditUsed ??
      src.spent ??
      src.consumed ??
      raw.usedCredits
  );
  const limit = asNumber(
    src.limit ??
      src.total ??
      src.totalCredits ??
      src.hardLimitUsd ??
      src.creditLimit ??
      src.manualLimitTotal ??
      src.manualCreditLimit ??
      src.max ??
      raw.totalCredits
  );
  const remaining = asNumber(
    src.remaining ??
      src.remainingCredits ??
      src.remainingUsd ??
      src.balance ??
      src.available ??
      src.creditRemaining ??
      src.manualCreditRemaining ??
      raw.remainingCredits
  );
  const currency = asString(
    src.currency ??
      src.creditUnit ??
      src.creditCurrency ??
      src.manualCreditCurrency ??
      raw.creditUnit
  );
  const unit = asString(src.unit);
  const label = asString(src.label ?? src.plan ?? src.tier ?? src.summary);
  const resetAt = asString(
    src.resetAt ?? src.resetsAt ?? src.creditResetAt ?? src.manualCreditResetAt ?? src.expiresAt
  );
  const note = asString(
    src.note ?? src.notes ?? src.manualCreditNote ?? src.limitNote
  );
  const unlimited = typeof src.unlimited === 'boolean' ? src.unlimited : undefined;

  let percentUsed = asNumber(src.percentUsed ?? src.percentage);
  if (percentUsed === undefined && limit !== undefined && limit > 0) {
    if (used !== undefined) {
      percentUsed = Math.min(100, Math.max(0, (used / limit) * 100));
    } else if (remaining !== undefined) {
      percentUsed = Math.min(100, Math.max(0, ((limit - remaining) / limit) * 100));
    }
  }

  const hasData =
    used !== undefined ||
    limit !== undefined ||
    remaining !== undefined ||
    percentUsed !== undefined ||
    unlimited !== undefined ||
    label !== undefined ||
    note !== undefined ||
    resetAt !== undefined;

  if (!hasData) return undefined;

  return {
    source,
    used,
    limit,
    remaining,
    currency,
    unit,
    percentUsed,
    unlimited,
    label,
    resetAt,
    note
  };
}

export function normalizeStatus(
  raw: unknown,
  fallbackProviderId?: string
): NormalizedStatus | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }

  const source = isRecord(raw.status) ? raw.status : raw;
  const providerId =
    asString(source.providerId) ??
    asString(raw.providerId) ??
    asString(raw.id) ??
    asString(raw.provider) ??
    fallbackProviderId;

  const rawStatus = asString(source.status)?.toLowerCase();
  const onlineFlag =
    typeof source.online === 'boolean'
      ? source.online
      : typeof source.ok === 'boolean'
        ? source.ok
        : typeof source.healthy === 'boolean'
          ? source.healthy
          : undefined;

  let status: NormalizedStatus['status'] = 'unknown';
  let online: boolean | null = null;

  if (onlineFlag !== undefined) {
    online = onlineFlag;
    status = onlineFlag ? 'active' : rawStatus === 'error' ? 'error' : 'inactive';
  } else if (rawStatus === 'online' || rawStatus === 'active' || rawStatus === 'ok' || rawStatus === 'healthy') {
    online = true;
    status = 'active';
  } else if (rawStatus === 'offline' || rawStatus === 'inactive' || rawStatus === 'down') {
    online = false;
    status = 'inactive';
  } else if (rawStatus === 'error' || rawStatus === 'failed' || rawStatus === 'timeout') {
    online = false;
    status = 'error';
  }

  const latencyMs = asNumber(source.latencyMs ?? source.latency ?? source.responseTimeMs ?? source.pingMs);
  const message = asString(source.message ?? source.errorMessage ?? source.error ?? source.reason);
  const errorMessage = asString(source.errorMessage) ?? (online === false ? message : undefined);
  const lastChecked = asString(source.lastChecked ?? source.checkedAt ?? source.updatedAt ?? source.timestamp);
  const checkedAt = asString(source.checkedAt ?? source.lastChecked ?? source.updatedAt ?? source.timestamp);

  const rawQuotaSource = asString(source.quotaSource)?.toLowerCase();
  const quotaSource: NormalizedStatus['quotaSource'] =
    rawQuotaSource === 'billing-api' || rawQuotaSource === 'billing'
      ? 'billing-api'
      : rawQuotaSource === 'rate-limit-header' || rawQuotaSource === 'rate-limit'
        ? 'rate-limit-header'
        : rawQuotaSource === 'manual'
          ? 'manual'
          : undefined;

  const rawQuota = isRecord(source.quota) ? source.quota : undefined;
  const remainingCredits = asNumber(source.remainingCredits ?? rawQuota?.remainingUsd);
  const totalCredits = asNumber(source.totalCredits ?? rawQuota?.hardLimitUsd);
  const usedCredits = asNumber(source.usedCredits ?? rawQuota?.usedUsd);
  const creditUnit =
    asString(source.creditUnit) ??
    (remainingCredits !== undefined || totalCredits !== undefined ? 'USD' : undefined);

  let rateLimitRemaining = asString(source.rateLimitRemaining);
  if (!rateLimitRemaining && rawQuota) {
    const remReq = asNumber(rawQuota.remainingRequests);
    const limReq = asNumber(rawQuota.limitRequests);
    const remTok = asNumber(rawQuota.remainingTokens);
    const parts: string[] = [];
    if (remReq !== undefined && limReq !== undefined) {
      parts.push(`${remReq.toLocaleString('en-US')} / ${limReq.toLocaleString('en-US')} req`);
    } else if (remReq !== undefined) {
      parts.push(`${remReq.toLocaleString('en-US')} req`);
    } else if (limReq !== undefined) {
      parts.push(`Limit ${limReq.toLocaleString('en-US')} req`);
    }
    if (remTok !== undefined) {
      parts.push(`${remTok.toLocaleString('en-US')} tokens`);
    }
    if (parts.length > 0) rateLimitRemaining = parts.join(' · ');
  }

  const quota = rawQuota
    ? {
        remainingRequests: asNumber(rawQuota.remainingRequests),
        limitRequests: asNumber(rawQuota.limitRequests),
        remainingTokens: asNumber(rawQuota.remainingTokens),
        limitTokens: asNumber(rawQuota.limitTokens),
        hardLimitUsd: asNumber(rawQuota.hardLimitUsd),
        usedUsd: asNumber(rawQuota.usedUsd),
        remainingUsd: asNumber(rawQuota.remainingUsd)
      }
    : undefined;

  const credits = normalizeCreditInfo(source, 'auto');

  const hasStatusData =
    online !== null ||
    status !== 'unknown' ||
    latencyMs !== undefined ||
    lastChecked !== undefined ||
    message !== undefined ||
    quotaSource !== undefined ||
    remainingCredits !== undefined ||
    totalCredits !== undefined ||
    rateLimitRemaining !== undefined ||
    credits !== undefined;

  if (!hasStatusData) {
    return undefined;
  }

  return {
    providerId,
    status,
    online,
    latencyMs,
    message,
    errorMessage,
    checkedAt,
    lastChecked,
    quotaSource,
    remainingCredits,
    totalCredits,
    usedCredits,
    creditUnit,
    rateLimitRemaining,
    quota,
    credits
  };
}

function normalizeModels(rawModels: unknown, configModels?: Record<string, OpenCodeModelConfig>): NormalizedModel[] {
  const result: NormalizedModel[] = [];

  if (Array.isArray(rawModels)) {
    for (const item of rawModels) {
      if (typeof item === 'string') {
        const cfg = configModels?.[item];
        result.push({
          key: item,
          name: asString(cfg?.name) ?? item,
          modelID: asString(cfg?.modelID) ?? asString(cfg?.id) ?? item,
          disabled: Boolean(cfg?.disabled),
          contextLimit: asNumber(cfg?.limit?.context),
          outputLimit: asNumber(cfg?.limit?.output),
          raw: cfg
        });
      } else if (isRecord(item)) {
        const key = asString(item.key) ?? asString(item.modelID) ?? asString(item.id) ?? asString(item.name);
        if (!key) continue;
        const cfg = configModels?.[key];
        const modelID =
          asString(item.modelID) ??
          asString(item.modelId) ??
          asString(cfg?.modelID) ??
          asString(item.id) ??
          asString(cfg?.id) ??
          key;
        const name = asString(item.name) ?? asString(cfg?.name) ?? key;
        const disabled =
          typeof item.disabled === 'boolean'
            ? item.disabled
            : typeof item.enabled === 'boolean'
              ? !item.enabled
              : Boolean(cfg?.disabled);
        const limitObj = isRecord(item.limit) ? item.limit : cfg?.limit;
        result.push({
          key,
          name,
          modelID,
          disabled,
          contextLimit: asNumber(limitObj?.context),
          outputLimit: asNumber(limitObj?.output),
          raw: (cfg ?? (item as OpenCodeModelConfig))
        });
      }
    }
    return result;
  }

  const recordSource = isRecord(rawModels) ? rawModels : configModels;
  if (isRecord(recordSource)) {
    for (const [key, value] of Object.entries(recordSource)) {
      const modelCfg = isRecord(value) ? (value as OpenCodeModelConfig) : {};
      result.push({
        key,
        name: asString(modelCfg.name) ?? key,
        modelID: asString(modelCfg.modelID) ?? asString(modelCfg.id) ?? key,
        disabled: Boolean(modelCfg.disabled),
        contextLimit: asNumber(modelCfg.limit?.context),
        outputLimit: asNumber(modelCfg.limit?.output),
        raw: modelCfg
      });
    }
  }

  return result;
}

export function normalizeProvider(raw: unknown): NormalizedProvider | null {
  if (!isRecord(raw)) return null;

  const id = asString(raw.id);
  if (!id) return null;

  const config = isRecord(raw.config) ? (raw.config as OpenCodeProviderConfig) : undefined;
  const rawMeta = isRecord(raw.meta) ? raw.meta : {};

  const name = asString(raw.name) ?? asString(rawMeta.name) ?? asString(config?.name) ?? id;
  const active =
    typeof raw.active === 'boolean'
      ? raw.active
      : typeof rawMeta.active === 'boolean'
        ? rawMeta.active
        : typeof raw.enabled === 'boolean'
          ? raw.enabled
          : true;

  const dashboardUrl =
    asString(raw.dashboardUrl) ?? asString(rawMeta.dashboardUrl) ?? asString(raw.dashboard);

  const optionsObj = isRecord(raw.options)
    ? raw.options
    : isRecord(config?.options)
      ? config.options
      : undefined;

  const baseURL =
    asString(raw.baseURL) ??
    asString(raw.baseUrl) ??
    asString(config?.baseURL) ??
    asString(config?.settings?.baseURL) ??
    asString(optionsObj?.baseURL);

  const envList = asStringArray(raw.env ?? config?.env);
  const envVarName =
    asString(raw.envVarName) ??
    asString(raw.envVar) ??
    asString(rawMeta.envVarName) ??
    envList[0];

  const maskedApiKey =
    asString(raw.maskedApiKey) ??
    asString(raw.apiKeyMasked) ??
    asString(raw.maskedKey);

  const hasApiKey =
    typeof raw.hasApiKey === 'boolean'
      ? raw.hasApiKey
      : Boolean(
          maskedApiKey ||
            asString(config?.apiKey) ||
            asString(config?.settings?.apiKey) ||
            asString(optionsObj?.apiKey) ||
            envVarName
        );

  const packageName =
    asString(raw.package) ??
    asString(config?.package) ??
    asString(raw.npm) ??
    asString(config?.npm);
  const npm = asString(raw.npm) ?? asString(config?.npm) ?? packageName;
  const needsV2Migration =
    typeof raw.needsV2Migration === 'boolean'
      ? raw.needsV2Migration
      : Boolean(
          !asString(config?.package) ||
            asString(config?.npm) ||
            asString(config?.package)?.startsWith('@')
        );

  const tags = Array.from(
    new Set([
      ...asStringArray(raw.tags),
      ...asStringArray(rawMeta.tags)
    ])
  );

  const models = normalizeModels(raw.models, config?.models);
  const status = normalizeStatus(raw.status, id);

  const manualCreditNote = asString(rawMeta.manualCreditNote ?? rawMeta.notes ?? raw.notes);
  const manualLimitUsed = asNumber(
    rawMeta.manualLimitUsed ?? rawMeta.creditUsed ?? rawMeta.manualCreditUsed
  );
  const manualLimitTotal = asNumber(
    rawMeta.manualLimitTotal ?? rawMeta.creditLimit ?? rawMeta.manualCreditLimit
  );
  const currency = asString(
    rawMeta.currency ?? rawMeta.creditCurrency ?? rawMeta.manualCreditCurrency
  );

  const meta: ExtendedProviderMeta = {
    ...rawMeta,
    id,
    name,
    active,
    dashboardUrl: dashboardUrl ?? '',
    tags,
    notes: manualCreditNote,
    manualCreditNote,
    creditUsed: manualLimitUsed,
    manualLimitUsed,
    creditLimit: manualLimitTotal,
    manualLimitTotal,
    creditRemaining: asNumber(rawMeta.creditRemaining ?? rawMeta.manualCreditRemaining),
    creditCurrency: currency,
    currency,
    creditResetAt: asString(rawMeta.creditResetAt ?? rawMeta.manualCreditResetAt)
  };

  return {
    id,
    name,
    active,
    dashboardUrl,
    baseURL,
    envVarName,
    maskedApiKey,
    hasApiKey,
    package: packageName,
    npm,
    needsV2Migration,
    tags,
    models,
    status,
    meta,
    config
  };
}

export async function checkAuth(): Promise<{ authenticated: boolean; user?: string }> {
  const data = await request<unknown>('/api/auth/me', { method: 'GET' });
  if (isRecord(data)) {
    if (data.authenticated === false) {
      throw new UnauthorizedError('Silakan login terlebih dahulu.');
    }
    return {
      authenticated: true,
      user: asString(data.user) ?? asString(data.username)
    };
  }
  return { authenticated: true };
}

export async function login(password: string): Promise<void> {
  await request<unknown>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password })
  });
}

export async function logout(): Promise<void> {
  try {
    await request<unknown>('/api/auth/logout', { method: 'POST' });
  } catch {
    // Ignore logout errors if server does not expose /api/auth/logout
  }
}

export async function fetchProviders(): Promise<NormalizedProvider[]> {
  const data = await request<unknown>('/api/providers', { method: 'GET' });
  let list: unknown[] = [];

  if (Array.isArray(data)) {
    list = data;
  } else if (isRecord(data)) {
    if (Array.isArray(data.providers)) list = data.providers;
    else if (Array.isArray(data.data)) list = data.data;
    else if (Array.isArray(data.items)) list = data.items;
    else if (isRecord(data.providers)) {
      list = Object.entries(data.providers).map(([id, item]) =>
        isRecord(item) ? { id, ...item } : { id }
      );
    }
  }

  return list
    .map(normalizeProvider)
    .filter((item): item is NormalizedProvider => item !== null);
}

export async function fetchStatuses(refresh = false): Promise<Record<string, NormalizedStatus>> {
  const query = refresh ? '?refresh=true' : '';
  const data = await request<unknown>(`/api/status${query}`, { method: 'GET' });
  const map: Record<string, NormalizedStatus> = {};

  const assignEntry = (fallbackId: string | undefined, item: unknown) => {
    if (!isRecord(item)) return;
    const statusPayload = isRecord(item.status) ? item.status : item;
    const id =
      asString(statusPayload.providerId) ??
      asString(item.providerId) ??
      asString(item.id) ??
      asString(item.provider) ??
      fallbackId;
    if (!id) return;
    const normalized = normalizeStatus(item, id);
    if (normalized) {
      map[id] = {
        ...normalized,
        providerId: normalized.providerId ?? id
      };
    }
  };

  const assignList = (items: unknown[]) => {
    for (const item of items) {
      assignEntry(undefined, item);
    }
  };

  const assignRecord = (record: UnknownRecord) => {
    for (const [key, value] of Object.entries(record)) {
      assignEntry(key, value);
    }
  };

  if (Array.isArray(data)) {
    assignList(data);
    return map;
  }

  if (isRecord(data)) {
    if (isRecord(data.statuses)) {
      assignRecord(data.statuses);
      return map;
    }
    if (Array.isArray(data.statuses)) {
      assignList(data.statuses);
      return map;
    }
    if (Array.isArray(data.providers)) {
      assignList(data.providers);
      return map;
    }
    if (isRecord(data.providers)) {
      assignRecord(data.providers);
      return map;
    }
    if (Array.isArray(data.data)) {
      assignList(data.data);
      return map;
    }
    if (isRecord(data.data)) {
      assignRecord(data.data);
      return map;
    }

    assignRecord(data);
  }

  return map;
}

export async function revealProviderKey(id: string): Promise<string> {
  const data = await request<unknown>(`/api/providers/${encodeURIComponent(id)}/reveal-key`, {
    method: 'GET'
  });

  if (typeof data === 'string') return data;
  if (isRecord(data)) {
    const key = asString(data.apiKey) ?? asString(data.key) ?? asString(data.value) ?? asString(data.secret);
    if (key !== undefined) return key;
  }

  return '';
}

export async function upsertProvider(payload: UpsertProviderPayload): Promise<unknown> {
  return request<unknown>('/api/providers', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function testProviderConnection(
  payload: TestConnectionPayload
): Promise<TestConnectionResult> {
  return request<TestConnectionResult>('/api/providers/test-connection', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function testProviderModelMessage(
  payload: TestModelMessagePayload
): Promise<TestModelMessageResult> {
  return request<TestModelMessageResult>('/api/providers/test-model', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function updateProviderQuickMeta(
  provider: NormalizedProvider,
  patch: QuickMetaPatch
): Promise<void> {
  const updatedMeta: ExtendedProviderMeta = {
    ...provider.meta,
    id: provider.id,
    name: provider.name,
    active: provider.active,
    dashboardUrl: provider.dashboardUrl ?? provider.meta.dashboardUrl ?? '',
    creditUsed: patch.creditUsed,
    manualLimitUsed: patch.creditUsed,
    creditLimit: patch.creditLimit,
    manualLimitTotal: patch.creditLimit,
    creditCurrency: patch.creditCurrency,
    currency: patch.creditCurrency,
    creditResetAt: patch.creditResetAt,
    notes: patch.notes,
    manualCreditNote: patch.notes
  };

  try {
    await request<unknown>(`/api/providers/${encodeURIComponent(provider.id)}/meta`, {
      method: 'PATCH',
      body: JSON.stringify(updatedMeta)
    });
    return;
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    if (!(err instanceof ApiError) || (err.status !== 404 && err.status !== 405)) {
      throw err;
    }
  }

  const modelsRecord: Record<string, OpenCodeModelConfig> = {};
  for (const model of provider.models) {
    modelsRecord[model.key] = {
      ...(model.raw ?? {}),
      name: model.name,
      id: model.modelID,
      ...(model.disabled ? { disabled: true } : { disabled: undefined })
    };
    if (!model.disabled) {
      delete modelsRecord[model.key].disabled;
    }
  }

  const config: OpenCodeProviderConfig = {
    ...(provider.config ?? {}),
    name: provider.name,
    ...(provider.npm ? { npm: provider.npm } : {}),
    ...(provider.envVarName ? { env: [provider.envVarName] } : {}),
    ...(provider.baseURL
      ? {
          baseURL: provider.baseURL,
          settings: {
            ...(provider.config?.settings ?? {}),
            baseURL: provider.baseURL
          }
        }
      : {}),
    models: modelsRecord
  };

  await upsertProvider({
    id: provider.id,
    config,
    meta: updatedMeta
  });
}

export async function deleteProvider(id: string): Promise<void> {
  await request<unknown>(`/api/providers/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  });
}

export async function migrateProviderToV2(id: string): Promise<NormalizedProvider | null> {
  const data = await request<{ provider?: unknown }>(
    `/api/providers/${encodeURIComponent(id)}/migrate-v2`,
    { method: 'POST' }
  );
  return data?.provider ? normalizeProvider(data.provider) : null;
}

export async function fetchGeminiAccounts(): Promise<GeminiAccountViewModel[]> {
  const data = await request<{ accounts?: GeminiAccountViewModel[] }>('/api/gemini/accounts', {
    method: 'GET'
  });
  return Array.isArray(data?.accounts) ? data.accounts : [];
}

export async function revealGeminiAccountToken(id: string): Promise<string> {
  const data = await request<{ accessToken?: string }>(
    `/api/gemini/accounts/${encodeURIComponent(id)}/reveal-token`,
    { method: 'GET' }
  );
  return asString(data?.accessToken) ?? '';
}

export async function upsertGeminiAccount(
  payload: UpsertGeminiAccountPayload
): Promise<GeminiAccountViewModel> {
  const data = await request<{ account: GeminiAccountViewModel }>('/api/gemini/accounts', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
  return data.account;
}

export async function deleteGeminiAccount(id: string): Promise<void> {
  await request<unknown>(`/api/gemini/accounts/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  });
}

export async function refreshGeminiAccount(
  id: string
): Promise<{ account: GeminiAccountViewModel; status: GeminiAccountStatus }> {
  return request<{ account: GeminiAccountViewModel; status: GeminiAccountStatus }>(
    `/api/gemini/accounts/${encodeURIComponent(id)}/refresh`,
    { method: 'POST' }
  );
}

export async function testGeminiAccountModel(
  payload: TestGeminiModelPayload
): Promise<TestGeminiModelResult> {
  return request<TestGeminiModelResult>('/api/gemini/test-model', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function startGeminiOAuth(
  payload: StartGeminiOAuthPayload = {}
): Promise<StartGeminiOAuthResult> {
  return request<StartGeminiOAuthResult>('/api/gemini/oauth/start', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function getGeminiOAuthStatus(state: string): Promise<GeminiOAuthStatusResult> {
  return request<GeminiOAuthStatusResult>(
    `/api/gemini/oauth/status/${encodeURIComponent(state)}`,
    { method: 'GET' }
  );
}

export async function exchangeGeminiOAuth(
  payload: ExchangeGeminiOAuthPayload
): Promise<GeminiAccountViewModel> {
  const data = await request<{ account: GeminiAccountViewModel }>('/api/gemini/oauth/exchange', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
  return data.account;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;

  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '-9999px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

/* =========================================================================
 * Analitik overview
 * ========================================================================= */

export async function fetchOverview(range: OverviewRange = '24h'): Promise<OverviewResponse> {
  return request<OverviewResponse>(`/api/overview?range=${encodeURIComponent(range)}`, {
    method: 'GET'
  });
}

/* =========================================================================
 * Riwayat health check
 * ========================================================================= */

export interface HealthLogFilter {
  status?: HealthLogStatus | 'all';
  providerId?: string;
  source?: 'opencode' | 'gemini';
  limit?: number;
}

export async function fetchHealthLogs(
  filter: HealthLogFilter = {}
): Promise<HealthLogListResponse> {
  const params = new URLSearchParams();
  if (filter.status && filter.status !== 'all') params.set('status', filter.status);
  if (filter.providerId) params.set('providerId', filter.providerId);
  if (filter.source) params.set('source', filter.source);
  if (filter.limit) params.set('limit', String(filter.limit));
  const query = params.toString();
  return request<HealthLogListResponse>(`/api/logs${query ? `?${query}` : ''}`, {
    method: 'GET'
  });
}

export async function clearHealthLogs(): Promise<void> {
  await request<unknown>('/api/logs', { method: 'DELETE' });
}

/* =========================================================================
 * Routing dan fallback
 * ========================================================================= */

export interface RoutingTargets {
  opencode: Array<RoutingNode & { source: 'opencode' }>;
  gemini: Array<RoutingNode & { source: 'gemini' }>;
}

export interface RoutingResponse {
  routing: RoutingConfig;
  targets: RoutingTargets;
}

export async function fetchRouting(): Promise<RoutingResponse> {
  return request<RoutingResponse>('/api/routing', { method: 'GET' });
}

export async function saveRouting(payload: RoutingSavePayload): Promise<RoutingConfig> {
  const data = await request<{ routing: RoutingConfig }>('/api/routing', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
  return data.routing;
}

export async function applyRoutingDefault(node: RoutingNode): Promise<RoutingConfig> {
  const data = await request<{ routing: RoutingConfig }>('/api/routing/apply-default', {
    method: 'POST',
    body: JSON.stringify({ node })
  });
  return data.routing;
}

export async function testRoutingChain(prompt?: string): Promise<RoutingTestResponse> {
  return request<RoutingTestResponse>('/api/routing/test', {
    method: 'POST',
    body: JSON.stringify(prompt ? { prompt } : {})
  });
}

/* =========================================================================
 * Konfigurasi opencode.json
 * ========================================================================= */

export async function fetchConfigView(): Promise<ConfigFileView> {
  return request<ConfigFileView>('/api/config', { method: 'GET' });
}

export async function validateConfigContent(
  content: string
): Promise<ConfigValidateResponse> {
  return request<ConfigValidateResponse>('/api/config/validate', {
    method: 'POST',
    body: JSON.stringify({ content })
  });
}

export async function saveConfigContent(content: string): Promise<ConfigFileView> {
  const data = await request<{ success: boolean; config: ConfigFileView }>('/api/config', {
    method: 'POST',
    body: JSON.stringify({ content })
  });
  return data.config;
}

export async function fetchConfigBackups(): Promise<ConfigBackupInfo[]> {
  const data = await request<{ backups: ConfigBackupInfo[] }>('/api/config/backups', {
    method: 'GET'
  });
  return Array.isArray(data?.backups) ? data.backups : [];
}

export async function createConfigBackup(): Promise<ConfigBackupInfo | null> {
  const data = await request<{ backup: ConfigBackupInfo | null }>('/api/config/backups', {
    method: 'POST'
  });
  return data?.backup ?? null;
}

export async function restoreConfigBackup(name: string): Promise<ConfigFileView> {
  const data = await request<{ success: boolean; config: ConfigFileView }>(
    `/api/config/backups/${encodeURIComponent(name)}/restore`,
    { method: 'POST' }
  );
  return data.config;
}

export async function exportConfig(): Promise<{ path: string; content: string }> {
  return request<{ path: string; content: string }>('/api/config/export', { method: 'GET' });
}

/* =========================================================================
 * Playground dan uji model
 * ========================================================================= */

export async function compareModels(
  payload: PlaygroundComparePayload
): Promise<PlaygroundCompareResponse> {
  return request<PlaygroundCompareResponse>('/api/playground/compare', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function testModelTarget(payload: {
  source?: 'opencode' | 'gemini';
  providerId?: string;
  accountId?: string;
  modelKey: string;
  prompt: string;
}): Promise<PlaygroundCompareResult> {
  return request<PlaygroundCompareResult>('/api/test-model', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}
