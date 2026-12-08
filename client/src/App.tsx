import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Cpu,
  Layers,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Server,
  Wifi,
  WifiOff,
  X
} from 'lucide-react';
import type {
  NormalizedProvider,
  NormalizedStatus,
  ToastMessage,
  ToastVariant
} from './types';
import {
  UnauthorizedError,
  fetchProviders,
  fetchStatuses,
  logout
} from './lib/api';
import { LoginModal } from './components/LoginModal';
import { ProviderCard } from './components/ProviderCard';
import { ProviderFormModal } from './components/ProviderFormModal';
import { ToastContainer } from './components/ToastContainer';

type FilterMode = 'all' | 'online' | 'offline' | 'active' | 'inactive';

export function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [forceLogin, setForceLogin] = useState(false);

  const [providers, setProviders] = useState<NormalizedProvider[]>([]);
  const [statuses, setStatuses] = useState<Record<string, NormalizedStatus>>({});
  const [loading, setLoading] = useState(false);
  const [refreshingStatus, setRefreshingStatus] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingProvider, setEditingProvider] = useState<NormalizedProvider | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const addToast = useCallback(
    (title: string, variant: ToastVariant = 'info', description?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, title, description, variant }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4000);
    },
    []
  );

  const handleUnauthorized = useCallback(() => {
    setIsAuthenticated(false);
    setForceLogin(true);
    addToast('Sesi berakhir', 'error', 'Silakan login kembali untuk mengakses dashboard.');
  }, [addToast]);

  const loadDashboardData = useCallback(
    async (refreshStatus = false) => {
      setLoading(true);
      setLoadError(null);
      try {
        const [providersResult, statusResult] = await Promise.allSettled([
          fetchProviders(),
          fetchStatuses(refreshStatus)
        ]);

        if (
          (providersResult.status === 'rejected' &&
            providersResult.reason instanceof UnauthorizedError) ||
          (statusResult.status === 'rejected' &&
            statusResult.reason instanceof UnauthorizedError)
        ) {
          handleUnauthorized();
          return;
        }

        if (providersResult.status === 'fulfilled') {
          setProviders(providersResult.value);
        } else {
          const msg =
            providersResult.reason instanceof Error
              ? providersResult.reason.message
              : 'Gagal memuat daftar provider.';
          setLoadError(msg);
        }

        if (statusResult.status === 'fulfilled') {
          setStatuses(statusResult.value);
          setLastRefreshedAt(new Date());
        }
      } finally {
        setLoading(false);
      }
    },
    [handleUnauthorized]
  );

  const handleAuthenticated = useCallback(() => {
    setIsAuthenticated(true);
    setForceLogin(false);
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      void loadDashboardData(false);
    }
  }, [isAuthenticated, loadDashboardData]);

  const handleRefreshAllStatus = async () => {
    setRefreshingStatus(true);
    try {
      const freshStatuses = await fetchStatuses(true);
      setStatuses(freshStatuses);
      setLastRefreshedAt(new Date());
      const count = Object.keys(freshStatuses).length;
      addToast(
        'Status diperbarui',
        'success',
        count > 0
          ? `Berhasil memeriksa ${count} provider secara real-time.`
          : 'Pemeriksaan status selesai.'
      );
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        handleUnauthorized();
        return;
      }
      addToast(
        'Gagal refresh status',
        'error',
        err instanceof Error ? err.message : 'Tidak dapat mengambil status dari server.'
      );
    } finally {
      setRefreshingStatus(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setIsAuthenticated(false);
    setForceLogin(true);
    setProviders([]);
    setStatuses({});
    addToast('Logout berhasil', 'info');
  };

  // Merge latest /api/status results onto each provider
  const mergedProviders = useMemo<NormalizedProvider[]>(() => {
    return providers.map((provider) => {
      const liveStatus = statuses[provider.id];
      if (!liveStatus) return provider;
      return {
        ...provider,
        status: {
          ...provider.status,
          ...liveStatus,
          credits: liveStatus.credits ?? provider.status.credits
        }
      };
    });
  }, [providers, statuses]);

  // Dashboard summary stats
  const stats = useMemo(() => {
    const totalProviders = mergedProviders.length;
    const activeProviders = mergedProviders.filter((p) => p.active).length;

    let totalModels = 0;
    let activeModels = 0;
    let onlineCount = 0;
    let offlineCount = 0;
    let latencySum = 0;
    let latencyCount = 0;

    for (const p of mergedProviders) {
      totalModels += p.models.length;
      activeModels += p.models.filter((m) => !m.disabled).length;

      if (p.status.online === true) {
        onlineCount += 1;
        if (p.status.latencyMs !== undefined) {
          latencySum += p.status.latencyMs;
          latencyCount += 1;
        }
      } else if (p.status.online === false) {
        offlineCount += 1;
      }
    }

    const avgLatencyMs = latencyCount > 0 ? Math.round(latencySum / latencyCount) : null;

    return {
      totalProviders,
      activeProviders,
      totalModels,
      activeModels,
      onlineCount,
      offlineCount,
      unknownCount: totalProviders - onlineCount - offlineCount,
      avgLatencyMs
    };
  }, [mergedProviders]);

  // Real-time search (provider name, id, tags, baseURL, or model name / ID / key) + filter mode
  const filteredProviders = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return mergedProviders.filter((provider) => {
      if (filterMode === 'online' && provider.status.online !== true) return false;
      if (filterMode === 'offline' && provider.status.online !== false) return false;
      if (filterMode === 'active' && !provider.active) return false;
      if (filterMode === 'inactive' && provider.active) return false;

      if (!query) return true;

      if (provider.name.toLowerCase().includes(query)) return true;
      if (provider.id.toLowerCase().includes(query)) return true;
      if (provider.baseURL?.toLowerCase().includes(query)) return true;
      if (provider.envVarName?.toLowerCase().includes(query)) return true;
      if (provider.tags.some((tag) => tag.toLowerCase().includes(query))) return true;
      if (
        provider.models.some(
          (model) =>
            model.name.toLowerCase().includes(query) ||
            model.modelID.toLowerCase().includes(query) ||
            model.key.toLowerCase().includes(query)
        )
      ) {
        return true;
      }

      return false;
    });
  }, [mergedProviders, searchQuery, filterMode]);

  const handleOpenCreate = () => {
    setEditingProvider(null);
    setFormModalOpen(true);
  };

  const handleOpenEdit = (provider: NormalizedProvider) => {
    setEditingProvider(provider);
    setFormModalOpen(true);
  };

  const handleProviderDeleted = (id: string) => {
    setProviders((prev) => prev.filter((item) => item.id !== id));
    setStatuses((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const filterButtons: { key: FilterMode; label: string; count: number }[] = [
    { key: 'all', label: 'Semua', count: stats.totalProviders },
    { key: 'online', label: 'Online', count: stats.onlineCount },
    { key: 'offline', label: 'Offline', count: stats.offlineCount },
    { key: 'active', label: 'Aktif', count: stats.activeProviders },
    {
      key: 'inactive',
      label: 'Nonaktif',
      count: stats.totalProviders - stats.activeProviders
    }
  ];

  return (
    <LoginModal forceOpen={forceLogin} onAuthenticated={handleAuthenticated}>
      <div className="min-h-screen pb-16">
        {/* Top Navigation Bar */}
        <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur-md">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-400 ring-1 ring-cyan-500/30">
                <Cpu className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-base font-bold tracking-tight text-slate-50 sm:text-lg">
                    OpenCode Provider Monitor
                  </h1>
                  <span className="hidden rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-cyan-300 sm:inline-block">
                    Dashboard
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  {lastRefreshedAt
                    ? `Status terakhir diperbarui ${lastRefreshedAt.toLocaleTimeString('id-ID')}`
                    : 'Pemantauan provider, API key, kuota, dan daftar model AI'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleRefreshAllStatus}
                disabled={refreshingStatus || loading}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-cyan-500/50 hover:bg-slate-800 hover:text-cyan-200 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-cyan-400 ${refreshingStatus ? 'animate-spin' : ''}`}
                />
                <span>{refreshingStatus ? 'Memeriksa...' : 'Refresh Semua Status'}</span>
              </button>

              <button
                type="button"
                onClick={handleOpenCreate}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-400"
              >
                <Plus className="h-4 w-4" />
                <span>Tambah Provider</span>
              </button>

              <button
                type="button"
                onClick={handleLogout}
                title="Logout"
                aria-label="Logout"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-800 bg-slate-900/80 text-slate-400 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl space-y-6 px-4 pt-6 sm:px-6 lg:px-8">
          {/* Statistics Header Cards */}
          <section
            aria-label="Ringkasan Statistik"
            className="grid grid-cols-1 gap-4 sm:grid-cols-3"
          >
            {/* Active Providers */}
            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 p-4 backdrop-blur-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                  Provider Aktif
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/10 text-cyan-400">
                  <Server className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-2.5 flex items-baseline gap-2">
                <span className="text-2xl font-bold tracking-tight text-slate-50">
                  {stats.activeProviders}
                </span>
                <span className="text-xs text-slate-400">
                  dari {stats.totalProviders} total provider
                </span>
              </div>
            </div>

            {/* Total Models */}
            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 p-4 backdrop-blur-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                  Total Model
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-400">
                  <Layers className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-2.5 flex items-baseline gap-2">
                <span className="text-2xl font-bold tracking-tight text-slate-50">
                  {stats.totalModels}
                </span>
                <span className="text-xs text-slate-400">
                  {stats.activeModels} aktif
                  {stats.totalModels - stats.activeModels > 0
                    ? ` · ${stats.totalModels - stats.activeModels} disabled`
                    : ''}
                </span>
              </div>
            </div>

            {/* Online Status */}
            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 p-4 backdrop-blur-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                  Status Online
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400">
                  <Activity className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5 text-2xl font-bold tracking-tight text-emerald-400">
                    <Wifi className="h-4 w-4" />
                    {stats.onlineCount}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs text-rose-300">
                    <WifiOff className="h-3.5 w-3.5" />
                    {stats.offlineCount} offline
                  </span>
                </div>
                {stats.avgLatencyMs !== null && (
                  <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                    avg {stats.avgLatencyMs} ms
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* Search Bar & Quick Filters */}
          <section className="flex flex-col gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/60 p-3.5 backdrop-blur-sm md:flex-row md:items-center md:justify-between">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama provider, tag, base URL, atau nama/ID model..."
                className="w-full rounded-xl border border-slate-700/80 bg-slate-950/80 py-2.5 pl-10 pr-10 text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-cyan-500/70 focus:ring-2 focus:ring-cyan-500/20"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Hapus pencarian"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {filterButtons.map((btn) => {
                const activeFilter = filterMode === btn.key;
                return (
                  <button
                    key={btn.key}
                    type="button"
                    onClick={() => setFilterMode(btn.key)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                      activeFilter
                        ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/40'
                        : 'border border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <span>{btn.label}</span>
                    <span
                      className={`rounded-md px-1.5 py-0.2 font-mono text-[10px] ${
                        activeFilter
                          ? 'bg-cyan-500/20 text-cyan-200'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {btn.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Error Banner */}
          {loadError && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{loadError}</span>
              </div>
              <button
                type="button"
                onClick={() => loadDashboardData(false)}
                className="rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 py-1 text-xs font-semibold text-rose-100 hover:bg-rose-500/30"
              >
                Coba Lagi
              </button>
            </div>
          )}

          {/* Providers Grid */}
          {loading && providers.length === 0 ? (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 2xl:grid-cols-3">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="h-80 animate-pulse rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4"
                >
                  <div className="flex items-center justify-between">
                    <div className="h-5 w-36 rounded bg-slate-800" />
                    <div className="h-6 w-20 rounded-full bg-slate-800" />
                  </div>
                  <div className="mt-5 space-y-3">
                    <div className="h-12 rounded-xl bg-slate-800/80" />
                    <div className="h-12 rounded-xl bg-slate-800/80" />
                    <div className="h-16 rounded-xl bg-slate-800/80" />
                    <div className="h-20 rounded-xl bg-slate-800/60" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredProviders.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 px-6 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-800/80 text-slate-400">
                <Server className="h-6 w-6" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-slate-200">
                {providers.length === 0
                  ? 'Belum ada provider terdaftar'
                  : 'Tidak ada provider yang cocok dengan filter'}
              </h3>
              <p className="mt-1 max-w-md text-xs text-slate-400">
                {providers.length === 0
                  ? 'Tambahkan provider OpenCode pertama Anda untuk memantau status, API key, limit kredit, dan daftar model.'
                  : 'Coba ubah kata kunci pencarian atau pilih filter status lainnya.'}
              </p>
              <div className="mt-5 flex items-center gap-2">
                {providers.length === 0 ? (
                  <button
                    type="button"
                    onClick={handleOpenCreate}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
                  >
                    <Plus className="h-4 w-4" />
                    Tambah Provider Pertama
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setFilterMode('all');
                    }}
                    className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    Reset Filter
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {(searchQuery || filterMode !== 'all') && (
                <p className="text-xs text-slate-400">
                  Menampilkan <strong className="text-slate-200">{filteredProviders.length}</strong>{' '}
                  dari {mergedProviders.length} provider
                </p>
              )}

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 2xl:grid-cols-3">
                {filteredProviders.map((provider) => (
                  <ProviderCard
                    key={provider.id}
                    provider={provider}
                    onEdit={handleOpenEdit}
                    onDeleted={handleProviderDeleted}
                    onMetaUpdated={() => loadDashboardData(false)}
                    onUnauthorized={handleUnauthorized}
                    onToast={addToast}
                  />
                ))}
              </div>
            </>
          )}
        </main>
      </div>

      {/* Add / Edit Provider Modal */}
      <ProviderFormModal
        open={formModalOpen}
        provider={editingProvider}
        onClose={() => {
          setFormModalOpen(false);
          setEditingProvider(null);
        }}
        onSaved={() => loadDashboardData(false)}
        onUnauthorized={handleUnauthorized}
        onToast={addToast}
      />

      {/* Toast Notifications */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </LoginModal>
  );
}

export default App;
