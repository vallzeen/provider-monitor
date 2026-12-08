import { existsSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXCLUDED_PROVIDERS } from '../../shared/types.js';
import type {
  OpenCodeConfigFile,
  OpenCodeProviderConfig,
  ProviderMeta,
  ProviderViewModel,
  UpsertProviderPayload,
} from '../../shared/types.js';
import { getOpenCodeConfigDir, readEnvFile, setEnvVar } from '../os/platformAdapter.js';

const OPENCODE_CONFIG_FILE = 'opencode.json';
const PROVIDER_META_FILE = join('data', 'provider-meta.json');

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

export function upsertProvider(payload: UpsertProviderPayload): OpenCodeProviderConfig {
  const config = readOpenCodeConfig();
  const providers = config.providers ?? {};

  const existingProvider = providers[payload.id];
  const mergedConfig = existingProvider
    ? deepMerge(existingProvider as Record<string, unknown>, payload.config as Record<string, unknown>) as OpenCodeProviderConfig
    : payload.config;

  if (mergedConfig.settings?.apiKey && typeof mergedConfig.settings.apiKey === 'string') {
    const apiKey = mergedConfig.settings.apiKey;
    if (apiKey.startsWith('env:')) {
      const envVarName = apiKey.slice(4);
      const envVars = readEnvFile();
      if (envVars[envVarName]) {
        mergedConfig.settings.apiKey = envVars[envVarName];
      }
    }
  }

  if (mergedConfig.env && Array.isArray(mergedConfig.env)) {
    for (const envVar of mergedConfig.env) {
      const envVars = readEnvFile();
      if (envVars[envVar] && mergedConfig.settings?.apiKey === `env:${envVar}`) {
        mergedConfig.settings.apiKey = envVars[envVar];
      }
    }
  }

  providers[payload.id] = mergedConfig;
  config.providers = providers;

  writeOpenCodeConfig(config);

  return mergedConfig;
}

export function deleteProvider(id: string): boolean {
  if (EXCLUDED_PROVIDERS.includes(id as typeof EXCLUDED_PROVIDERS[number])) {
    return false;
  }

  const config = readOpenCodeConfig();
  const providers = config.providers ?? {};

  if (!providers[id]) return false;

  delete providers[id];
  config.providers = providers;

  writeOpenCodeConfig(config);
  return true;
}

export function getProvidersForDashboard(): ProviderViewModel[] {
  const config = readOpenCodeConfig();
  const meta = readProviderMeta();
  const providers = config.providers ?? {};

  const result: ProviderViewModel[] = [];

  for (const [id, providerConfig] of Object.entries(providers)) {
    if (EXCLUDED_PROVIDERS.includes(id as typeof EXCLUDED_PROVIDERS[number])) continue;

    const providerMeta = meta[id];
    const models = providerConfig.models ? Object.keys(providerConfig.models) : [];

    result.push({
      id,
      name: providerMeta?.name ?? providerConfig.name ?? id,
      dashboardUrl: providerMeta?.dashboardUrl,
      active: providerMeta?.active ?? true,
      status: { status: 'unknown' },
      models,
    });
  }

  return result;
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

export function revealApiKey(providerId: string): string | null {
  const config = readOpenCodeConfig();
  const provider = config.providers?.[providerId];
  if (!provider) return null;

  let apiKey = provider.settings?.apiKey ?? provider.apiKey;
  if (!apiKey) return null;

  if (typeof apiKey === 'string' && apiKey.startsWith('env:')) {
    const envVarName = apiKey.slice(4);
    const envVars = readEnvFile();
    return envVars[envVarName] ?? null;
  }

  return typeof apiKey === 'string' ? apiKey : null;
}

export function storeApiKeyInEnv(providerId: string, envVarName: string, apiKeyValue: string): void {
  setEnvVar(envVarName, apiKeyValue);

  const config = readOpenCodeConfig();
  const provider = config.providers?.[providerId];
  if (!provider) return;

  if (!provider.settings) provider.settings = {};
  provider.settings.apiKey = `env:${envVarName}`;

  if (!provider.env) provider.env = [];
  if (!provider.env.includes(envVarName)) {
    provider.env.push(envVarName);
  }

  config.providers![providerId] = provider;
  writeOpenCodeConfig(config);
}