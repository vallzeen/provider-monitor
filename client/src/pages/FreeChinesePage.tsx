import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Globe, Loader2, Plus, RefreshCw, Search, Sparkles, Wand2, X } from 'lucide-react';
import { SummaryCards } from '../components/SummaryCards';
import type {
  NormalizedProvider,
  ProviderStatusInfo,
  ToastVariant
} from '../types';
import {
  UnauthorizedError,
  fetchFreeChineseProviders,
  saveFreeChineseProviders
} from '../lib/api';
import { ProviderTable } from '../components/ProviderTable';
import { Modal } from '../components/Modal';

interface FreeChinesePageProps {
  providers: NormalizedProvider[];
  loading: boolean;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  refreshing: boolean;
  onRefresh: () => void;
  onEdit: (provider: NormalizedProvider) => void;
  onDeleted: (id: string) => void;
  onOpenModels: (provider: NormalizedProvider) => void;
  onStatusUpdated: (providerId: string, status: ProviderStatusInfo) => void;
  onMetaUpdated: () => Promise<void> | void;
  onUnauthorized: () => void;
  onToast: (title: string, variant: ToastVariant, description?: string) => void;
}

/**
 * Kata kunci untuk menandai provider yang berasal dari Tiongkok atau berlabel
 * gratis. Dipakai hanya oleh aksi "pilih cepat" di modal, bukan filter wajib —
 * pengguna tetap bisa memilih provider apa pun secara manual.
 */
const CHINESE_KEYWORDS = [
  'siliconflow',
  'modelscope',
  'iflow',
  'zhipu',
  'glm',
  'moonshot',
  'kimi',
  'deepseek',
  'qwen',
  'dashscope',
  'aliyun',
  'alibaba',
  'minimax',
  'stepfun',
  'baichuan',
  'hunyuan',
  'volcengine',
  'doubao',
  'z.ai',
  'bigmodel',
  'internlm',
  'openbmb',
  'tencent',
  'baidu',
  'ernie',
  'sensetime',
  '01.ai',
  'yi',
  'lingyi',
  'sophnet',
  'ascend'
];

function isChineseOrFreeProvider(provider: NormalizedProvider): boolean {
  const haystack = [provider.id, provider.name, provider.baseURL ?? '', ...provider.tags]
    .join(' ')
    .toLowerCase();

  if (
    haystack.includes('china') ||
    haystack.includes('chinese') ||
    haystack.includes('free')
  ) {
    return true;
  }

  if (/\.cn(?:[:\/]|$)/.test(haystack)) return true;

  const tokens = new Set(haystack.split(/[^a-z0-9._-]+/).filter(Boolean));
  return CHINESE_KEYWORDS.some((keyword) =>
    keyword.length <= 3 ? tokens.has(keyword) : haystack.includes(keyword)
  );
}

export const FreeChinesePage: React.FC<FreeChinesePageProps> = ({
  providers,
  loading,
  searchQuery,
  onSearchChange,
  refreshing,
  onRefresh,
  onEdit,
  onDeleted,
  onOpenModels,
  onStatusUpdated,
  onMetaUpdated,
  onUnauthorized,
  onToast
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerSelection, setPickerSelection] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState<'curated' | 'candidates' | 'missing'>('curated');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'offline'>('all');

  useEffect(() => {
    let cancelled = false;
    setListLoading(true);
    fetchFreeChineseProviders()
      .then((ids) => {
        if (!cancelled) {
          setSelectedIds(ids);
          setListError(null);
        }
      })
      .catch((error) => {
        if (cancelled) return;
        if (error instanceof UnauthorizedError) {
          onUnauthorized();
          return;
        }
        setListError(
          error instanceof Error ? error.message : 'Gagal memuat daftar provider kurasi.'
        );
      })
      .finally(() => {
        if (!cancelled) setListLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [onUnauthorized]);

  const curatedProviders = useMemo(() => {
    const byId = new Map(providers.map((provider) => [provider.id, provider]));
    return selectedIds
      .map((id) => byId.get(id))
      .filter((provider): provider is NormalizedProvider => provider !== undefined);
  }, [providers, selectedIds]);

  const missingIds = useMemo(
    () => selectedIds.filter((id) => !providers.some((provider) => provider.id === id)),
    [providers, selectedIds]
  );

  const candidates = useMemo(() => {
    const curatedIds = new Set(selectedIds);
    return providers.filter((provider) => !curatedIds.has(provider.id) && isChineseOrFreeProvider(provider));
  }, [providers, selectedIds]);

  const query = searchQuery.trim().toLowerCase();
  const visibleProviders = useMemo(() => {
    const list = view === 'candidates' ? candidates : curatedProviders;
    return list.filter((provider) => {
      if (statusFilter === 'online' && provider.status?.online !== true) return false;
      if (statusFilter === 'offline' && provider.status?.online !== false) return false;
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
  }, [candidates, curatedProviders, query, statusFilter, view]);

  const pickerProviders = useMemo(() => {
    const pickerTerm = pickerQuery.trim().toLowerCase();
    const sorted = [...providers].sort((a, b) => a.name.localeCompare(b.name));
    if (!pickerTerm) return sorted;
    return sorted.filter((provider) => {
      if (provider.name.toLowerCase().includes(pickerTerm)) return true;
      if (provider.id.toLowerCase().includes(pickerTerm)) return true;
      if (provider.baseURL?.toLowerCase().includes(pickerTerm)) return true;
      return provider.tags.some((tag) => tag.toLowerCase().includes(pickerTerm));
    });
  }, [providers, pickerQuery]);

  const candidateCount = useMemo(
    () => providers.filter(isChineseOrFreeProvider).length,
    [providers]
  );

  const persistSelection = useCallback(
    async (ids: string[], successTitle: string, successDescription?: string): Promise<boolean> => {
      setSaving(true);
      try {
        const saved = await saveFreeChineseProviders(ids);
        setSelectedIds(saved);
        onToast(successTitle, 'success', successDescription);
        return true;
      } catch (error) {
        if (error instanceof UnauthorizedError) {
          onUnauthorized();
          return false;
        }
        onToast(
          'Gagal menyimpan kurasi',
          'error',
          error instanceof Error ? error.message : undefined
        );
        return false;
      } finally {
        setSaving(false);
      }
    },
    [onToast, onUnauthorized]
  );

  const openPicker = () => {
    setPickerSelection(new Set(selectedIds));
    setPickerQuery('');
    setPickerOpen(true);
  };

  const togglePickerItem = (id: string) => {
    setPickerSelection((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const applyQuickFilter = () => {
    setPickerSelection((prev) => {
      const next = new Set(prev);
      for (const provider of providers) {
        if (isChineseOrFreeProvider(provider)) next.add(provider.id);
      }
      return next;
    });
    onToast(
      'Kandidat dipilih',
      'info',
      `${candidateCount} provider China/Free ditambahkan ke pilihan. Tinjau lalu simpan.`
    );
  };

  const handleSavePicker = async () => {
    const ids = Array.from(pickerSelection);
    const saved = await persistSelection(
      ids,
      'Kurasi diperbarui',
      `${ids.length} provider disimpan di daftar Free Chinese Provider.`
    );
    if (saved) {
      setPickerOpen(false);
    }
  };

  const handleRemoveFromCollection = async (provider: NormalizedProvider) => {
    const ids = selectedIds.filter((id) => id !== provider.id);
    await persistSelection(
      ids,
      'Dihapus dari kurasi',
      `${provider.name} tidak lagi tampil di daftar Free Chinese Provider.`
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="label-caps">Sumber Terkurasi</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold tracking-tight text-ink">
            <Globe className="h-5 w-5 text-brand" aria-hidden="true" />
            Free Chinese Provider
          </h1>
          <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
            Kumpulan provider Tiongkok &amp; free tier pilihan Anda. Semua kartu mengambil data
            langsung dari OpenCode Providers, tanpa mengetik ulang Base URL atau API key.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onRefresh} disabled={refreshing}
          className="btn-secondary inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-60">
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          Refresh Status
        </button>
        <button
          type="button"
          onClick={openPicker}
          disabled={providers.length === 0}
          className="btn-primary inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-60"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Pilih dari Provider Tersedia
        </button>
        </div>
      </div>

      <SummaryCards items={[
        { label: 'Dikurasi', description: 'Provider dalam daftar kurasi', count: listLoading ? null : curatedProviders.length, icon: Globe },
        { label: 'Entri Hilang', description: 'Tidak ada lagi di konfigurasi', count: listLoading || loading ? null : missingIds.length, icon: X },
        { label: 'Kandidat', description: 'Kandidat China / Free terdeteksi', count: loading || listLoading ? null : candidates.length, icon: Sparkles }
      ]} />

      <div className="card flex flex-wrap items-center gap-2 p-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Tampilan kurasi">
          {([
            ['curated', 'Kurasi', curatedProviders.length],
            ['candidates', 'Kandidat', candidates.length],
            ['missing', 'Entri hilang', missingIds.length]
          ] as const).map(([key, label, count]) => (
            <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}
              className={`rounded-lg px-3 py-2 text-xs font-medium ${view === key ? 'bg-brand-soft text-brand' : 'text-ink-secondary hover:bg-subtle'}`}>
              {label} · {count}
            </button>
          ))}
        </div>
        <input type="search" aria-label="Cari di kurasi" placeholder="Cari nama provider…" className="field ml-auto w-full sm:w-48"
          value={searchQuery} onChange={(event) => onSearchChange(event.target.value)} />
        <select aria-label="Status provider kurasi" className="field w-auto" value={view === 'missing' ? 'all' : statusFilter} disabled={view === 'missing'}
          onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}>
          <option value="all">Semua status</option><option value="online">Online</option><option value="offline">Offline</option>
        </select>
      </div>

      {listError && (
        <div className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink-secondary">
          {listError}
        </div>
      )}

      {listLoading || (loading && providers.length === 0) ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((n) => (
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
      ) : view === 'missing' ? (
        <section className="card space-y-2 p-4" aria-label="Entri hilang">
          {missingIds.filter((id) => id.toLowerCase().includes(query)).length ? (
            <ul className="divide-y divide-line">
              {missingIds.filter((id) => id.toLowerCase().includes(query)).map((id) => (
                <li key={id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="break-all font-mono text-xs text-ink">{id}</span>
                  <span className="badge-warn rounded-lg px-2 py-1 text-xs">Tidak ada di konfigurasi</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-ink-muted">Tidak ada entri hilang yang cocok.</p>}
        </section>
      ) : visibleProviders.length === 0 ? (
        <div className="card flex flex-col items-center justify-center px-6 py-14 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand">
            <Globe className="h-5 w-5" aria-hidden="true" />
          </span>
          <h2 className="mt-3 text-sm font-semibold text-ink">
            {view === 'candidates' ? 'Tidak ada kandidat yang cocok' : curatedProviders.length === 0
              ? 'Belum ada provider dikurasi'
              : 'Tidak ada provider yang cocok'}
          </h2>
          <p className="mt-1 max-w-md text-sm leading-relaxed text-ink-secondary">
            {view === 'candidates' ? 'Ubah kata kunci atau filter status untuk mencari kandidat.' : curatedProviders.length === 0
              ? 'Tambahkan provider China atau free tier favorit Anda dari daftar OpenCode Providers. Pilihan tersimpan otomatis.'
              : 'Ubah kata kunci pencarian untuk menemukan provider dalam kurasi.'}
          </p>
          {view === 'curated' && curatedProviders.length === 0 && (
            <button
              type="button"
              onClick={openPicker}
              disabled={providers.length === 0}
              className="btn-primary mt-4 inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Pilih dari Provider Tersedia
            </button>
          )}
        </div>
      ) : (
        <ProviderTable providers={visibleProviders} label="Daftar Free Chinese Provider"
          onEdit={onEdit} onDeleted={onDeleted} onOpenModels={onOpenModels}
          onStatusUpdated={onStatusUpdated} onMetaUpdated={onMetaUpdated}
          onUnauthorized={onUnauthorized} onToast={onToast}
          onRemoveFromCollection={view === 'curated' ? handleRemoveFromCollection : undefined}
          collectionLabel={view === 'curated' ? 'Free Chinese' : undefined} />
      )}

      <Modal
        open={pickerOpen}
        title="Pilih Provider untuk Kurasi"
        subtitle="Centang provider dari daftar OpenCode Providers"
        onClose={() => setPickerOpen(false)}
        size="xl"
        footer={
          <>
            <span className="mr-auto text-[11px] text-ink-muted">
              {pickerSelection.size} provider dipilih
            </span>
            <button
              type="button"
              onClick={() => setPickerOpen(false)}
              className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSavePicker}
              disabled={saving}
              className="btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              Simpan Kurasi
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <input
                type="text"
                value={pickerQuery}
                onChange={(event) => setPickerQuery(event.target.value)}
                placeholder="Cari provider berdasarkan nama, ID, atau Base URL"
                className="field pl-8"
                autoFocus
              />
            </div>
            <button
              type="button"
              onClick={applyQuickFilter}
              disabled={candidateCount === 0}
              className="btn-secondary inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-60"
              title="Pilih otomatis provider berlabel China atau free tier"
            >
              <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
              Pilih Cepat China/Free
            </button>
          </div>

          {pickerProviders.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-secondary">
              Tidak ada provider yang cocok dengan pencarian.
            </p>
          ) : (
            <ul className="space-y-1" aria-label="Daftar provider">
              {pickerProviders.map((provider) => {
                const checked = pickerSelection.has(provider.id);
                return (
                  <li key={provider.id}>
                    <button
                      type="button"
                      onClick={() => togglePickerItem(provider.id)}
                      aria-pressed={checked}
                      className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition ${
                        checked
                          ? 'border-amber bg-amber-soft'
                          : 'border-line hover:border-line-hover hover:bg-subtle'
                      }`}
                    >
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          checked ? 'border-amber bg-amber text-amber-ink' : 'border-line'
                        }`}
                        aria-hidden="true"
                      >
                        {checked && (
                          <svg viewBox="0 0 20 20" fill="currentColor" className="h-3 w-3">
                            <path
                              fillRule="evenodd"
                              d="M16.704 5.293a1 1 0 010 1.414l-7.5 7.5a1 1 0 01-1.414 0l-3.5-3.5a1 1 0 111.414-1.414l2.793 2.793 6.793-6.793a1 1 0 011.414 0z"
                              clipRule="evenodd"
                            />
                          </svg>
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-ink">
                          {provider.name}
                        </span>
                        <span className="block truncate font-mono text-[11px] text-ink-muted">
                          {provider.id}
                          {provider.baseURL ? ` · ${provider.baseURL}` : ''}
                        </span>
                      </span>
                      {isChineseOrFreeProvider(provider) && (
                        <span className="shrink-0 rounded-full bg-subtle px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
                          China/Free
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Modal>
    </div>
  );
};

export default FreeChinesePage;
