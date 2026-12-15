import React from 'react';
import { Plus, Server, Wifi, WifiOff } from 'lucide-react';
import type { NormalizedProvider, ProviderStatusInfo, ToastVariant } from '../types';
import { ProviderCard } from '../components/ProviderCard';

type FilterMode = 'all' | 'online' | 'offline' | 'active' | 'inactive';

interface ProvidersPageProps {
  providers: NormalizedProvider[];
  loading: boolean;
  searchQuery: string;
  filterMode: FilterMode;
  onFilterChange: (mode: FilterMode) => void;
  onAdd: () => void;
  onEdit: (provider: NormalizedProvider) => void;
  onDeleted: (id: string) => void;
  onOpenModels: (provider: NormalizedProvider) => void;
  onStatusUpdated: (providerId: string, status: ProviderStatusInfo) => void;
  onMetaUpdated: () => Promise<void> | void;
  onUnauthorized: () => void;
  onToast: (title: string, variant: ToastVariant, description?: string) => void;
}

export const ProvidersPage: React.FC<ProvidersPageProps> = ({
  providers,
  loading,
  searchQuery,
  filterMode,
  onFilterChange,
  onAdd,
  onEdit,
  onDeleted,
  onOpenModels,
  onStatusUpdated,
  onMetaUpdated,
  onUnauthorized,
  onToast
}) => {
  const query = searchQuery.trim().toLowerCase();
  const stats = {
    total: providers.length,
    online: providers.filter((provider) => provider.status?.online === true).length,
    offline: providers.filter((provider) => provider.status?.online === false).length,
    active: providers.filter((provider) => provider.active).length
  };

  const filtered = providers.filter((provider) => {
    if (filterMode === 'online' && provider.status?.online !== true) return false;
    if (filterMode === 'offline' && provider.status?.online !== false) return false;
    if (filterMode === 'active' && !provider.active) return false;
    if (filterMode === 'inactive' && provider.active) return false;
    if (!query) return true;
    if (provider.name.toLowerCase().includes(query)) return true;
    if (provider.id.toLowerCase().includes(query)) return true;
    if (provider.baseURL?.toLowerCase().includes(query)) return true;
    if (provider.envVarName?.toLowerCase().includes(query)) return true;
    if (provider.tags.some((tag) => tag.toLowerCase().includes(query))) return true;
    return provider.models.some(
      (model) =>
        model.name.toLowerCase().includes(query) ||
        model.modelID.toLowerCase().includes(query) ||
        model.key.toLowerCase().includes(query)
    );
  });

  const filterButtons: Array<{ key: FilterMode; label: string; count: number }> = [
    { key: 'all', label: 'Semua', count: stats.total },
    { key: 'online', label: 'Online', count: stats.online },
    { key: 'offline', label: 'Offline', count: stats.offline },
    { key: 'active', label: 'Aktif', count: stats.active },
    { key: 'inactive', label: 'Nonaktif', count: stats.total - stats.active }
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="label-caps">Konfigurasi Provider</p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-ink">OpenCode Providers</h1>
          <p className="mt-1 flex flex-wrap items-center gap-3 text-sm leading-relaxed text-ink-secondary">
            <span className="inline-flex items-center gap-1">
              <Wifi className="h-3.5 w-3.5" style={{ color: 'var(--status-online-text)' }} aria-hidden="true" />
              {stats.online} online
            </span>
            <span className="inline-flex items-center gap-1">
              <WifiOff className="h-3.5 w-3.5" style={{ color: 'var(--status-offline-text)' }} aria-hidden="true" />
              {stats.offline} offline
            </span>
            <span className="font-mono">{stats.total} provider terdaftar</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onAdd}
          className="btn-primary inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Tambah Provider
        </button>
      </div>

      <div
        className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-surface p-2"
        role="group"
        aria-label="Filter provider"
      >
        {filterButtons.map((button) => {
          const active = filterMode === button.key;
          return (
            <button
              key={button.key}
              type="button"
              onClick={() => onFilterChange(button.key)}
              aria-pressed={active}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                active
                  ? 'bg-canvas text-ink shadow-card ring-1 ring-line'
                  : 'text-ink-secondary hover:bg-subtle hover:text-ink'
              }`}
            >
              {button.label}
              <span className={`font-mono text-[11px] ${active ? 'text-ink-secondary' : 'text-ink-muted'}`}>
                {button.count}
              </span>
            </button>
          );
        })}
        {(searchQuery || filterMode !== 'all') && (
          <span className="ml-auto pr-1 text-[11px] text-ink-secondary">
            Menampilkan <strong className="text-ink">{filtered.length}</strong> dari {stats.total}
          </span>
        )}
      </div>

      {loading && providers.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="card h-64 animate-pulse p-4" aria-hidden="true">
              <div className="h-4 w-32 rounded bg-line" />
              <div className="mt-2 h-3 w-20 rounded bg-line/70" />
              <div className="mt-6 space-y-3">
                <div className="h-8 rounded bg-line/70" />
                <div className="h-8 rounded bg-line/70" />
                <div className="h-8 rounded bg-line/70" />
              </div>
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="card flex flex-col items-center justify-center px-6 py-14 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-soft text-amber-500">
            <Server className="h-5 w-5" aria-hidden="true" />
          </span>
          <h2 className="mt-3 text-sm font-semibold text-ink">
            {providers.length === 0
              ? 'Belum ada provider terdaftar'
              : 'Tidak ada provider yang cocok'}
          </h2>
          <p className="mt-1 max-w-md text-sm leading-relaxed text-ink-secondary">
            {providers.length === 0
              ? 'Tambahkan provider OpenCode pertama untuk memantau status, API key, kuota, dan daftar model.'
              : 'Ubah kata kunci pencarian atau pilih filter status lain.'}
          </p>
          <div className="mt-4 flex items-center gap-2">
            {providers.length === 0 ? (
              <button
                type="button"
                onClick={onAdd}
                className="btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Tambah Provider
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onFilterChange('all')}
                className="btn-secondary inline-flex items-center rounded-lg px-3 py-2 text-xs font-medium"
              >
                Reset Filter
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((provider) => (
            <ProviderCard
              key={provider.id}
              provider={provider}
              onEdit={onEdit}
              onDeleted={onDeleted}
              onOpenModels={onOpenModels}
              onStatusUpdated={onStatusUpdated}
              onMetaUpdated={onMetaUpdated}
              onUnauthorized={onUnauthorized}
              onToast={onToast}
            />
          ))}
        </div>
      )}
    </div>
  );
};
