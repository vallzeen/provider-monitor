import type {
  ExchangeGeminiOAuthPayload,
  FreeChineseProviderList,
  GeminiAccountConfig,
  GeminiAccountStatus,
  GeminiAccountViewModel,
  GeminiModelQuotaBucket,
  GeminiOAuthStatusResult,
  GeminiQuotaGroupSummary,
  GeminiQuotaWindowInfo,
  OpenCodeConfigFile,
  OpenCodeModelConfig,
  OpenCodeProviderConfig,
  ProviderMeta,
  ProviderQuota,
  ProviderStatusInfo,
  ProviderViewModel,
  QuotaSource,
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
} from '../../shared/types';
import { EXCLUDED_PROVIDERS } from '../../shared/types';

export type {
  ExchangeGeminiOAuthPayload,
  FreeChineseProviderList,
  GeminiAccountConfig,
  GeminiAccountStatus,
  GeminiAccountViewModel,
  GeminiModelQuotaBucket,
  GeminiOAuthStatusResult,
  GeminiQuotaGroupSummary,
  GeminiQuotaWindowInfo,
  OpenCodeConfigFile,
  OpenCodeModelConfig,
  OpenCodeProviderConfig,
  ProviderMeta,
  ProviderQuota,
  ProviderStatusInfo,
  ProviderViewModel,
  QuotaSource,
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

export interface NormalizedStatus extends Omit<ProviderStatusInfo, 'online'> {
  providerId?: string;
  online: boolean | null;
  latencyMs?: number;
  lastChecked?: string;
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
  package?: string;
  npm?: string;
  needsV2Migration?: boolean;
  tags: string[];
  models: NormalizedModel[];
  status?: NormalizedStatus;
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

/* Kontrak baru: riwayat, overview, routing, konfigurasi, playground */
export type {
  ConfigBackupInfo,
  ConfigFileView,
  ConfigSavePayload,
  ConfigValidateResponse,
  HealthLogEntry,
  HealthLogKind,
  HealthLogListResponse,
  HealthLogSource,
  HealthLogStatus,
  OverviewAlert,
  OverviewFastestProvider,
  OverviewKpi,
  OverviewMetricPoint,
  OverviewModelSlice,
  OverviewRecentCheck,
  OverviewResponse,
  PlaygroundComparePayload,
  PlaygroundCompareResponse,
  PlaygroundCompareResult,
  PlaygroundTarget,
  RoutingConfig,
  RoutingNode,
  RoutingSavePayload,
  RoutingTestNodeResult,
  RoutingTestResponse
} from '../../shared/types';

export type PageId =
  | 'overview'
  | 'providers'
  | 'free-chinese'
  | 'gemini'
  | 'playground'
  | 'routing'
  | 'logs'
  | 'config';

export type OverviewRange = '24h' | '7d' | '30d';
