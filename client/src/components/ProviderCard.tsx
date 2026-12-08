import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Gauge,
  Globe,
  KeyRound,
  Layers,
  Loader2,
  Pencil,
  Save,
  Tag,
  Terminal,
  Trash2,
  X,
  AlertTriangle
} from 'lucide-react';
import type {
  NormalizedCreditInfo,
  NormalizedProvider,
  QuickMetaPatch,
  ToastVariant
} from '../types';
import {
  UnauthorizedError,
  copyToClipboard,
  deleteProvider,
  normalizeCreditInfo,
  revealProviderKey,
  updateProviderQuickMeta
} from '../lib/api';

interface ProviderCardProps {
  provider: NormalizedProvider;
  onEdit: (provider: NormalizedProvider) => void;
  onDeleted: (id: string) => void;
  onMetaUpdated: () => Promise<void> | void;
  onUnauthorized: () => void;
  onToast: (title: string, variant: ToastVariant, description?: string) => void;
}

const MODEL_PREVIEW_LIMIT = 6;

function formatAmount(value: number, currency?: string, unit?: string): string {
  const formatted = Number.isInteger(value)
    ? value.toLocaleString('en-US')
    : value.toLocaleString('en-US', { maximumFractionDigits: 4 });
  if (currency === '$' || currency?.toUpperCase() === 'USD') {
    return `$${formatted}`;
  }
  if (currency) {
    return `${currency} ${formatted}`;
  }
  if (unit) {
    return `${formatted} ${unit}`;
  }
  return formatted;
}

function getProgressTone(percent: number): string {
  if (percent >= 90) return 'bg-rose-500';
  if (percent >= 70) return 'bg-amber-400';
  return 'bg-cyan-400';
}

export const ProviderCard: React.FC<ProviderCardProps> = ({
  provider,
  onEdit,
  onDeleted,
  onMetaUpdated,
  onUnauthorized,
  onToast
}) => {
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [isKeyVisible, setIsKeyVisible] = useState(false);
  const [loadingKey, setLoadingKey] = useState(false);

  const [modelsExpanded, setModelsExpanded] = useState(false);

  // Quick edit credit/meta panel
  const [isEditingCredit, setIsEditingCredit] = useState(false);
  const [savingCredit, setSavingCredit] = useState(false);
  const [quickUsed, setQuickUsed] = useState(
    provider.meta.creditUsed !== undefined ? String(provider.meta.creditUsed) : ''
  );
  const [quickLimit, setQuickLimit] = useState(
    provider.meta.creditLimit !== undefined ? String(provider.meta.creditLimit) : ''
  );
  const [quickCurrency, setQuickCurrency] = useState(provider.meta.creditCurrency ?? '$');
  const [quickResetAt, setQuickResetAt] = useState(provider.meta.creditResetAt ?? '');
  const [quickNotes, setQuickNotes] = useState(provider.meta.notes ?? '');

  // Delete confirmation modal
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const markCopied = (key: string) => {
    setCopiedTarget(key);
    window.setTimeout(() => {
      setCopiedTarget((current) => (current === key ? null : current));
    }, 1800);
  };

  const handleCopy = async (text: string, targetKey: string, label: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      markCopied(targetKey);
      onToast(`${label} disalin`, 'success', text.length > 48 ? `${text.slice(0, 48)}...` : text);
    } else {
      onToast(`Gagal menyalin ${label}`, 'error');
    }
  };

  const handleToggleRevealKey = async () => {
    if (isKeyVisible) {
      setIsKeyVisible(false);
      return;
    }

    if (revealedKey !== null) {
      setIsKeyVisible(true);
      return;
    }

    setLoadingKey(true);
    try {
      const key = await revealProviderKey(provider.id);
      setRevealedKey(key);
      setIsKeyVisible(true);
      if (!key) {
        onToast('API key kosong', 'info', 'Provider ini belum memiliki API key tersimpan.');
      }
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast(
        'Gagal mengambil API key',
        'error',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat reveal key.'
      );
    } finally {
      setLoadingKey(false);
    }
  };

  const handleCopyApiKey = async () => {
    let keyToCopy = revealedKey;
    if (keyToCopy === null) {
      setLoadingKey(true);
      try {
        keyToCopy = await revealProviderKey(provider.id);
        setRevealedKey(keyToCopy);
      } catch (err) {
        if (err instanceof UnauthorizedError) {
          onUnauthorized();
          return;
        }
        onToast(
          'Gagal menyalin API key',
          'error',
          err instanceof Error ? err.message : 'Tidak dapat mengambil API key.'
        );
        return;
      } finally {
        setLoadingKey(false);
      }
    }

    if (!keyToCopy) {
      onToast('API key tidak tersedia', 'info', 'Belum ada API key yang tersimpan untuk provider ini.');
      return;
    }

    const ok = await copyToClipboard(keyToCopy);
    if (ok) {
      markCopied('apiKey');
      onToast('API Key disalin', 'success', `Key untuk ${provider.name} disalin ke clipboard.`);
    } else {
      onToast('Gagal menyalin API Key', 'error');
    }
  };

  const openQuickCreditEdit = () => {
    setQuickUsed(provider.meta.creditUsed !== undefined ? String(provider.meta.creditUsed) : '');
    setQuickLimit(provider.meta.creditLimit !== undefined ? String(provider.meta.creditLimit) : '');
    setQuickCurrency(provider.meta.creditCurrency ?? '$');
    setQuickResetAt(provider.meta.creditResetAt ?? '');
    setQuickNotes(provider.meta.notes ?? '');
    setIsEditingCredit(true);
  };

  const handleSaveQuickCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCredit(true);

    const parsedUsed = quickUsed.trim() === '' ? undefined : Number(quickUsed);
    const parsedLimit = quickLimit.trim() === '' ? undefined : Number(quickLimit);

    if (
      (parsedUsed !== undefined && Number.isNaN(parsedUsed)) ||
      (parsedLimit !== undefined && Number.isNaN(parsedLimit))
    ) {
      onToast('Input tidak valid', 'error', 'Nilai terpakai dan limit harus berupa angka.');
      setSavingCredit(false);
      return;
    }

    const patch: QuickMetaPatch = {
      creditUsed: parsedUsed,
      creditLimit: parsedLimit,
      creditCurrency: quickCurrency.trim() || undefined,
      creditResetAt: quickResetAt.trim() || undefined,
      notes: quickNotes.trim() || undefined
    };

    try {
      await updateProviderQuickMeta(provider, patch);
      setIsEditingCredit(false);
      onToast('Info kredit & catatan diperbarui', 'success', provider.name);
      await onMetaUpdated();
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast(
        'Gagal menyimpan catatan kredit',
        'error',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan.'
      );
    } finally {
      setSavingCredit(false);
    }
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      await deleteProvider(provider.id);
      setConfirmDeleteOpen(false);
      onToast('Provider dihapus', 'success', `${provider.name} berhasil dihapus.`);
      onDeleted(provider.id);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast(
        'Gagal menghapus provider',
        'error',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menghapus provider.'
      );
    } finally {
      setDeleting(false);
    }
  };

  const creditInfo: NormalizedCreditInfo | undefined = useMemo(() => {
    if (provider.status.credits) return provider.status.credits;
    return normalizeCreditInfo(provider.meta, 'manual');
  }, [provider.status.credits, provider.meta]);

  const manualNotes = provider.meta.notes;
  const activeModelsCount = useMemo(
    () => provider.models.filter((m) => !m.disabled).length,
    [provider.models]
  );
  const disabledModelsCount = provider.models.length - activeModelsCount;

  const hasMoreModels = provider.models.length > MODEL_PREVIEW_LIMIT;
  const visibleModels = modelsExpanded
    ? provider.models
    : provider.models.slice(0, MODEL_PREVIEW_LIMIT);

  const statusBadge = useMemo(() => {
    const { online, status, latencyMs } = provider.status;
    if (online === true) {
      return {
        label: 'Online',
        dotClass: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]',
        badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
        latency: latencyMs !== undefined ? `${Math.round(latencyMs)} ms` : undefined
      };
    }
    if (online === false || status === 'error' || status === 'inactive') {
      return {
        label: status === 'error' ? 'Error' : 'Offline',
        dotClass: 'bg-rose-400',
        badgeClass: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
        latency: latencyMs !== undefined ? `${Math.round(latencyMs)} ms` : undefined
      };
    }
    return {
      label: 'Unknown',
      dotClass: 'bg-slate-400',
      badgeClass: 'border-slate-700 bg-slate-800/80 text-slate-300',
      latency: latencyMs !== undefined ? `${Math.round(latencyMs)} ms` : undefined
    };
  }, [provider.status]);

  return (
    <>
      <article
        className={`group flex flex-col rounded-2xl border bg-slate-900/75 backdrop-blur-sm transition-all duration-200 hover:border-slate-700/90 hover:shadow-glow ${
          provider.active
            ? 'border-slate-800/90'
            : 'border-slate-800/50 opacity-80'
        }`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800/80 p-4 pb-3.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-base font-semibold tracking-tight text-slate-50">
                {provider.name}
              </h3>
              {!provider.active && (
                <span className="rounded-md border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
                  Nonaktif
                </span>
              )}
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] text-slate-400">{provider.id}</span>
              {provider.tags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  {provider.tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 rounded-md border border-cyan-500/20 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] font-medium text-cyan-300"
                    >
                      <Tag className="h-2.5 w-2.5" />
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <span
              title={
                provider.status.message ??
                (provider.status.checkedAt
                  ? `Terakhir dicek: ${new Date(provider.status.checkedAt).toLocaleString('id-ID')}`
                  : undefined)
              }
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${statusBadge.badgeClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${statusBadge.dotClass}`} />
              <span>{statusBadge.label}</span>
              {statusBadge.latency && (
                <span className="ml-0.5 font-mono text-[11px] opacity-85">
                  {statusBadge.latency}
                </span>
              )}
            </span>

            {provider.dashboardUrl && (
              <a
                href={provider.dashboardUrl}
                target="_blank"
                rel="noopener noreferrer"
                title={`Buka Dashboard (${provider.dashboardUrl})`}
                aria-label={`Buka Dashboard ${provider.name}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-800/70 text-slate-300 transition hover:border-cyan-500/50 hover:bg-cyan-500/10 hover:text-cyan-300"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex flex-1 flex-col gap-3.5 p-4">
          {/* Status message alert if error */}
          {provider.status.online === false && provider.status.message && (
            <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-200/90">
              {provider.status.message}
            </div>
          )}

          {/* Base URL */}
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2">
            <div className="mb-1 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                <Globe className="h-3 w-3 text-slate-500" />
                Base URL
              </span>
              {provider.baseURL && (
                <button
                  type="button"
                  onClick={() => handleCopy(provider.baseURL!, 'baseURL', 'Base URL')}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-400 transition hover:bg-slate-800 hover:text-cyan-300"
                  title="Salin Base URL"
                >
                  {copiedTarget === 'baseURL' ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
                      <span className="text-emerald-400">Disalin</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Salin</span>
                    </>
                  )}
                </button>
              )}
            </div>
            <p
              className="truncate font-mono text-xs text-slate-200"
              title={provider.baseURL ?? 'Belum diatur'}
            >
              {provider.baseURL ?? <span className="italic text-slate-500">Belum diatur</span>}
            </p>
          </div>

          {/* Env Var & API Key */}
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <KeyRound className="h-3 w-3 shrink-0 text-slate-500" />
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  API Key
                </span>
                {provider.envVarName && (
                  <span
                    title={`Environment Variable: ${provider.envVarName}`}
                    className="inline-flex max-w-[160px] items-center gap-1 truncate rounded border border-indigo-500/25 bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300"
                  >
                    <Terminal className="h-2.5 w-2.5 shrink-0" />
                    <span className="truncate">{provider.envVarName}</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleToggleRevealKey}
                  disabled={loadingKey}
                  title={isKeyVisible ? 'Sembunyikan API Key' : 'Tampilkan API Key'}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-400 transition hover:bg-slate-800 hover:text-slate-100 disabled:opacity-50"
                >
                  {loadingKey ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : isKeyVisible ? (
                    <EyeOff className="h-3 w-3" />
                  ) : (
                    <Eye className="h-3 w-3" />
                  )}
                  <span>{isKeyVisible ? 'Hide' : 'Show'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyApiKey}
                  disabled={loadingKey}
                  title="Salin API Key"
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-400 transition hover:bg-slate-800 hover:text-cyan-300 disabled:opacity-50"
                >
                  {copiedTarget === 'apiKey' ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
                      <span className="text-emerald-400">Disalin</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="truncate font-mono text-xs text-slate-200">
              {isKeyVisible ? (
                <span className="break-all text-cyan-200 select-all">
                  {revealedKey || <span className="italic text-slate-500">Tidak ada key</span>}
                </span>
              ) : (
                <span className="text-slate-400">
                  {provider.maskedApiKey ||
                    (provider.hasApiKey ? '••••••••••••••••••••' : 'Belum diatur')}
                </span>
              )}
            </div>
          </div>

          {/* Credit / Limit Panel */}
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2.5">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Gauge className="h-3.5 w-3.5 text-cyan-400" />
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  Kredit & Limit
                </span>
                {creditInfo && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      creditInfo.source === 'auto'
                        ? 'bg-emerald-500/10 text-emerald-300'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {creditInfo.source === 'auto' ? 'Auto' : 'Manual'}
                  </span>
                )}
              </div>

              {!isEditingCredit && (
                <button
                  type="button"
                  onClick={openQuickCreditEdit}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-400 transition hover:bg-slate-800 hover:text-cyan-300"
                  title="Edit cepat catatan / limit manual"
                >
                  <Pencil className="h-3 w-3" />
                  <span>Edit Cepat</span>
                </button>
              )}
            </div>

            {isEditingCredit ? (
              <form onSubmit={handleSaveQuickCredit} className="mt-2 space-y-2">
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-0.5 block text-[10px] text-slate-400">Terpakai</label>
                    <input
                      type="number"
                      step="any"
                      value={quickUsed}
                      onChange={(e) => setQuickUsed(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] text-slate-400">Limit</label>
                    <input
                      type="number"
                      step="any"
                      value={quickLimit}
                      onChange={(e) => setQuickLimit(e.target.value)}
                      placeholder="100"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] text-slate-400">Satuan</label>
                    <input
                      type="text"
                      value={quickCurrency}
                      onChange={(e) => setQuickCurrency(e.target.value)}
                      placeholder="$ / req"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 outline-none focus:border-cyan-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-0.5 block text-[10px] text-slate-400">
                    Reset / Kadaluarsa (opsional)
                  </label>
                  <input
                    type="text"
                    value={quickResetAt}
                    onChange={(e) => setQuickResetAt(e.target.value)}
                    placeholder="cth. Tiap tanggal 1 / 2026-12-31"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="mb-0.5 block text-[10px] text-slate-400">Catatan</label>
                  <input
                    type="text"
                    value={quickNotes}
                    onChange={(e) => setQuickNotes(e.target.value)}
                    placeholder="cth. Free tier 60 RPM, paket Pro"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>

                <div className="flex items-center justify-end gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsEditingCredit(false)}
                    disabled={savingCredit}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
                  >
                    <X className="h-3 w-3" />
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingCredit}
                    className="inline-flex items-center gap-1 rounded-lg bg-cyan-500 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60"
                  >
                    {savingCredit ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Save className="h-3 w-3" />
                    )}
                    Simpan
                  </button>
                </div>
              </form>
            ) : creditInfo ? (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-1 text-xs">
                  <div className="font-mono text-slate-100">
                    {creditInfo.unlimited ? (
                      <span className="text-emerald-300">Unlimited</span>
                    ) : creditInfo.remaining !== undefined && creditInfo.limit === undefined ? (
                      <span>
                        Sisa:{' '}
                        <strong className="text-cyan-300">
                          {formatAmount(creditInfo.remaining, creditInfo.currency, creditInfo.unit)}
                        </strong>
                      </span>
                    ) : creditInfo.used !== undefined && creditInfo.limit !== undefined ? (
                      <span>
                        <strong className="text-slate-100">
                          {formatAmount(creditInfo.used, creditInfo.currency, creditInfo.unit)}
                        </strong>{' '}
                        <span className="text-slate-400">
                          / {formatAmount(creditInfo.limit, creditInfo.currency, creditInfo.unit)}
                        </span>
                      </span>
                    ) : creditInfo.remaining !== undefined && creditInfo.limit !== undefined ? (
                      <span>
                        Sisa{' '}
                        <strong className="text-cyan-300">
                          {formatAmount(creditInfo.remaining, creditInfo.currency, creditInfo.unit)}
                        </strong>{' '}
                        <span className="text-slate-400">
                          / {formatAmount(creditInfo.limit, creditInfo.currency, creditInfo.unit)}
                        </span>
                      </span>
                    ) : creditInfo.label ? (
                      <span className="text-slate-200">{creditInfo.label}</span>
                    ) : null}
                  </div>

                  {creditInfo.percentUsed !== undefined && (
                    <span className="font-mono text-[11px] text-slate-400">
                      {Math.round(creditInfo.percentUsed)}%
                    </span>
                  )}
                </div>

                {creditInfo.percentUsed !== undefined && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${getProgressTone(creditInfo.percentUsed)}`}
                      style={{ width: `${Math.min(100, Math.max(0, creditInfo.percentUsed))}%` }}
                    />
                  </div>
                )}

                {(creditInfo.label || creditInfo.resetAt || creditInfo.note || manualNotes) && (
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-400">
                    <span className="truncate">
                      {creditInfo.note ?? manualNotes ?? creditInfo.label}
                    </span>
                    {creditInfo.resetAt && (
                      <span className="shrink-0 font-mono text-[10px] text-slate-500">
                        Reset: {creditInfo.resetAt}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs italic text-slate-500">
                Belum ada info kuota otomatis atau catatan manual.
              </p>
            )}
          </div>

          {/* Models List */}
          <div className="flex flex-1 flex-col">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-slate-400" />
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  Model ({activeModelsCount}/{provider.models.length})
                </span>
                {disabledModelsCount > 0 && (
                  <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300/90">
                    {disabledModelsCount} disabled
                  </span>
                )}
              </div>
            </div>

            {provider.models.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 px-3 py-4 text-center text-xs text-slate-500">
                Belum ada model terdaftar.
              </div>
            ) : (
              <div className="space-y-1.5">
                {visibleModels.map((model) => {
                  const copyKey = `model:${model.key}`;
                  const isCopied = copiedTarget === copyKey;
                  return (
                    <div
                      key={model.key}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 transition ${
                        model.disabled
                          ? 'border-dashed border-slate-800 bg-slate-950/30 opacity-60'
                          : 'border-slate-800/80 bg-slate-950/70 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span
                          title={model.disabled ? 'Model dinonaktifkan' : 'Model aktif'}
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            model.disabled ? 'bg-slate-600' : 'bg-cyan-400'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`truncate text-xs font-medium ${
                                model.disabled
                                  ? 'line-through text-slate-400'
                                  : 'text-slate-100'
                              }`}
                              title={model.name}
                            >
                              {model.name}
                            </span>
                            {model.disabled && (
                              <span className="shrink-0 rounded border border-amber-500/30 bg-amber-500/10 px-1 py-0.2 text-[9px] font-semibold uppercase tracking-wider text-amber-300">
                                Disabled
                              </span>
                            )}
                          </div>
                          <p
                            className="truncate font-mono text-[11px] text-slate-400"
                            title={`Model ID: ${model.modelID}${model.key !== model.modelID ? ` (key: ${model.key})` : ''}`}
                          >
                            {model.modelID}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleCopy(model.modelID, copyKey, 'Model ID')}
                        title={`Salin Model ID (${model.modelID})`}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 transition hover:border-cyan-500/40 hover:text-cyan-300"
                      >
                        {isCopied ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span className="hidden sm:inline">{isCopied ? 'OK' : 'ID'}</span>
                      </button>
                    </div>
                  );
                })}

                {hasMoreModels && (
                  <button
                    type="button"
                    onClick={() => setModelsExpanded((prev) => !prev)}
                    className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-800/80 bg-slate-900/70 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-700 hover:bg-slate-800 hover:text-cyan-300"
                  >
                    {modelsExpanded ? (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" />
                        Ringkas daftar model
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-3.5 w-3.5" />
                        Tampilkan semua ({provider.models.length - MODEL_PREVIEW_LIMIT} lainnya)
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-800/80 bg-slate-900/50 px-4 py-2.5 rounded-b-2xl">
          <span className="text-[11px] text-slate-500">
            {provider.status.checkedAt
              ? `Cek: ${new Date(provider.status.checkedAt).toLocaleTimeString('id-ID', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit'
                })}`
              : 'Belum dicek'}
          </span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onEdit(provider)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-800/70 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500/40 hover:bg-cyan-500/10 hover:text-cyan-200"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/25 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-300 transition hover:border-rose-500/50 hover:bg-rose-500/20 hover:text-rose-200"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Hapus
            </button>
          </div>
        </div>
      </article>

      {/* Delete Confirmation Dialog */}
      {confirmDeleteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={`delete-dialog-${provider.id}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400 ring-1 ring-rose-500/30">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h4
                  id={`delete-dialog-${provider.id}`}
                  className="text-base font-semibold text-slate-100"
                >
                  Hapus Provider?
                </h4>
                <p className="mt-1 text-sm text-slate-400">
                  Anda yakin ingin menghapus provider{' '}
                  <strong className="text-slate-100">{provider.name}</strong> (
                  <code className="font-mono text-xs text-rose-300">{provider.id}</code>)? Tindakan
                  ini akan menghapus konfigurasi provider beserta {provider.models.length} modelnya.
                </p>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                disabled={deleting}
                className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-slate-800 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-400 disabled:opacity-60"
              >
                {deleting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Menghapus...
                  </>
                ) : (
                  <>
                    <Trash2 className="h-3.5 w-3.5" />
                    Ya, Hapus
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
