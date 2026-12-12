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
      <span className="ml-1.5 text-[11px] font-medium tracking-normal opacity-60">{suffix}</span>
    </span>
  );
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  data,
  loading,
  refreshing,
  onRefreshAll,
  onAddProvider,
  onOpenLogs
}) => {
  const [chartMode, setChartMode] = useState<ChartMode>('latency');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="label-caps">Executive Overview</p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-ink">
            Kesehatan provider dan model
          </h1>
          <p className="mt-1 text-xs text-ink-secondary">
            {data ? `Diperbarui ${formatRelative(data.generatedAt)} · ${data.rangeLabel}` : 'Memuat ringkasan...'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefreshAll}
            disabled={refreshing}
            className="btn-secondary inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            {refreshing ? 'Memeriksa...' : 'Refresh Semua'}
          </button>
          <button
            type="button"
            onClick={onAddProvider}
            className="btn-primary inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold"
          >
            <Server className="h-3.5 w-3.5" aria-hidden="true" />
            Tambah Provider
          </button>
        </div>
      </div>

      <section aria-label="KPI utama" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {KPI_META.map((meta, index) => {
          const kpi = data?.kpis[meta.key];
          const dark = index === 0;
          const Icon = meta.icon;
          return (
            <div
              key={meta.key}
              className={
                dark
                  ? 'card-dark relative overflow-hidden p-4'
                  : 'card relative overflow-hidden p-4'
              }
            >
              <div className="flex items-start justify-between gap-2">
                <p
                  className={`text-[10px] font-semibold uppercase tracking-wider ${
                    dark ? 'text-[#9ca3af]' : 'text-ink-secondary'
                  }`}
                >
                  {meta.label}
                </p>
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                    dark ? 'bg-white/10 text-amber' : 'bg-amber-soft text-amber-500'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              <div className={`mt-2 ${dark ? 'text-white' : 'text-ink'}`}>
                {loading && !data ? (
                  <span className="inline-block h-7 w-20 animate-pulse rounded bg-line" />
                ) : (
                  <KpiValue value={kpi?.value ?? null} suffix={meta.suffix} />
                )}
              </div>
              <p className={`mt-0.5 text-[11px] ${dark ? 'text-[#9ca3af]' : 'text-ink-secondary'}`}>
                {kpi?.secondary ?? 'Belum ada data'}
              </p>
              <div className="mt-2">
                <Sparkline
                  data={kpi?.trend ?? [0, 0]}
                  stroke={dark ? 'var(--accent-amber)' : 'var(--accent-amber)'}
                  className="h-8 w-full"
                />
              </div>
            </div>
          );
        })}
      </section>

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-[65%_35%]">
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
            <Gauge className="h-4 w-4 text-amber-500" aria-hidden="true" />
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
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-amber-soft font-mono text-[10px] font-semibold text-amber-600">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-ink">{provider.name}</p>
                  <p className="text-[10px] text-ink-secondary">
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
              <Activity className="h-4 w-4 text-amber-500" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-ink">Pemeriksaan Terakhir</h2>
            </div>
            <button
              type="button"
              onClick={onOpenLogs}
              className="text-[11px] font-semibold text-ink-secondary transition hover:text-amber-500"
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
                  <p className="truncate font-mono text-[10px] text-ink-secondary">
                    {check.modelId ?? check.timestamp}
                  </p>
                </div>
                <StatusBadge label={statusLabel(check.status)} tone={statusTone(check.status)} dot={false} />
                <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                  {formatTime(check.timestamp)}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="card p-4">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-500" aria-hidden="true" />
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
                <p className="mt-0.5 text-[10px] leading-relaxed opacity-90">{alert.description}</p>
              </li>
            ))}
          </ul>
          {data && data.alerts.length > 0 && (
            <button
              type="button"
              onClick={onOpenLogs}
              className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-ink-secondary transition hover:text-amber-500"
            >
              Buka Health Logs
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </section>
    </div>
  );
};
