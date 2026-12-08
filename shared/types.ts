export const EXCLUDED_PROVIDERS = ['omniroute'] as const;

export interface OpenCodeModelConfig {
  id?: string;
  name?: string;
  family?: string;
  tool_call?: boolean;
  attachment?: boolean;
  reasoning?: boolean;
  temperature?: boolean;
  modalities?: {
    input?: string[];
    output?: string[];
  };
  limit?: {
    context?: number;
    output?: number;
  };
  cost?: {
    input?: number;
    output?: number;
    cache_read?: number;
    cache_write?: number;
  };
  options?: Record<string, unknown>;
  headers?: Record<string, string>;
  [key: string]: unknown;
}

export interface OpenCodeProviderConfig {
  name?: string;
  npm?: string;
  package?: string;
  env?: string[];
  settings?: {
    baseURL?: string;
    apiKey?: string;
    [key: string]: unknown;
  };
  baseURL?: string;
  apiKey?: string;
  headers?: Record<string, string>;
  body?: Record<string, unknown>;
  models?: Record<string, OpenCodeModelConfig>;
  [key: string]: unknown;
}

export interface OpenCodeConfigFile {
  $schema?: string;
  providers?: Record<string, OpenCodeProviderConfig>;
  provider?: Record<string, OpenCodeProviderConfig>;
  agents?: Record<string, Record<string, unknown>>;
  [key: string]: unknown;
}

export interface ProviderMeta {
  id: string;
  name: string;
  active: boolean;
  dashboardUrl: string;
}

export interface ProviderStatusInfo {
  status: 'active' | 'inactive' | 'unknown' | 'error';
  message?: string;
  checkedAt?: string;
}

export interface ProviderViewModel {
  id: string;
  name: string;
  dashboardUrl?: string;
  active: boolean;
  status: ProviderStatusInfo;
  models: string[];
}

export interface UpsertProviderPayload {
  id: string;
  config: OpenCodeProviderConfig;
  meta?: Partial<ProviderMeta>;
}
