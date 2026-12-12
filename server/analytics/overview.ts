import type {
  HealthLogEntry,
  OverviewAlert,
  OverviewFastestProvider,
  OverviewMetricPoint,
  OverviewModelSlice,
  OverviewRecentCheck,
  OverviewResponse
} from '../../shared/types.js';
import { getGeminiAccounts } from '../gemini/accountStore.js';
import { getCachedGeminiStatus } from '../gemini/geminiProbe.js';
import { buildGeminiAccountViewModel } from '../gemini/routes.js';
import { readHealthLogs } from '../history/store.js';
import { sharedStatusCache } from '../pollers/statusCache.js';
import { getProvidersForDashboard } from '../sync/opencodeSync.js';

export type OverviewRange = '24h' | '7d' | '30d';

const RANGE_MS: Record<OverviewRange, number> = {
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000
};

const RANGE_LABEL: Record<OverviewRange, string> = {
  '24h': 'Hari ini · 24 Jam',
  '7d': '7 Hari Terakhir',
  '30d': '30 Hari Terakhir'
};

interface Bucket {
  start: number;
  end: number;
  label: string;
  latencySamples: number[];
  requests: number;
  onlineProviders: Set<string>;
  testedModels: Set<string>;
}

function parseTime(value?: string): number {
  if (!value) return Number.NaN;
  return Date.parse(value);
}

function formatHourLabel(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:00`;
}

function formatDayLabel(date: Date): string {
  return date.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric' });
}

function makeBuckets(range: OverviewRange, now: number): Bucket[] {
  const bucketCount = range === '24h' ? 24 : range === '7d' ? 7 : 30;
  const span = RANGE_MS[range];
  const bucketMs = span / bucketCount;
  const start = now - span;
  const buckets: Bucket[] = [];

  for (let index = 0; index < bucketCount; index += 1) {
    const bucketStart = start + index * bucketMs;
    const bucketEnd = bucketStart + bucketMs;
    const date = new Date(bucketStart);
    buckets.push({
      start: bucketStart,
      end: bucketEnd,
      label: range === '24h' ? formatHourLabel(date) : formatDayLabel(date),
      latencySamples: [],
      requests: 0,
      onlineProviders: new Set(),
      testedModels: new Set()
    });
  }

  return buckets;
}

function findBucket(buckets: Bucket[], timestamp: number): Bucket | undefined {
  return buckets.find((bucket) => timestamp >= bucket.start && timestamp < bucket.end);
}

function round(value: number): number {
  return Math.round(value);
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function trendFromBuckets(
  buckets: Bucket[],
  selector: (bucket: Bucket) => number | null
): number[] {
  const points = buckets.map((bucket) => selector(bucket));
  const last = points.slice(-12);
  const known = last.filter((value): value is number => value !== null);
  const fallback = known.length > 0 ? known[known.length - 1] : 0;
  return last.map((value) => (value === null ? fallback : round(value)));
}

function isLocalProvider(provider: { id: string; baseURL?: string }): boolean {
  const baseURL = (provider.baseURL ?? '').toLowerCase();
  if (!baseURL) return /local|ollama|lmstudio|llama/i.test(provider.id);
  return (
    /localhost|127\.0\.0\.1|0\.0\.0\.0|::1/.test(baseURL) ||
    /local|ollama|lmstudio|llama/.test(baseURL) ||
    /local|ollama|lmstudio/i.test(provider.id)
  );
}

function healthStatusLabel(entry: HealthLogEntry): OverviewRecentCheck['status'] {
  return entry.status;
}

function asOverviewRecentCheck(entry: HealthLogEntry): OverviewRecentCheck {
  return {
    id: entry.id,
    providerName: entry.providerName,
    ...(entry.modelId ? { modelId: entry.modelId } : {}),
    ...(entry.latencyMs !== undefined ? { latencyMs: entry.latencyMs } : {}),
    status: healthStatusLabel(entry),
    timestamp: entry.timestamp
  };
}

export async function buildOverview(range: OverviewRange = '24h'): Promise<OverviewResponse> {
  const now = Date.now();
  const since = now - RANGE_MS[range];
  const [opencodeProviders, geminiAccounts, allLogs] = await Promise.all([
    Promise.resolve(getProvidersForDashboard()),
    getGeminiAccounts(),
    readHealthLogs()
  ]);

  const buckets = makeBuckets(range, now);
  const rangeLogs = allLogs.filter((entry) => {
    const timestamp = parseTime(entry.timestamp);
    return Number.isFinite(timestamp) && timestamp >= since;
  });

  for (const entry of rangeLogs) {
    const bucket = findBucket(buckets, parseTime(entry.timestamp));
    if (!bucket) continue;
    bucket.requests += 1;
    if (typeof entry.latencyMs === 'number' && entry.latencyMs > 0) {
      bucket.latencySamples.push(entry.latencyMs);
    }
    if (entry.status === 'online' && entry.kind === 'health-check') {
      bucket.onlineProviders.add(entry.providerId);
    }
    if (entry.kind === 'model-test' && entry.modelId) {
      bucket.testedModels.add(`${entry.providerId}/${entry.modelId}`);
    }
  }

  // Status cache memberi titik latensi terbaru walau riwayat masih kosong.
  const latestLatencies: number[] = [];
  const providerUptime = new Map<string, { ok: number; total: number }>();

  for (const provider of opencodeProviders) {
    const status = sharedStatusCache.get(provider.id);
    if (status?.latencyMs && status.latencyMs > 0) {
      latestLatencies.push(status.latencyMs);
      const checkedAt = parseTime(status.checkedAt ?? status.lastChecked);
      if (Number.isFinite(checkedAt)) {
        const bucket = findBucket(buckets, checkedAt);
        if (bucket) bucket.latencySamples.push(status.latencyMs);
      }
    }
  }

  const geminiViews = await Promise.all(
    geminiAccounts.map(async (account) => {
      const status = getCachedGeminiStatus(account.id);
      return {
        account,
        status,
        view: buildGeminiAccountViewModel(account, status)
      };
    })
  );

  for (const { status } of geminiViews) {
    if (status?.latencyMs && status.latencyMs > 0) {
      latestLatencies.push(status.latencyMs);
      const checkedAt = parseTime(status.lastChecked);
      if (Number.isFinite(checkedAt)) {
        const bucket = findBucket(buckets, checkedAt);
        if (bucket) bucket.latencySamples.push(status.latencyMs);
      }
    }
  }

  for (const entry of rangeLogs) {
    if (entry.kind !== 'health-check') continue;
    const record = providerUptime.get(entry.providerId) ?? { ok: 0, total: 0 };
    record.total += 1;
    if (entry.status === 'online') record.ok += 1;
    providerUptime.set(entry.providerId, record);
  }

  // Saat cache status masih kosong (mis. baru restart), pakai log terbaru sebagai fallback.
  const latestStatusByProvider = new Map<
    string,
    { online: boolean; at: number; message?: string }
  >();
  for (const entry of rangeLogs) {
    if (entry.kind !== 'health-check') continue;
    const at = parseTime(entry.timestamp);
    if (!Number.isFinite(at)) continue;
    const current = latestStatusByProvider.get(entry.providerId);
    if (!current || at > current.at) {
      latestStatusByProvider.set(entry.providerId, {
        online: entry.status === 'online',
        at,
        ...(entry.message ? { message: entry.message } : {})
      });
    }
  }

  const series: OverviewMetricPoint[] = buckets.map((bucket) => ({
    label: bucket.label,
    latencyMs: average(bucket.latencySamples),
    requests: bucket.requests
  }));

  const totalOpencodeModels = opencodeProviders.reduce((sum, provider) => sum + provider.models.length, 0);
  const totalGeminiModels = geminiViews.reduce((sum, item) => sum + item.view.models.length, 0);
  const localProviders = opencodeProviders.filter((provider) => isLocalProvider(provider));
  const localModels = localProviders.reduce((sum, provider) => sum + provider.models.length, 0);
  const remoteOpencodeModels = totalOpencodeModels - localModels;
  const totalModels = totalOpencodeModels + totalGeminiModels;

  const slice = (key: OverviewModelSlice['key'], label: string, count: number): OverviewModelSlice => ({
    key,
    label,
    count,
    percent: totalModels > 0 ? Math.round((count / totalModels) * 1000) / 10 : 0
  });

  const modelDistribution: OverviewModelSlice[] = [
    slice('opencode', 'OpenCode Providers', remoteOpencodeModels),
    slice('gemini', 'Google Gemini', totalGeminiModels),
    slice('local', 'Local / Custom', localModels)
  ];

  const onlineOpencode = opencodeProviders.filter((provider) => {
    const status = sharedStatusCache.get(provider.id);
    if (status) return status.online === true;
    return latestStatusByProvider.get(provider.id)?.online === true;
  });
  const onlineGemini = geminiViews.filter((item) => {
    if (item.status) return item.status.online === true;
    return latestStatusByProvider.get(item.account.id)?.online === true;
  });
  const activeProviders = onlineOpencode.length + onlineGemini.length;
  const totalProviders = opencodeProviders.length + geminiAccounts.length;

  const avgLatency = average([
    ...rangeLogs
      .map((entry) => entry.latencyMs)
      .filter((value): value is number => typeof value === 'number' && value > 0),
    ...latestLatencies
  ]);
  const fastestLatency =
    latestLatencies.length > 0 ? Math.min(...latestLatencies) : null;

  const requestCount = rangeLogs.length;
  const successfulTests = rangeLogs.filter((entry) => entry.status === 'online').length;
  const successRate =
    requestCount > 0 ? Math.round((successfulTests / requestCount) * 1000) / 10 : 100;

  const kpis: OverviewResponse['kpis'] = {
    providers: {
      value: activeProviders,
      secondary: `dari ${totalProviders} provider`,
      trend: trendFromBuckets(buckets, (bucket) => bucket.onlineProviders.size)
    },
    models: {
      value: totalModels,
      secondary: `${totalOpencodeModels} OpenCode · ${totalGeminiModels} Gemini`,
      trend: trendFromBuckets(buckets, (bucket) => bucket.testedModels.size)
    },
    latency: {
      value: avgLatency,
      secondary: fastestLatency !== null ? `tercepat ${fastestLatency} ms` : 'belum ada data',
      trend: trendFromBuckets(buckets, (bucket) => average(bucket.latencySamples))
    },
    requests: {
      value: requestCount,
      secondary: `${successRate}% sukses`,
      trend: trendFromBuckets(buckets, (bucket) => bucket.requests)
    }
  };

  const fastestProviders: OverviewFastestProvider[] = [];
  for (const provider of opencodeProviders) {
    const status = sharedStatusCache.get(provider.id);
    const uptime = providerUptime.get(provider.id);
    const logs = rangeLogs.filter(
      (entry) => entry.providerId === provider.id && entry.kind === 'health-check'
    );
    const logLatencies = logs
      .map((entry) => entry.latencyMs)
      .filter((value): value is number => typeof value === 'number' && value > 0);
    const latency = status?.latencyMs ?? (logLatencies.length > 0 ? average(logLatencies) : null);
    fastestProviders.push({
      providerId: provider.id,
      name: provider.name,
      modelCount: provider.models.length,
      latencyMs: latency,
      uptimePercent:
        uptime && uptime.total > 0
          ? Math.round((uptime.ok / uptime.total) * 1000) / 10
          : status?.online
            ? 100
            : 0
    });
  }
  for (const item of geminiViews) {
    const uptime = providerUptime.get(item.account.id);
    const logs = rangeLogs.filter(
      (entry) => entry.providerId === item.account.id && entry.kind === 'health-check'
    );
    const logLatencies = logs
      .map((entry) => entry.latencyMs)
      .filter((value): value is number => typeof value === 'number' && value > 0);
    fastestProviders.push({
      providerId: item.account.id,
      name: item.account.label,
      modelCount: item.view.models.length,
      latencyMs:
        item.status?.latencyMs ?? (logLatencies.length > 0 ? average(logLatencies) : null),
      uptimePercent:
        uptime && uptime.total > 0
          ? Math.round((uptime.ok / uptime.total) * 1000) / 10
          : item.status?.online
            ? 100
            : 0
    });
  }

  fastestProviders.sort((a, b) => {
    if (a.latencyMs === null && b.latencyMs === null) return b.modelCount - a.modelCount;
    if (a.latencyMs === null) return 1;
    if (b.latencyMs === null) return -1;
    return a.latencyMs - b.latencyMs;
  });

  const recentChecks = allLogs
    .slice()
    .reverse()
    .slice(0, 8)
    .map(asOverviewRecentCheck);

  const alerts: OverviewAlert[] = [];
  for (const provider of opencodeProviders) {
    const cached = sharedStatusCache.get(provider.id);
    const persisted = latestStatusByProvider.get(provider.id);
    const online = cached ? cached.online : persisted?.online;
    if (online === undefined) continue;
    const message = cached?.message ?? cached?.errorMessage ?? persisted?.message;
    if (online === false) {
      alerts.push({
        id: `offline-${provider.id}`,
        level: 'critical',
        title: `${provider.name} offline`,
        description: message ?? 'Provider tidak merespons health check terakhir.'
      });
    } else if (/rate limit/i.test(message ?? '')) {
      alerts.push({
        id: `limit-${provider.id}`,
        level: 'warning',
        title: `${provider.name} kena rate limit`,
        description: message ?? 'Kuota permintaan provider sedang habis.'
      });
    }
  }
  for (const item of geminiViews) {
    const bucketsInfo = item.status?.buckets ?? [];
    const lowest = bucketsInfo.reduce<number | null>((min, bucket) => {
      if (bucket.remainingPercent === undefined) return min;
      return min === null ? bucket.remainingPercent : Math.min(min, bucket.remainingPercent);
    }, null);
    if (lowest !== null && lowest <= 20) {
      alerts.push({
        id: `quota-${item.account.id}`,
        level: lowest <= 10 ? 'critical' : 'warning',
        title: `Kuota ${item.account.label} menipis`,
        description: `Sisa kuota terendah ${Math.round(lowest)}%. Pertimbangkan fallback ke provider lain.`
      });
    }
    if (item.status && item.status.online === false) {
      alerts.push({
        id: `gemini-offline-${item.account.id}`,
        level: 'critical',
        title: `Akun Gemini ${item.account.label} offline`,
        description: item.status.errorMessage ?? 'Gagal membaca kuota Gemini.'
      });
    }
  }
  if (totalProviders === 0) {
    alerts.push({
      id: 'no-provider',
      level: 'info',
      title: 'Belum ada provider',
      description: 'Tambahkan provider OpenCode atau akun Gemini untuk mulai memantau.'
    });
  }
  if (recentChecks.length === 0) {
    alerts.push({
      id: 'no-history',
      level: 'info',
      title: 'Riwayat masih kosong',
      description: 'Jalankan Refresh Semua atau uji model agar metrik mulai tercatat.'
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    rangeLabel: RANGE_LABEL[range],
    kpis,
    series,
    modelDistribution,
    totalModels,
    fastestProviders: fastestProviders.slice(0, 5),
    recentChecks,
    alerts: alerts.slice(0, 6)
  };
}

export function parseOverviewRange(raw: unknown): OverviewRange {
  return raw === '7d' || raw === '30d' ? raw : '24h';
}
