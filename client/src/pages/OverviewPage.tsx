import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Boxes,
  Gauge,
  RefreshCw,
  Server,
  Timer
} from 'lucide-react';
import type { OverviewResponse } from '../types';
import { Sparkline } from '../components/charts/Sparkline';
import { AreaChart } from '../components/charts/AreaChart';
import { DonutChart } from '../components/charts/DonutChart';
import { StatusBadge } from '../components/StatusBadge';
import { formatLatency, formatNumber, formatRelative, formatTime, statusLabel, statusTone } from '../lib/format';

interface OverviewPageProps {
  data: OverviewResponse | null;
  loading: boolean;
  refreshing: boolean;
  onRefreshAll: () => void;
  onAddProvider: () => void;
  onOpenLogs: () => void;
  onOpenConfig: () => void;
}

type ChartMode = 'latency' | 'requests';

const KPI_META = [
  {
    key: 'providers' as const,
    label: 'Provider Aktif',
    icon: Server,
    suffix: 'provider'
  },
  {
    key: 'models' as const,
    label: 'Total Model',
    icon: Boxes,
    suffix: 'model'
  },
  {
    key: 'latency' as const,
    label: 'Latensi Rata-rata',
    icon: Timer,
    suffix: 'ms'
  },
  {
    key: 'requests' as const,
    label: 'Request Tercatat',
    icon: Activity,
    suffix: 'request'
  }
];

function KpiValue({ value, suffix }: { value: number | null; suffix: string }) {
  if (value === null) return <span className="font-mono text-2xl font-semibold tracking-tight">-</span>;
  if (suffix === 'ms') {
    return <span className="font-mono text-2xl font-semibold tracking-tight">{formatLatency(value)}</span>;
  }
  return (
    <span className="font-mono text-2xl font-semibold tracking-tight">
      {formatNumber(value)}
      <span className="ml-1.5 text-[11px] font-semibold tracking-normal text-ink-secondary">{suffix}</span>
    </span>
  );
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  data,
  loading,
  refreshing,
  onRefreshAll,
  onAddProvider,
  onOpenLogs,
  onOpenConfig
}) => {
  const [chartMode, setChartMode] = useState<ChartMode>('latency');
  const activeProviders = data?.kpis.providers.value;

  return (
    <div className="space-y-5">
      <div className="overview-banner flex min-h-[154px] flex-wrap items-center justify-between gap-5 rounded-xl p-5 sm:px-7">
        <div>
          <p className="font-mono text-xs font-semibold uppercase tracking-wider text-indigo-100">Telemetri Sistem</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Kesehatan provider dan model
          </h1>
          <p className="mt-1 text-sm leading-relaxed text-white/90">
            {data ? `Diperbarui ${formatRelative(data.generatedAt)} · ${data.rangeLabel}` : 'Memuat ringkasan...'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-lg border border-white/25 bg-white/10 px-4 py-2 text-white">
            <p className="font-mono text-[10px] uppercase tracking-wider">{data?.rangeLabel ?? 'Periode pantauan'}</p>
            <p className="mt-0.5 font-mono text-xl font-semibold">{activeProviders == null ? '—' : formatNumber(activeProviders)}</p>
            <p className="text-xs text-white/90">Provider aktif</p>
          </div>
          <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onRefreshAll}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-lg border border-white/60 px-3 py-2 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            {refreshing ? 'Memeriksa...' : 'Refresh Semua'}
          </button>
          <button
            type="button"
            onClick={onAddProvider}
            className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-[#211f52] hover:bg-[#eeecff]"
          >
            <Server className="h-3.5 w-3.5" aria-hidden="true" />
            Tambah Provider
          </button>
          </div>
        </div>
      </div>

      <section aria-label="KPI utama" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {KPI_META.map((meta) => {
          const kpi = data?.kpis[meta.key];
          const Icon = meta.icon;
          return (
            <div
              key={meta.key}
              className="card relative min-h-[114px] overflow-hidden p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                  {meta.label}
                </p>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-soft text-brand">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              <div className="mt-2 text-ink">
                {loading && !data ? (
                  <span className="inline-block h-7 w-20 animate-pulse rounded bg-line" />
                ) : (
                  <KpiValue value={kpi?.value ?? null} suffix={meta.suffix} />
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-ink-secondary">
                {kpi?.secondary ?? 'Belum ada data'}
              </p>
              <div className="mt-2 max-w-36">
                <Sparkline
                  data={kpi?.trend ?? [0, 0]}
                  stroke="var(--brand)"
                  className="h-4 w-full"
                />
              </div>
            </div>
          );
        })}
      </section>

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]">
        <div className="card p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-ink">Latensi dan Uptime</h2>
              <p className="mt-0.5 text-[11px] text-ink-secondary">
                Tren performa provider pada rentang waktu terpilih
              </p>
            </div>
            <div
              role="group"
              aria-label="Metrik grafik"
              className="inline-flex rounded-lg border border-line bg-canvas p-0.5"
            >
              {(['latency', 'requests'] as ChartMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setChartMode(mode)}
                  aria-pressed={chartMode === mode}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                    chartMode === mode
                      ? 'bg-surface text-ink shadow-card'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {mode === 'latency' ? 'Latency' : 'Requests'}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-3">
            {data && data.series.length > 0 ? (
              <AreaChart data={data.series} mode={chartMode} height={248} />
            ) : (
              <div className="flex h-[248px] items-center justify-center rounded-lg border border-dashed border-line text-xs text-ink-secondary">
                {loading ? 'Memuat grafik...' : 'Belum ada riwayat health check pada rentang ini.'}
              </div>
            )}
          </div>
        </div>

        <div className="card p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-ink">Distribusi Model</h2>
              <p className="mt-0.5 text-[11px] text-ink-secondary">Model per sumber provider</p>
            </div>
            <Gauge className="h-4 w-4 text-ink-muted" aria-hidden="true" />
          </div>
          <div className="mt-4">
            {data ? (
              <DonutChart slices={data.modelDistribution} total={data.totalModels} />
            ) : (
              <div className="flex h-44 items-center justify-center text-xs text-ink-secondary">
                Memuat distribusi...
              </div>
            )}
          </div>
        </div>
      </section>

      <section aria-label="Operasional" className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="card p-4">
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-brand" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">Provider Tercepat</h2>
          </div>
          <ul className="mt-3 space-y-2">
            {(data?.fastestProviders ?? []).length === 0 && (
              <li className="text-[11px] text-ink-secondary">Belum ada data latensi.</li>
            )}
            {(data?.fastestProviders ?? []).map((provider, index) => (
              <li
                key={provider.providerId}
                className="flex items-center gap-3 rounded-lg border border-line px-2.5 py-2"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-amber-soft font-mono text-[11px] font-semibold text-amber-600">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-ink">{provider.name}</p>
                  <p className="text-[11px] text-ink-secondary">
                    {provider.modelCount} model · uptime {Math.round(provider.uptimePercent)}%
                  </p>
                </div>
                <span className="shrink-0 font-mono text-[11px] font-semibold text-ink">
                  {formatLatency(provider.latencyMs)}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="card p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-brand" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-ink">Pemeriksaan Terakhir</h2>
            </div>
            <button
              type="button"
              onClick={onOpenLogs}
              className="text-[11px] font-semibold text-ink-secondary transition hover:text-brand"
            >
              Lihat semua
            </button>
          </div>
          <ul className="mt-3 space-y-2">
            {(data?.recentChecks ?? []).length === 0 && (
              <li className="text-[11px] text-ink-secondary">Belum ada pemeriksaan tercatat.</li>
            )}
            {(data?.recentChecks ?? []).map((check) => (
              <li
                key={check.id}
                className="flex items-center gap-2 rounded-lg border border-line px-2.5 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-ink">{check.providerName}</p>
                  <p className="truncate font-mono text-xs text-ink-secondary">
                    {check.modelId ?? check.timestamp}
                  </p>
                </div>
                <StatusBadge label={statusLabel(check.status)} tone={statusTone(check.status)} dot={false} />
                <span className="shrink-0 font-mono text-[11px] text-meta">
                  {formatTime(check.timestamp)}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="card p-4">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-brand" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">Peringatan</h2>
          </div>
          <ul className="mt-3 space-y-2">
            {(data?.alerts ?? []).length === 0 && (
              <li className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-[11px] text-ink-secondary">
                Tidak ada peringatan. Semua provider dalam kondisi baik.
              </li>
            )}
            {(data?.alerts ?? []).map((alert) => (
              <li
                key={alert.id}
                className={`rounded-lg border px-2.5 py-2 ${
                  alert.level === 'critical'
                    ? 'badge-offline'
                    : alert.level === 'warning'
                      ? 'badge-warn'
                      : 'badge-unknown'
                }`}
              >
                <p className="text-[11px] font-semibold">{alert.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed opacity-90">{alert.description}</p>
              </li>
            ))}
          </ul>
          {data && data.alerts.length > 0 && (
            <button
              type="button"
              onClick={onOpenLogs}
              className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-ink-secondary transition hover:text-brand"
            >
              Buka Health Logs
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </section>
      <div className="card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-brand-soft text-brand" aria-hidden="true">{'{ }'}</span>
          <div>
            <p className="text-sm font-semibold text-ink">Konfigurasi OpenCode</p>
            <p className="font-mono text-xs text-ink-muted">opencode.json</p>
          </div>
        </div>
        <button type="button" onClick={onOpenConfig} className="btn-secondary rounded-lg px-3 py-2 text-xs font-semibold">Sync / Export JSON</button>
      </div>
    </div>
  );
};
