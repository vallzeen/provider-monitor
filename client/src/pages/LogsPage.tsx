import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CircleAlert,
  CircleCheck,
  Filter,
  RefreshCw,
  Search,
  Trash2
} from 'lucide-react';
import type {
  HealthLogEntry,
  HealthLogListResponse,
  HealthLogSource,
  HealthLogStatus,
  ToastVariant
} from '../types';
import { UnauthorizedError, clearHealthLogs, fetchHealthLogs } from '../lib/api';
import { formatDateTime, formatLatency, statusLabel, statusTone } from '../lib/format';
import { StatusBadge } from '../components/StatusBadge';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { SummaryCards } from '../components/SummaryCards';

interface LogsPageProps {
  initialStatus?: HealthLogStatus | 'all';
  onUnauthorized: () => void;
  onToast: (title: string, variant: ToastVariant, description?: string) => void;
}

type StatusFilter = HealthLogStatus | 'all';
type SourceFilter = HealthLogSource | 'all';

const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'Semua status' },
  { value: 'online', label: 'Online' },
  { value: 'rate_limit', label: '429' },
  { value: 'unavailable', label: '503' },
  { value: 'timeout', label: 'Timeout' }
];

export const LogsPage: React.FC<LogsPageProps> = ({ initialStatus = 'all', onUnauthorized, onToast }) => {
  const [status, setStatus] = useState<StatusFilter>(initialStatus);
  const [source, setSource] = useState<SourceFilter>('all');
  const [providerId, setProviderId] = useState('');
  const [query, setQuery] = useState('');
  const [oldestFirst, setOldestFirst] = useState(false);
  const [response, setResponse] = useState<HealthLogListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchHealthLogs({
        status,
        providerId: providerId || undefined,
        source: source === 'all' ? undefined : source,
        limit: 250
      });
      setResponse(result);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      setError(err instanceof Error ? err.message : 'Gagal memuat Health Logs.');
    } finally {
      setLoading(false);
    }
  }, [onUnauthorized, providerId, source, status]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const logs: HealthLogEntry[] = response?.logs ?? [];

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = needle ? logs.filter(
      (log) =>
        log.providerName.toLowerCase().includes(needle) ||
        log.providerId.toLowerCase().includes(needle) ||
        log.modelId?.toLowerCase().includes(needle) ||
        log.message?.toLowerCase().includes(needle) ||
        String(log.httpStatus ?? '').includes(needle)
    ) : logs;
    return oldestFirst ? [...matches].reverse() : matches;
  }, [logs, oldestFirst, query]);

  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const log of logs) {
      map[log.status] = (map[log.status] ?? 0) + 1;
    }
    return map;
  }, [logs]);

  const handleClear = async () => {
    setClearing(true);
    try {
      await clearHealthLogs();
      setClearOpen(false);
      setResponse((prev) => (prev ? { ...prev, logs: [], total: 0 } : prev));
      onToast('Riwayat dibersihkan', 'info', 'Semua health log tersimpan telah dihapus.');
      void loadLogs();
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Gagal membersihkan log', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="label-caps">Riwayat Pemeriksaan</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Health Logs</h1>
          <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
            Telusuri health check, pengujian endpoint, dan respons model dari seluruh provider.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadLogs()}
            disabled={loading}
            className="btn-secondary inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Muat Ulang
          </button>
          <button
            type="button"
            onClick={() => setClearOpen(true)}
            disabled={logs.length === 0}
            className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-xs font-semibold text-ink-secondary transition hover:border-rose-500/50 hover:bg-rose-500/10 hover:text-rose-500 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Bersihkan Log
          </button>
        </div>
      </div>

      <SummaryCards items={[
        { label: 'Log Ditemukan', description: 'Pemeriksaan dan pengujian sesuai filter', count: response?.total ?? null, icon: Activity },
        { label: 'Berhasil', description: 'Koneksi berhasil dari log yang dimuat', count: response ? counts.online ?? 0 : null, icon: CircleCheck },
        { label: 'Error', description: 'Koneksi gagal dari log yang dimuat', count: response ? logs.length - (counts.online ?? 0) : null, icon: CircleAlert }
      ]} />

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-300">
          {error}
        </div>
      )}

      <section className="card overflow-hidden" aria-label="Riwayat pemeriksaan">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <div className="relative min-w-[220px] flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari provider, model, pesan, atau kode HTTP..."
              aria-label="Cari log"
              className="field h-8 pl-9 text-xs"
            />
          </div>

          <label className="inline-flex items-center gap-1.5">
            <Filter className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
            <span className="sr-only">Filter provider</span>
            <select
              value={providerId}
              onChange={(event) => setProviderId(event.target.value)}
              className="field h-8 py-0 text-[11px]"
            >
              <option value="">Semua provider</option>
              {(response?.availableProviders ?? []).map((provider) => (
                <option key={`${provider.source}-${provider.id}`} value={provider.id}>
                  {provider.name} ({provider.source === 'gemini' ? 'Gemini' : 'OpenCode'})
                </option>
              ))}
            </select>
          </label>

          <select aria-label="Filter status log" className="field h-8 w-auto py-0 text-xs" value={status}
            onChange={(event) => setStatus(event.target.value as StatusFilter)}>
            {STATUS_FILTERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>

          <label className="inline-flex items-center gap-1.5">
            <span className="sr-only">Filter sumber</span>
            <select
              value={source}
              onChange={(event) => setSource(event.target.value as SourceFilter)}
              className="field h-8 py-0 text-[11px]"
            >
              <option value="all">Semua sumber</option>
              <option value="opencode">OpenCode</option>
              <option value="gemini">Gemini</option>
            </select>
          </label>
          <select aria-label="Urutkan log" className="field h-8 w-auto py-0 text-xs" value={oldestFirst ? 'oldest' : 'newest'}
            onChange={(event) => setOldestFirst(event.target.value === 'oldest')}>
            <option value="newest">Terbaru terlebih dahulu</option>
            <option value="oldest">Terlama terlebih dahulu</option>
          </select>
        </div>
        {loading && logs.length === 0 ? (
          <div className="space-y-2 p-4">
            {[1, 2, 3, 4, 5].map((n) => (
              <div key={n} className="h-10 animate-pulse rounded-lg bg-subtle" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand">
              <Activity className="h-5 w-5" aria-hidden="true" />
            </span>
            <h2 className="mt-3 text-sm font-semibold text-ink">
              {logs.length === 0 ? 'Belum ada log tercatat' : 'Tidak ada log yang cocok'}
            </h2>
            <p className="mt-1 max-w-md text-sm leading-relaxed text-ink-secondary">
              {logs.length === 0
                ? 'Jalankan Refresh Semua di Overview atau uji model di Playground untuk mulai mengisi riwayat.'
                : 'Ubah filter status, provider, atau kata kunci pencarian.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table w-full min-w-[880px] text-left text-xs">
              <thead className="bg-subtle">
                <tr>
                  <th scope="col">Waktu</th>
                  <th scope="col">Provider</th>
                  <th scope="col">Sumber</th>
                  <th scope="col">Model</th>
                  <th scope="col">Status</th>
                  <th scope="col">HTTP</th>
                  <th scope="col">Latensi</th>
                  <th scope="col">Pesan</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((log) => (
                  <tr key={log.id} className="even:bg-canvas">
                    <td className="whitespace-nowrap font-mono text-meta">
                      {formatDateTime(log.timestamp)}
                    </td>
                    <td className="min-w-[140px]">
                      <p className="truncate font-medium text-ink">{log.providerName}</p>
                      <p className="truncate font-mono text-xs text-ink-muted">{log.providerId}</p>
                    </td>
                    <td>
                      <span className="rounded bg-subtle px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                        {log.source === 'gemini' ? 'Gemini' : 'OpenCode'}
                      </span>
                    </td>
                    <td className="max-w-[180px] font-mono text-[11px] text-ink-secondary">
                      <span className="block truncate" title={log.modelId}>
                        {log.modelId ?? '-'}
                      </span>
                    </td>
                    <td>
                      <StatusBadge label={statusLabel(log.status)} tone={statusTone(log.status)} />
                    </td>
                    <td className="font-mono text-[11px] text-ink-secondary">
                      {log.httpStatus ?? '-'}
                    </td>
                    <td className="whitespace-nowrap font-mono text-[11px] text-ink-secondary">
                      {formatLatency(log.latencyMs)}
                    </td>
                    <td className="max-w-[260px] text-[11px] text-ink-secondary">
                      <span className="block truncate" title={log.message}>
                        {log.message ?? '-'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={clearOpen}
        title="Bersihkan semua health log?"
        description="Seluruh riwayat pemeriksaan dan uji model akan dihapus permanen dari penyimpanan lokal. Tindakan ini tidak dapat dibatalkan."
        confirmLabel="Bersihkan Log"
        busy={clearing}
        onCancel={() => setClearOpen(false)}
        onConfirm={handleClear}
      />
    </div>
  );
};
