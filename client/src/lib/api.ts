import type {
  ExtendedProviderMeta,
  NormalizedCreditInfo,
  NormalizedModel,
  NormalizedProvider,
  NormalizedStatus,
  OpenCodeModelConfig,
  OpenCodeProviderConfig,
  QuickMetaPatch,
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
    src.used ?? src.creditUsed ?? src.manualCreditUsed ?? src.spent ?? src.consumed
  );
  const limit = asNumber(
    src.limit ?? src.total ?? src.creditLimit ?? src.manualCreditLimit ?? src.max ?? src.quota
  );
  const remaining = asNumber(
    src.remaining ?? src.balance ?? src.available ?? src.creditRemaining ?? src.manualCreditRemaining
  );
  const currency = asString(
    src.currency ?? src.creditCurrency ?? src.manualCreditCurrency
  );
  const unit = asString(src.unit);
  const label = asString(src.label ?? src.plan ?? src.tier ?? src.summary);
  const resetAt = asString(
    src.resetAt ?? src.resetsAt ?? src.creditResetAt ?? src.manualCreditResetAt ?? src.expiresAt
  );
  const note = asString(src.note ?? src.notes ?? src.limitNote);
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

export function normalizeStatus(raw: unknown): NormalizedStatus {
  if (!isRecord(raw)) {
    return { status: 'unknown', online: null };
  }

  const rawStatus = asString(raw.status)?.toLowerCase();
  const onlineFlag =
    typeof raw.online === 'boolean'
      ? raw.online
      : typeof raw.ok === 'boolean'
        ? raw.ok
        : typeof raw.healthy === 'boolean'
          ? raw.healthy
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
  } else {
    online = null;
    status = 'unknown';
  }

  const latencyMs = asNumber(raw.latencyMs ?? raw.latency ?? raw.responseTimeMs ?? raw.pingMs);
  const message = asString(raw.message ?? raw.error ?? raw.reason);
  const checkedAt = asString(raw.checkedAt ?? raw.lastChecked ?? raw.updatedAt ?? raw.timestamp);
  const credits = normalizeCreditInfo(raw, 'auto');

  return {
    status,
    online,
    latencyMs,
    message,
    checkedAt,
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
          modelID: asString(cfg?.id) ?? asString(cfg?.modelID) ?? item,
          disabled: Boolean(cfg?.disabled),
          contextLimit: asNumber(cfg?.limit?.context),
          outputLimit: asNumber(cfg?.limit?.output),
          raw: cfg
        });
      } else if (isRecord(item)) {
        const key = asString(item.key) ?? asString(item.id) ?? asString(item.modelID) ?? asString(item.name);
        if (!key) continue;
        const cfg = configModels?.[key];
        const modelID =
          asString(item.modelID) ??
          asString(item.modelId) ??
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

  const npm = asString(raw.npm) ?? asString(config?.npm) ?? asString(config?.package);

  const tags = Array.from(
    new Set([
      ...asStringArray(raw.tags),
      ...asStringArray(rawMeta.tags)
    ])
  );

  const models = normalizeModels(raw.models, config?.models);
  const status = normalizeStatus(raw.status);

  const meta: ExtendedProviderMeta = {
    ...rawMeta,
    id,
    name,
    active,
    dashboardUrl: dashboardUrl ?? '',
    tags,
    notes: asString(rawMeta.notes ?? raw.notes),
    creditUsed: asNumber(rawMeta.creditUsed ?? rawMeta.manualCreditUsed),
    creditLimit: asNumber(rawMeta.creditLimit ?? rawMeta.manualCreditLimit),
    creditRemaining: asNumber(rawMeta.creditRemaining ?? rawMeta.manualCreditRemaining),
    creditCurrency: asString(rawMeta.creditCurrency ?? rawMeta.manualCreditCurrency),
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
    npm,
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

  const assignList = (items: unknown[]) => {
    for (const item of items) {
      if (!isRecord(item)) continue;
      const id = asString(item.id) ?? asString(item.providerId) ?? asString(item.provider);
      if (!id) continue;
      map[id] = normalizeStatus(item);
    }
  };

  if (Array.isArray(data)) {
    assignList(data);
    return map;
  }

  if (isRecord(data)) {
    if (Array.isArray(data.statuses)) {
      assignList(data.statuses);
      return map;
    }
    if (Array.isArray(data.providers)) {
      assignList(data.providers);
      return map;
    }
    if (Array.isArray(data.data)) {
      assignList(data.data);
      return map;
    }

    const recordSource =
      (isRecord(data.statuses) ? data.statuses : undefined) ??
      (isRecord(data.providers) ? data.providers : undefined) ??
      (isRecord(data.data) ? data.data : undefined) ??
      data;

    for (const [key, value] of Object.entries(recordSource)) {
      if (isRecord(value)) {
        map[key] = normalizeStatus(value);
      }
    }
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
    creditLimit: patch.creditLimit,
    creditCurrency: patch.creditCurrency,
    creditResetAt: patch.creditResetAt,
    notes: patch.notes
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
