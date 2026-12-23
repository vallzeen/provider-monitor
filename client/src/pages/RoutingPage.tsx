import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  CheckCircle2,
  GitBranch,
  Loader2,
  Plus,
  Save,
  Target,
  Trash2,
  XCircle
} from 'lucide-react';
import type {
  RoutingNode,
  RoutingTestResponse,
  ToastVariant
} from '../types';
import {
  UnauthorizedError,
  applyRoutingDefault,
  fetchRouting,
  saveRouting,
  testRoutingChain,
  type RoutingResponse
} from '../lib/api';
import { formatLatency } from '../lib/format';

interface RoutingPageProps {
  onUnauthorized: () => void;
  onToast: (title: string, variant: ToastVariant, description?: string) => void;
}

interface ModelOption {
  providerId: string;
  providerName: string;
  modelKey: string;
  source: 'opencode' | 'gemini';
}

const TRIGGER_STATUSES = [
  { value: 429, label: '429 Rate Limit' },
  { value: 503, label: '503 Unavailable' },
  { value: 500, label: '500 Server Error' },
  { value: 504, label: '504 Gateway Timeout' }
];

const SLOT_LABEL = ['Primary', 'Fallback 1', 'Fallback 2'];

export const RoutingPage: React.FC<RoutingPageProps> = ({ onUnauthorized, onToast }) => {
  const [data, setData] = useState<RoutingResponse | null>(null);
  const [chain, setChain] = useState<RoutingNode[]>([]);
  const [triggerStatuses, setTriggerStatuses] = useState<number[]>([429, 503]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<RoutingTestResponse | null>(null);
  const [applying, setApplying] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadRouting = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetchRouting();
      setData(response);
      setChain(response.routing.chain.length > 0 ? response.routing.chain : []);
      setTriggerStatuses(
        response.routing.triggerStatuses.length > 0 ? response.routing.triggerStatuses : [429, 503]
      );
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      setLoadError(error instanceof Error ? error.message : 'Gagal memuat routing.');
    } finally {
      setLoading(false);
    }
  }, [onUnauthorized]);

  useEffect(() => {
    void loadRouting();
  }, [loadRouting]);

  const allTargets: ModelOption[] = useMemo(
    () => [...(data?.targets.opencode ?? []), ...(data?.targets.gemini ?? [])],
    [data]
  );

  const providerGroups = useMemo(() => {
    const groups = new Map<string, { providerId: string; providerName: string; source: 'opencode' | 'gemini'; models: string[] }>();
    for (const target of allTargets) {
      const existing = groups.get(target.providerId);
      if (existing) {
        if (!existing.models.includes(target.modelKey)) existing.models.push(target.modelKey);
        continue;
      }
      groups.set(target.providerId, {
        providerId: target.providerId,
        providerName: target.providerName,
        source: target.source,
        models: [target.modelKey]
      });
    }
    return Array.from(groups.values()).sort((a, b) => a.providerName.localeCompare(b.providerName));
  }, [allTargets]);

  const updateNode = (index: number, patch: Partial<RoutingNode>) => {
    setChain((prev) =>
      prev.map((node, nodeIndex) => {
        if (nodeIndex !== index) return node;
        return { ...node, ...patch };
      })
    );
  };

  const handleProviderChange = (index: number, providerId: string) => {
    const group = providerGroups.find((item) => item.providerId === providerId);
    if (!group) {
      updateNode(index, { providerId: '', providerName: '', modelKey: '' });
      return;
    }
    updateNode(index, {
      providerId,
      providerName: group.providerName,
      modelKey: group.models[0] ?? ''
    });
  };

  const addNode = () => {
    if (chain.length >= 3) return;
    const first = providerGroups[0];
    if (!first) {
      onToast('Belum ada target model', 'info', 'Tambahkan provider atau akun Gemini terlebih dahulu.');
      return;
    }
    setChain((prev) => [
      ...prev,
      { providerId: first.providerId, providerName: first.providerName, modelKey: first.models[0] ?? '' }
    ]);
  };

  const removeNode = (index: number) => {
    setChain((prev) => prev.filter((_, nodeIndex) => nodeIndex !== index));
  };

  const toggleStatus = (status: number) => {
    setTriggerStatuses((prev) =>
      prev.includes(status) ? prev.filter((item) => item !== status) : [...prev, status]
    );
  };

  const handleSave = async () => {
    const cleaned = chain
      .filter((node) => node.providerId && node.modelKey)
      .map((node) => ({
        providerId: node.providerId,
        providerName: node.providerName,
        modelKey: node.modelKey
      }));
    if (cleaned.length === 0) {
      onToast('Rantai routing kosong', 'error', 'Isi minimal satu primary model terlebih dahulu.');
      return;
    }
    setSaving(true);
    try {
      await saveRouting({ chain: cleaned, triggerStatuses });
      await loadRouting();
      onToast(
        'Routing disimpan',
        'success',
        `${cleaned.length} model dalam rantai fallback · trigger ${triggerStatuses.join(', ') || 'tidak ada'}.`
      );
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Gagal menyimpan routing', 'error', error instanceof Error ? error.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleApplyDefault = async () => {
    const primary = chain[0];
    if (!primary?.providerId || !primary.modelKey) {
      onToast('Primary belum dipilih', 'error', 'Pilih model primary sebelum menerapkan default.');
      return;
    }
    setApplying(true);
    try {
      await applyRoutingDefault(primary);
      await loadRouting();
      onToast(
        'Default model diterapkan',
        'success',
        `opencode.json sekarang memakai ${primary.providerId}/${primary.modelKey}. Backup otomatis dibuat.`
      );
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Gagal menerapkan default', 'error', error instanceof Error ? error.message : undefined);
    } finally {
      setApplying(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await testRoutingChain();
      setTestResult(result);
      if (result.winner) {
        onToast(
          'Rantai routing merespons',
          'success',
          `${result.winner.providerName} · ${result.winner.modelKey} menjadi model pertama yang berhasil.`
        );
      } else {
        onToast('Semua model gagal', 'error', 'Tidak ada model dalam rantai yang merespons.');
      }
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Uji routing gagal', 'error', error instanceof Error ? error.message : undefined);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="label-caps">Ketersediaan Model</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Routing &amp; Fallbacks</h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-secondary">
            Susun rantai model primary dan fallback. Jika status pemicu muncul, permintaan berpindah ke model berikutnya.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing || chain.length === 0}
            className="btn-secondary inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-60"
          >
            {testing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {testing ? 'Menguji rantai...' : 'Uji Rantai'}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="btn-primary inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {saving ? 'Menyimpan...' : 'Simpan Routing'}
          </button>
        </div>
      </div>

      {loadError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-300">
          {loadError}
          <button
            type="button"
            onClick={() => void loadRouting()}
            className="btn-secondary ml-3 rounded-md px-2 py-1 text-[11px] font-semibold"
          >
            Coba Lagi
          </button>
        </div>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,0.63fr)_minmax(0,0.37fr)]">
        <section className="card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-ink">Rantai Model</h2>
              <p className="mt-0.5 text-[11px] text-ink-secondary">
                Urutan dari primary ke fallback terakhir. Maksimal 3 model.
              </p>
            </div>
            {chain.length < 3 && (
              <button
                type="button"
                onClick={addNode}
                className="btn-ghost inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                Tambah Fallback
              </button>
            )}
          </div>

          {loading && chain.length === 0 ? (
            <div className="mt-4 space-y-3">
              {[1, 2].map((n) => (
                <div key={n} className="h-24 animate-pulse rounded-xl border border-line bg-canvas" />
              ))}
            </div>
          ) : chain.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-line bg-canvas px-4 py-8 text-center">
              <p className="text-sm font-semibold text-ink">Belum ada rantai routing</p>
              <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
                Tambahkan model primary untuk mulai mengatur fallback 429 dan 503.
              </p>
              <button
                type="button"
                onClick={addNode}
                className="btn-primary mt-3 inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Tambah Model Primary
              </button>
            </div>
          ) : (
            <ol className="mt-4 space-y-2">
              {chain.map((node, index) => {
                const group = providerGroups.find((item) => item.providerId === node.providerId);
                return (
                  <li key={`${node.providerId}-${index}`}>
                    <div className="rounded-xl border border-line bg-canvas p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${
                              index === 0
                                ? 'bg-amber text-amber-ink'
                                : 'bg-subtle text-ink-secondary'
                            }`}
                          >
                            {index === 0 && <Target className="h-3 w-3" aria-hidden="true" />}
                            {SLOT_LABEL[index] ?? `Fallback ${index}`}
                          </span>
                          {index === 0 && (
                            <span className="text-[11px] text-ink-secondary">Model utama</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeNode(index)}
                          className="icon-btn hover:bg-rose-500/10 hover:text-rose-500"
                          title="Hapus dari rantai"
                          aria-label={`Hapus ${SLOT_LABEL[index] ?? 'node'}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <label className="block">
                          <span className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
                            Provider / Akun
                          </span>
                          <select
                            value={node.providerId}
                            onChange={(event) => handleProviderChange(index, event.target.value)}
                            className="field mt-1"
                          >
                            <option value="">Pilih provider</option>
                            {providerGroups.map((item) => (
                              <option key={item.providerId} value={item.providerId}>
                                {item.providerName} ({item.source === 'gemini' ? 'Gemini' : 'OpenCode'})
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          <span className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
                            Model
                          </span>
                          <select
                            value={node.modelKey}
                            onChange={(event) => updateNode(index, { modelKey: event.target.value })}
                            className="field mt-1"
                            disabled={!group}
                          >
                            <option value="">Pilih model</option>
                            {(group?.models ?? []).map((modelKey) => (
                              <option key={modelKey} value={modelKey}>
                                {modelKey}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </div>
                    {index < chain.length - 1 && (
                      <div className="flex justify-center py-1 text-ink-muted" aria-hidden="true">
                        <ArrowDown className="h-3.5 w-3.5" />
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </section>
        <div className="min-w-0 space-y-4">
          <section className="card p-4">
            <h2 className="text-sm font-semibold text-ink">Terapkan ke opencode.json</h2>
            <p className="mt-0.5 text-[11px] text-ink-secondary">
              Menulis model primary sebagai default OpenCode. File lama dicadangkan otomatis.
            </p>
            <div className="mt-3 rounded-lg border border-line bg-canvas px-3 py-2.5">
              <p className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
                Default saat ini
              </p>
              <p className="mt-0.5 truncate font-mono text-xs text-ink">
                {data?.routing.appliedDefault ?? 'belum diatur dari dashboard'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleApplyDefault}
              disabled={applying || chain.length === 0}
              className="btn-amber mt-3 inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-60"
            >
              {applying ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Jadikan Model Default
            </button>
            <p className="mt-2 text-xs leading-relaxed text-ink-muted">
              Hanya tombol ini yang mengubah <code className="font-mono">opencode.json</code> global. Simpan Routing tidak menulis ke file tersebut.
            </p>
          </section>
          <section className="card p-4">
            <h2 className="text-base font-semibold text-ink">Urutan eksekusi</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-ink-secondary">
              <li>Coba model utama.</li>
              <li>Jika status HTTP cocok, coba fallback berikutnya.</li>
              <li>Berhenti saat berhasil atau seluruh model gagal.</li>
            </ol>
          </section>
        </div>
      </div>

      <section className="card p-4">
        <h2 className="text-sm font-semibold text-ink">Status Pemicu Fallback</h2>
        <p className="mt-0.5 text-[11px] text-ink-secondary">
          Fallback dijalankan bila model sebelumnya mengembalikan status berikut.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {TRIGGER_STATUSES.map((status) => {
            const active = triggerStatuses.includes(status.value);
            return (
              <button
                key={status.value}
                type="button"
                onClick={() => toggleStatus(status.value)}
                aria-pressed={active}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border-amber bg-amber-soft text-amber-600 dark:text-amber-400'
                    : 'border-line bg-surface text-ink-secondary hover:border-line-hover hover:text-ink'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    active ? 'bg-amber-500' : 'bg-ink-muted'
                  }`}
                  aria-hidden="true"
                />
                {status.label}
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-ink-muted">
          Pengaturan ini disimpan di <code className="font-mono">data/routing.json</code> milik monitor.
        </p>
      </section>

      {testResult && (
        <section className="card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">Hasil Uji Rantai</h2>
            {testResult.winner ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: 'var(--status-online-text)' }}>
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                {testResult.winner.providerName} · {testResult.winner.modelKey}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: 'var(--status-offline-text)' }}>
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Tidak ada model berhasil
              </span>
            )}
          </div>
          <ul className="mt-3 space-y-2">
            {testResult.results.map((result, index) => (
              <li
                key={`${result.providerId}-${result.modelKey}-${index}`}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-line px-3 py-2"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-subtle font-mono text-[11px] font-semibold text-ink-secondary">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-ink">
                    {result.providerName}{' '}
                    <span className="font-mono text-[11px] text-ink-secondary">{result.modelKey}</span>
                  </p>
                  <p className="truncate text-[11px] text-ink-secondary">{result.message}</p>
                </div>
                {result.statusCode !== undefined && (
                  <span className="font-mono text-[11px] text-ink-secondary">HTTP {result.statusCode}</span>
                )}
                <span className="font-mono text-[11px] text-ink-secondary">
                  {formatLatency(result.latencyMs)}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    result.success ? 'badge-online' : 'badge-offline'
                  }`}
                >
                  {result.success ? 'Berhasil' : 'Gagal'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
