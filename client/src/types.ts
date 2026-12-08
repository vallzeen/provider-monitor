import type {
  OpenCodeConfigFile,
  OpenCodeModelConfig,
  OpenCodeProviderConfig,
  ProviderMeta,
  ProviderStatusInfo,
  ProviderViewModel,
  UpsertProviderPayload
} from '../../shared/types';
import { EXCLUDED_PROVIDERS } from '../../shared/types';

export type {
  OpenCodeConfigFile,
  OpenCodeModelConfig,
  OpenCodeProviderConfig,
  ProviderMeta,
  ProviderStatusInfo,
  ProviderViewModel,
  UpsertProviderPayload
};
export { EXCLUDED_PROVIDERS };

export interface ExtendedProviderMeta extends ProviderMeta {
  tags?: string[];
  notes?: string;
  creditUsed?: number;
  creditLimit?: number;
  creditRemaining?: number;
  creditCurrency?: string;
  creditResetAt?: string;
  [key: string]: unknown;
}

export interface NormalizedModel {
  key: string;
  name: string;
  modelID: string;
  disabled: boolean;
  contextLimit?: number;
  outputLimit?: number;
  raw?: OpenCodeModelConfig;
}

export interface NormalizedCreditInfo {
  source: 'auto' | 'manual';
  used?: number;
  limit?: number;
  remaining?: number;
  currency?: string;
  unit?: string;
  percentUsed?: number;
  unlimited?: boolean;
  label?: string;
  resetAt?: string;
  note?: string;
}

export interface NormalizedStatus extends ProviderStatusInfo {
  online: boolean | null;
  latencyMs?: number;
  credits?: NormalizedCreditInfo;
}

export interface NormalizedProvider {
  id: string;
  name: string;
  active: boolean;
  dashboardUrl?: string;
  baseURL?: string;
  envVarName?: string;
  maskedApiKey?: string;
  hasApiKey: boolean;
  npm?: string;
  tags: string[];
  models: NormalizedModel[];
  status: NormalizedStatus;
  meta: ExtendedProviderMeta;
  config?: OpenCodeProviderConfig;
}

export type ToastVariant = 'success' | 'error' | 'info';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}

export interface QuickMetaPatch {
  creditUsed?: number;
  creditLimit?: number;
  creditCurrency?: string;
  creditResetAt?: string;
  notes?: string;
}
