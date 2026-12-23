export const EXCLUDED_PROVIDERS = ['omniroute'] as const;

export interface OpenCodeModelConfig {
  modelID?: string;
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
  options?: {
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
  tags?: string[];
  manualCreditNote?: string;
  manualLimitTotal?: number;
  manualLimitUsed?: number;
  currency?: string;
  notes?: string;
  creditUsed?: number;
  creditLimit?: number;
  creditRemaining?: number;
  creditCurrency?: string;
  creditResetAt?: string;
}

export type QuotaSource = 'billing-api' | 'rate-limit-header' | 'manual';

export interface ProviderQuota {
  remainingRequests?: number;
  limitRequests?: number;
  remainingTokens?: number;
  limitTokens?: number;
  hardLimitUsd?: number;
  usedUsd?: number;
  remainingUsd?: number;
}

export interface ProviderStatusInfo {
  providerId?: string;
  status: 'active' | 'inactive' | 'unknown' | 'error';
  message?: string;
  checkedAt?: string;
  lastChecked?: string;
  online?: boolean;
  latencyMs?: number;
  errorMessage?: string;
  quotaSource?: QuotaSource;
  remainingCredits?: number;
  totalCredits?: number;
  usedCredits?: number;
  creditUnit?: string;
  rateLimitRemaining?: string;
  quota?: ProviderQuota;
  /**
   * `false` berarti tidak ada data saldo/kuota dari metode apa pun sehingga
   * baris kuota harus disembunyikan sepenuhnya di UI.
   */
  hasQuota?: boolean;
}

export interface StatusApiResponse {
  statuses: Record<string, ProviderStatusInfo>;
}

export interface ProviderViewModel {
  id: string;
  name: string;
  dashboardUrl?: string;
  tags?: string[];
  meta?: ProviderMeta;
  baseURL?: string;
  envVarName?: string;
  package?: string;
  npm?: string;
  needsV2Migration?: boolean;
  config?: OpenCodeProviderConfig;
  hasApiKey: boolean;
  maskedApiKey?: string;
  active: boolean;
  status: ProviderStatusInfo;
  models: string[];
}

export interface UpsertProviderPayload {
  id: string;
  config: OpenCodeProviderConfig;
  dashboardUrl?: string;
  meta?: Partial<ProviderMeta>;
}

export interface TestConnectionPayload {
  baseURL?: string;
  apiKey?: string;
  providerId?: string;
  envVarName?: string;
  headers?: Record<string, string>;
  testModel?: string;
  packageName?: string;
}

export interface TestConnectionResult {
  success: boolean;
  latencyMs: number;
  statusCode?: number;
  message: string;
  detectedModels?: string[];
  updatedStatus?: ProviderStatusInfo;
  quotaSource?: QuotaSource;
  remainingCredits?: number;
  totalCredits?: number;
  usedCredits?: number;
  creditUnit?: string;
  rateLimitRemaining?: string;
  quota?: ProviderQuota;
  /** `false` berarti tidak ada data saldo/kuota dari metode apa pun. */
  hasQuota?: boolean;
}

export interface FreeChineseProviderList {
  providerIds: string[];
  updatedAt?: string;
}

export interface TestModelMessagePayload {
  providerId: string;
  modelKey: string;
  prompt: string;
}

export interface TestModelMessageResult {
  success: boolean;
  latencyMs: number;
  replyText?: string;
  statusCode?: number;
  errorMessage?: string;
}

export interface GeminiAccountConfig {
  id: string;
  label: string;
  email?: string;
  source: 'google-oauth' | 'manual';
  accessToken: string;
  refreshToken: string;
  clientId?: string;
  clientSecret?: string;
  expiryDate?: number;
  projectId?: string;
}

export interface GeminiModelQuotaBucket {
  modelId: string;
  displayName: string;
  windowType?: '5h' | 'weekly';
  remainingFraction: number; // 0.0 - 1.0
  remainingPercent: number;  // 0 - 100
  resetTime?: string;
}

export interface GeminiQuotaWindowInfo {
  remainingFraction: number; // 0.0 - 1.0
  remainingPercent: number;  // 0 - 100
  resetTime?: string;
  description?: string;
}

export interface AntigravityCliUsage {
  groups: Array<{ label: string; weekly?: GeminiQuotaWindowInfo; fiveHour?: GeminiQuotaWindowInfo }>;
  checkedAt: string;
  status: 'ok' | 'unavailable' | 'not-installed';
}

export interface GeminiQuotaGroupSummary {
  id: 'gemini' | 'claude-gpt';
  displayName: string;
  description?: string;
  fiveHour?: GeminiQuotaWindowInfo;
  weekly?: GeminiQuotaWindowInfo;
}

export interface GeminiAccountStatus {
  accountId: string;
  online: boolean;
  latencyMs: number | null;
  tierLabel?: string; // misal: "Google One AI Pro"
  buckets: GeminiModelQuotaBucket[];
  availableModels?: Array<{
    key: string;
    name: string;
  }>;
  quotaSummary?: {
    gemini?: GeminiQuotaGroupSummary;
    claudeGpt?: GeminiQuotaGroupSummary;
  };
  lastChecked: string;
  errorMessage?: string;
}

export interface GeminiAccountViewModel {
  id: string;
  label: string;
  email?: string;
  projectId?: string;
  source: 'google-oauth' | 'manual';
  maskedToken: string;
  hasRefreshToken: boolean;
  models: Array<{
    key: string;
    name: string;
  }>;
  status?: GeminiAccountStatus;
}

export interface UpsertGeminiAccountPayload {
  id?: string;
  label: string;
  email?: string;
  accessToken?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  expiryDate?: number;
  projectId?: string;
}

export interface StartGeminiOAuthPayload {
  label?: string;
}

export interface StartGeminiOAuthResult {
  authUrl: string;
  state: string;
  redirectUri: string;
}

export interface GeminiOAuthStatusResult {
  status: 'pending' | 'success' | 'error';
  account?: GeminiAccountViewModel;
  errorMessage?: string;
}

export interface ExchangeGeminiOAuthPayload {
  label?: string;
  callbackUrlOrCode: string;
  state?: string;
}

export interface TestGeminiModelPayload {
  accountId: string;
  modelKey: string;
  prompt: string;
}

export interface TestGeminiModelResult {
  success: boolean;
  latencyMs: number;
  replyText?: string;
  statusCode?: number;
  errorMessage?: string;
}

/* =========================================================================
 * Riwayat health check, analitik overview, routing, dan konfigurasi
 * ========================================================================= */

export type HealthLogStatus = 'online' | 'rate_limit' | 'unavailable' | 'timeout' | 'error' | 'unknown';
export type HealthLogKind = 'health-check' | 'model-test';
export type HealthLogSource = 'opencode' | 'gemini';

export interface HealthLogEntry {
  id: string;
  timestamp: string;
  providerId: string;
  providerName: string;
  source: HealthLogSource;
  kind: HealthLogKind;
  modelId?: string;
  latencyMs?: number;
  status: HealthLogStatus;
  httpStatus?: number;
  message?: string;
}

export interface HealthLogListResponse {
  logs: HealthLogEntry[];
  total: number;
  availableProviders: Array<{ id: string; name: string; source: HealthLogSource }>;
}

export interface RoutingNode {
  providerId: string;
  providerName: string;
  modelKey: string;
}

export interface RoutingConfig {
  chain: RoutingNode[];
  triggerStatuses: number[];
  updatedAt?: string;
  appliedDefault?: string;
}

export interface RoutingSavePayload {
  chain: RoutingNode[];
  triggerStatuses?: number[];
}

export interface RoutingTestNodeResult {
  providerId: string;
  providerName: string;
  modelKey: string;
  success: boolean;
  latencyMs: number;
  statusCode?: number;
  message: string;
}

export interface OverviewKpi {
  value: number | null;
  secondary?: string;
  trend: number[];
}

export interface OverviewMetricPoint {
  label: string;
  latencyMs: number | null;
  requests: number;
}

export interface OverviewModelSlice {
  key: 'opencode' | 'gemini' | 'local';
  label: string;
  count: number;
  percent: number;
}

export interface OverviewFastestProvider {
  providerId: string;
  name: string;
  modelCount: number;
  latencyMs: number | null;
  uptimePercent: number;
}

export interface OverviewRecentCheck {
  id: string;
  providerName: string;
  modelId?: string;
  latencyMs?: number;
  status: HealthLogStatus;
  timestamp: string;
}

export interface OverviewAlert {
  id: string;
  level: 'info' | 'warning' | 'critical';
  title: string;
  description: string;
}

export interface OverviewResponse {
  generatedAt: string;
  rangeLabel: string;
  kpis: {
    providers: OverviewKpi;
    models: OverviewKpi;
    latency: OverviewKpi;
    requests: OverviewKpi;
  };
  series: OverviewMetricPoint[];
  modelDistribution: OverviewModelSlice[];
  totalModels: number;
  fastestProviders: OverviewFastestProvider[];
  recentChecks: OverviewRecentCheck[];
  alerts: OverviewAlert[];
}

export interface ConfigFileView {
  path: string;
  exists: boolean;
  content: string;
  updatedAt?: string;
  size: number;
  backupCount: number;
  lastBackupAt?: string;
}

export interface ConfigBackupInfo {
  name: string;
  size: number;
  createdAt: string;
}

export interface ConfigSavePayload {
  content: string;
}

export interface ConfigValidateResponse {
  valid: boolean;
  error?: string;
}

export interface PlaygroundTarget {
  source: HealthLogSource;
  providerId: string;
  modelKey: string;
}

export interface PlaygroundComparePayload {
  prompt: string;
  targets: PlaygroundTarget[];
}

export interface PlaygroundCompareResult {
  source: HealthLogSource;
  providerId: string;
  providerName: string;
  modelKey: string;
  success: boolean;
  latencyMs: number;
  statusCode?: number;
  text?: string;
  errorMessage?: string;
}

export interface PlaygroundCompareResponse {
  results: PlaygroundCompareResult[];
  startedAt: string;
  totalMs: number;
}

export interface RoutingTestResponse {
  results: RoutingTestNodeResult[];
  winner?: RoutingNode;
}
