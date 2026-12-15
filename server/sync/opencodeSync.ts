import { existsSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXCLUDED_PROVIDERS } from '../../shared/types.js';
import type {
  OpenCodeConfigFile,
  OpenCodeModelConfig,
  OpenCodeProviderConfig,
  ProviderMeta,
  ProviderViewModel,
  UpsertProviderPayload,
} from '../../shared/types.js';
import { deleteMeta, upsertMeta } from '../db/metaStore.js';
import { getOpenCodeConfigDir, readEnvFile, setEnvVar } from '../os/platformAdapter.js';
import {
  applyAutoConfigToModels,
  applyModelAutoConfig,
  discoverProviderModels,
  type DiscoveredModelMetadata,
} from '../services/modelAutoConfig.js';

const OPENCODE_CONFIG_FILE = 'opencode.json';
const PROVIDER_META_FILE = join('data', 'provider-meta.json');
const ENV_BRACE_REF = /^\{env:([A-Za-z_][A-Za-z0-9_]*)\}$/;
const ENV_PREFIX_REF = /^env:([A-Za-z_][A-Za-z0-9_]*)$/;

export const DEFAULT_OPENCODE_V2_PACKAGE = 'aisdk:@ai-sdk/openai-compatible';

export function normalizeOpenCodePackage(rawPackage?: string, rawNpm?: string): string {
  const candidate = (rawPackage?.trim() || rawNpm?.trim() || '').trim();
  if (!candidate) {
    return DEFAULT_OPENCODE_V2_PACKAGE;
  }
  // Pertahankan jika sudah memiliki awalan skema (mis. aisdk:, builtin:, custom:)
  if (/^[a-z][a-z0-9+.-]*:/i.test(candidate)) {
    return candidate;
  }
  // Normalkan paket npm/scoped (mis. @ai-sdk/openai-compatible) menjadi aisdk:...
  if (candidate.startsWith('@') || candidate.includes('/')) {
    return `aisdk:${candidate}`;
  }
  return candidate;
}

export function normalizeModelsToV2(
  models?: Record<string, OpenCodeModelConfig>
): Record<string, OpenCodeModelConfig> | undefined {
  if (!models || typeof models !== 'object') return undefined;

  const normalized: Record<string, OpenCodeModelConfig> = {};
  for (const [key, rawModel] of Object.entries(models)) {
    const modelObj: OpenCodeModelConfig =
      rawModel && typeof rawModel === 'object' ? { ...rawModel } : {};
    const resolvedModelID =
      (typeof modelObj.modelID === 'string' && modelObj.modelID.trim()) ||
      (typeof modelObj.id === 'string' && modelObj.id.trim()) ||
      key;
    const resolvedName =
      (typeof modelObj.name === 'string' && modelObj.name.trim()) || key;

    delete modelObj.id;
    normalized[key] = applyModelAutoConfig(key, {
      ...modelObj,
      name: resolvedName,
      modelID: resolvedModelID,
    });
  }

  return normalized;
}

export function needsProviderV2Migration(provider: OpenCodeProviderConfig): boolean {
  const pkg = typeof provider.package === 'string' ? provider.package.trim() : '';
  if (!pkg) return true;
  if (typeof provider.npm === 'string' && provider.npm.trim().length > 0) return true;
  if (pkg.startsWith('@')) return true;

  if (provider.models && typeof provider.models === 'object') {
    for (const model of Object.values(provider.models)) {
      if (!model || typeof model !== 'object') continue;
      const hasModelID = typeof model.modelID === 'string' && model.modelID.trim().length > 0;
      const hasLegacyId = typeof model.id === 'string' && model.id.trim().length > 0;
      if (!hasModelID || hasLegacyId) {
        return true;
      }
    }
  }

  return false;
}

function sanitizeProviderConfigForClient(rawProvider: OpenCodeProviderConfig): OpenCodeProviderConfig {
  const copy: OpenCodeProviderConfig = {
    ...rawProvider,
    ...(rawProvider.settings ? { settings: { ...rawProvider.settings } } : {}),
    ...(rawProvider.options ? { options: { ...rawProvider.options } } : {}),
  };

  if (copy.apiKey && !extractEnvVarRef(copy.apiKey)) {
    delete copy.apiKey;
  }
  if (copy.settings?.apiKey && !extractEnvVarRef(copy.settings.apiKey)) {
    delete copy.settings.apiKey;
  }
  if (copy.options?.apiKey && !extractEnvVarRef(copy.options.apiKey)) {
    delete copy.options.apiKey;
  }

  return copy;
}

function extractEnvVarRef(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  const match = ENV_BRACE_REF.exec(trimmed) ?? ENV_PREFIX_REF.exec(trimmed);
  return match?.[1];
}

function normalizeEnvVarName(raw: string | undefined, providerId: string): string {
  const fromRef = extractEnvVarRef(raw);
  const candidate = (fromRef ?? raw ?? '').trim();
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(candidate)) {
    return candidate;
  }
  const slug = providerId
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = slug || 'PROVIDER';
  return /^[0-9]/.test(base) ? `PROVIDER_${base}_API_KEY` : `${base}_API_KEY`;
}

function nonEmptyStrings(values: unknown[]): string[] {
  return values
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .map((value) => value.trim());
}

function getConfigPath(): string {
  return join(getOpenCodeConfigDir(), OPENCODE_CONFIG_FILE);
}

function getBackupPath(): string {
  return join(getOpenCodeConfigDir(), `${OPENCODE_CONFIG_FILE}.bak`);
}

function getProviderMetaPath(): string {
  return join(process.cwd(), PROVIDER_META_FILE);
}

export function readOpenCodeConfig(): OpenCodeConfigFile {
  const configPath = getConfigPath();
  if (!existsSync(configPath)) return {};
  const content = readFileSync(configPath, 'utf-8');
  try {
    return JSON.parse(content);
  } catch {
    return {};
  }
}

export function readProviderMeta(): Record<string, ProviderMeta> {
  const metaPath = getProviderMetaPath();
  if (!existsSync(metaPath)) return {};
  const content = readFileSync(metaPath, 'utf-8');
  try {
    return JSON.parse(content);
  } catch {
    return {};
  }
}

export function writeOpenCodeConfig(config: OpenCodeConfigFile): void {
  const configPath = getConfigPath();
  const backupPath = getBackupPath();

  if (existsSync(configPath)) {
    copyFileSync(configPath, backupPath);
  }

  writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf-8');
}

function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
  const result = { ...target };

  for (const [key, value] of Object.entries(source)) {
    if (value && typeof value === 'object' && !Array.isArray(value) && key !== 'models') {
      const targetValue = result[key];
      if (targetValue && typeof targetValue === 'object' && !Array.isArray(targetValue)) {
        result[key] = deepMerge(targetValue as Record<string, unknown>, value as Record<string, unknown>);
      } else {
        result[key] = value;
      }
    } else {
      result[key] = value;
    }
  }

  return result;
}

export async function upsertProvider(payload: UpsertProviderPayload): Promise<OpenCodeProviderConfig> {
  const config = readOpenCodeConfig();
  const providers = config.providers ?? {};

  const existingProvider = providers[payload.id];
  const mergedConfig = existingProvider
    ? (deepMerge(
        existingProvider as Record<string, unknown>,
        payload.config as Record<string, unknown>
      ) as OpenCodeProviderConfig)
    : ({
        ...payload.config,
        ...(payload.config.settings ? { settings: { ...payload.config.settings } } : {}),
        ...(payload.config.options ? { options: { ...payload.config.options } } : {})
      } as OpenCodeProviderConfig);

  const incomingKeys = nonEmptyStrings([
    payload.config.settings?.apiKey,
    payload.config.options?.apiKey,
    payload.config.apiKey
  ]);
  const mergedKeys = nonEmptyStrings([
    mergedConfig.settings?.apiKey,
    mergedConfig.options?.apiKey,
    mergedConfig.apiKey
  ]);

  const incomingRawSecret = incomingKeys.find((key) => !extractEnvVarRef(key));
  const existingRawSecret = mergedKeys.find((key) => !extractEnvVarRef(key));
  const rawSecretToStore = incomingRawSecret ?? existingRawSecret;

  const explicitEnvVar =
    nonEmptyStrings([payload.config.env?.[0]])[0] ??
    incomingKeys.map((key) => extractEnvVarRef(key)).find((name): name is string => Boolean(name)) ??
    nonEmptyStrings([mergedConfig.env?.[0]])[0] ??
    mergedKeys.map((key) => extractEnvVarRef(key)).find((name): name is string => Boolean(name));

  const hasKeyOrEnv = Boolean(rawSecretToStore || explicitEnvVar || mergedKeys.length > 0);

  // Jangan pernah menulis raw API key ke opencode.json; simpan ke .env dan tulis referensi {env:VAR_NAME}.
  delete mergedConfig.apiKey;

  if (hasKeyOrEnv) {
    const envVarName = normalizeEnvVarName(explicitEnvVar, payload.id);
    const envRef = `{env:${envVarName}}`;

    if (rawSecretToStore) {
      setEnvVar(envVarName, rawSecretToStore);
    }

    const otherEnvVars = (mergedConfig.env ?? [])
      .filter((name): name is string => typeof name === 'string' && name.trim().length > 0)
      .map((name) => name.trim());
    mergedConfig.env = Array.from(new Set([envVarName, ...otherEnvVars]));

    if (mergedConfig.options && 'apiKey' in mergedConfig.options) {
      if (existingProvider?.options?.apiKey && !existingProvider?.settings?.apiKey) {
        mergedConfig.options = { ...mergedConfig.options, apiKey: envRef };
        if (mergedConfig.settings && 'apiKey' in mergedConfig.settings) {
          mergedConfig.settings = { ...mergedConfig.settings, apiKey: envRef };
        }
      } else {
        const nextOptions = { ...mergedConfig.options };
        delete nextOptions.apiKey;
        mergedConfig.options = nextOptions;
        mergedConfig.settings = { ...(mergedConfig.settings ?? {}), apiKey: envRef };
      }
    } else {
      mergedConfig.settings = { ...(mergedConfig.settings ?? {}), apiKey: envRef };
    }
  } else {
    if (mergedConfig.settings && 'apiKey' in mergedConfig.settings) {
      const nextSettings = { ...mergedConfig.settings };
      delete nextSettings.apiKey;
      mergedConfig.settings = nextSettings;
    }
    if (mergedConfig.options && 'apiKey' in mergedConfig.options) {
      const nextOptions = { ...mergedConfig.options };
      delete nextOptions.apiKey;
      mergedConfig.options = nextOptions;
    }
  }

  // Standarisasi OpenCode V2: selalu tulis "package" (aisdk:...) dan hapus "npm" legacy
  mergedConfig.package = normalizeOpenCodePackage(
    payload.config.package ?? mergedConfig.package,
    payload.config.npm ?? mergedConfig.npm
  );
  delete mergedConfig.npm;

  // Standarisasi OpenCode V2: gunakan "modelID" (bukan "id" legacy) pada setiap model
  if (mergedConfig.models && typeof mergedConfig.models === 'object') {
    mergedConfig.models = normalizeModelsToV2(mergedConfig.models);
  }

  // Auto-konfigurasi model: ambil metadata dari endpoint provider bila
  // tersedia, lalu lengkapi field yang masih kosong dengan preset lokal.
  // Kegagalan discovery tidak menggagalkan penyimpanan (preset tetap dipakai).
  if (mergedConfig.models && typeof mergedConfig.models === 'object') {
    const discoveryBaseURL =
      mergedConfig.settings?.baseURL ??
      mergedConfig.options?.baseURL ??
      mergedConfig.baseURL ??
      '';
    const discoveryApiKey =
      rawSecretToStore ||
      (explicitEnvVar ? readEnvFile()[explicitEnvVar] ?? process.env[explicitEnvVar] : undefined) ||
      mergedKeys.map((key) => resolveApiKey(key, readEnvFile())).find(Boolean);
    const discoveryHeaders: Record<string, string> = { ...(mergedConfig.headers ?? {}) };
    if (discoveryApiKey && !discoveryHeaders.Authorization && !discoveryHeaders['x-goog-api-key']) {
      discoveryHeaders.Authorization = `Bearer ${discoveryApiKey}`;
    }
    let discoveredById: Map<string, DiscoveredModelMetadata> | undefined;
    if (discoveryBaseURL.trim()) {
      try {
        const discovered = await discoverProviderModels({
          baseURL: discoveryBaseURL,
          apiKey: discoveryApiKey,
          headers: discoveryHeaders
        });
        if (discovered.models.length > 0) {
          discoveredById = new Map(discovered.models.map((model) => [model.id, model]));
        }
      } catch {
        discoveredById = undefined;
      }
    }
    mergedConfig.models = applyAutoConfigToModels(mergedConfig.models, discoveredById);
  }

  providers[payload.id] = mergedConfig;
  config.providers = providers;

  writeOpenCodeConfig(config);

  const previousMeta = readProviderMeta()[payload.id];
  const inputMeta = payload.meta ?? {};
  const dashboardUrl = payload.dashboardUrl?.trim() || inputMeta.dashboardUrl?.trim() || '';
  const manualCreditNote = inputMeta.manualCreditNote ?? inputMeta.notes ?? previousMeta?.manualCreditNote ?? previousMeta?.notes;
  const manualLimitTotal = inputMeta.manualLimitTotal ?? inputMeta.creditLimit ?? previousMeta?.manualLimitTotal ?? previousMeta?.creditLimit;
  const manualLimitUsed = inputMeta.manualLimitUsed ?? inputMeta.creditUsed ?? previousMeta?.manualLimitUsed ?? previousMeta?.creditUsed;
  const currency = inputMeta.currency ?? inputMeta.creditCurrency ?? previousMeta?.currency ?? previousMeta?.creditCurrency;

  await upsertMeta({
    id: payload.id,
    name: inputMeta.name ?? mergedConfig.name ?? previousMeta?.name ?? payload.id,
    active: inputMeta.active ?? previousMeta?.active ?? true,
    dashboardUrl,
    tags: inputMeta.tags ?? previousMeta?.tags,
    manualCreditNote,
    manualLimitTotal,
    manualLimitUsed,
    currency,
    notes: inputMeta.notes ?? manualCreditNote,
    creditLimit: inputMeta.creditLimit ?? manualLimitTotal,
    creditUsed: inputMeta.creditUsed ?? manualLimitUsed,
    creditCurrency: inputMeta.creditCurrency ?? currency,
    creditRemaining: inputMeta.creditRemaining ?? previousMeta?.creditRemaining,
    creditResetAt: inputMeta.creditResetAt ?? previousMeta?.creditResetAt
  });

  return mergedConfig;
}

export async function deleteProvider(id: string): Promise<boolean> {
  if (EXCLUDED_PROVIDERS.includes(id as typeof EXCLUDED_PROVIDERS[number])) {
    return false;
  }

  const config = readOpenCodeConfig();
  const providers = config.providers ?? {};

  if (!providers[id]) return false;

  delete providers[id];
  config.providers = providers;

  writeOpenCodeConfig(config);
  await deleteMeta(id);
  return true;
}

export function getProvidersForDashboard(): ProviderViewModel[] {
  const config = readOpenCodeConfig();
  const meta = readProviderMeta();
  const providers = config.providers ?? {};
  const envFileMap = readEnvFile();

  const result: ProviderViewModel[] = [];

  for (const [id, providerConfig] of Object.entries(providers)) {
    if (EXCLUDED_PROVIDERS.includes(id as typeof EXCLUDED_PROVIDERS[number])) continue;

    const rawProvider = providerConfig;
    const providerMeta = meta[id];
    const models = rawProvider.models ? Object.keys(rawProvider.models) : [];
    const baseURL =
      rawProvider.settings?.baseURL ??
      rawProvider.options?.baseURL ??
      (rawProvider.baseURL as string) ??
      '';
    const rawApiKey =
      rawProvider.settings?.apiKey ??
      rawProvider.options?.apiKey ??
      (rawProvider.apiKey as string) ??
      '';
    const envVarName =
      extractEnvVarRef(rawApiKey) ??
      (Array.isArray(rawProvider.env)
        ? rawProvider.env.find((item): item is string => typeof item === 'string' && item.trim().length > 0)
        : undefined);
    const apiKey =
      resolveApiKey(rawApiKey, envFileMap) ||
      (envVarName ? envFileMap[envVarName] ?? process.env[envVarName] ?? '' : '');

    const packageName =
      (typeof rawProvider.package === 'string' && rawProvider.package.trim()) ||
      (typeof rawProvider.npm === 'string' && rawProvider.npm.trim()) ||
      undefined;
    const legacyNpm =
      typeof rawProvider.npm === 'string' && rawProvider.npm.trim()
        ? rawProvider.npm.trim()
        : undefined;

    result.push({
      id,
      name: providerMeta?.name ?? rawProvider.name ?? id,
      dashboardUrl: providerMeta?.dashboardUrl,
      tags: providerMeta?.tags,
      meta: providerMeta,
      baseURL,
      envVarName,
      package: packageName,
      npm: legacyNpm,
      needsV2Migration: needsProviderV2Migration(rawProvider),
      config: sanitizeProviderConfigForClient(rawProvider),
      hasApiKey: Boolean(apiKey),
      maskedApiKey: apiKey ? maskApiKey(apiKey) : undefined,
      active: providerMeta?.active ?? true,
      status: { status: 'unknown' },
      models,
    });
  }

  return result;
}

export async function migrateProviderToV2(id: string): Promise<ProviderViewModel | null> {
  if (EXCLUDED_PROVIDERS.includes(id as typeof EXCLUDED_PROVIDERS[number])) {
    return null;
  }

  const config = readOpenCodeConfig();
  const existing = config.providers?.[id];
  if (!existing) return null;

  const meta = readProviderMeta()[id];
  await upsertProvider({
    id,
    config: existing,
    dashboardUrl: meta?.dashboardUrl ?? '',
    meta,
  });

  return getProviderById(id);
}

export function getProviderById(id: string): ProviderViewModel | null {
  const providers = getProvidersForDashboard();
  return providers.find((p) => p.id === id) ?? null;
}

export function maskApiKey(rawKey: string): string {
  if (!rawKey || rawKey.length <= 8) return '********';
  const prefix = rawKey.slice(0, 4);
  const suffix = rawKey.slice(-4);
  return `${prefix}********${suffix}`;
}

export function resolveApiKey(rawApiKey: string, envFileMap: Record<string, string>): string {
  const envVarName = extractEnvVarRef(rawApiKey);
  if (!envVarName) return rawApiKey;

  return envFileMap[envVarName] ?? process.env[envVarName] ?? '';
}

export function revealApiKey(providerId: string): string | null {
  const config = readOpenCodeConfig();
  const provider = config.providers?.[providerId];
  if (!provider) return null;

  const envFileMap = readEnvFile();
  const rawApiKey =
    provider.settings?.apiKey ??
    provider.options?.apiKey ??
    provider.apiKey;
  if (typeof rawApiKey === 'string' && rawApiKey) {
    const apiKey = resolveApiKey(rawApiKey, envFileMap);
    if (apiKey) return apiKey;
  }

  for (const envName of provider.env ?? []) {
    const value = envFileMap[envName] ?? process.env[envName];
    if (value) return value;
  }

  return null;
}

export function storeApiKeyInEnv(providerId: string, envVarName: string, apiKeyValue: string): void {
  setEnvVar(envVarName, apiKeyValue);

  const config = readOpenCodeConfig();
  const provider = config.providers?.[providerId];
  if (!provider) return;

  if (!provider.settings) provider.settings = {};
  provider.settings.apiKey = `{env:${envVarName}}`;
  delete provider.apiKey;

  if (!provider.env) provider.env = [];
  if (!provider.env.includes(envVarName)) {
    provider.env.push(envVarName);
  }

  config.providers![providerId] = provider;
  writeOpenCodeConfig(config);
}