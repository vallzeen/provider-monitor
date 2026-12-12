import React, { useState } from 'react';
import {
  ArrowUpRight,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  Pencil,
  Plug,
  Trash2,
  Wallet
} from 'lucide-react';
import type {
  NormalizedProvider,
  NormalizedStatus,
  ProviderStatusInfo,
  ToastVariant
} from '../types';
import {
  UnauthorizedError,
  copyToClipboard,
  deleteProvider,
  normalizeStatus,
  revealProviderKey,
  testProviderConnection,
  updateProviderQuickMeta
} from '../lib/api';
import { formatLatency, providerStatus } from '../lib/format';
import { StatusBadge } from './StatusBadge';
import { CopyButton } from './CopyButton';
import { Modal } from './Modal';
import { ConfirmDialog } from './ConfirmDialog';

interface ProviderCardProps {
  provider: NormalizedProvider;
  onEdit: (provider: NormalizedProvider) => void;
  onDeleted: (id: string) => void;
  onOpenModels: (provider: NormalizedProvider) => void;
  onStatusUpdated?: (providerId: string, status: ProviderStatusInfo) => void;
  onMetaUpdated: () => Promise<void> | void;
  onUnauthorized: () => void;
  onToast: (title: string, variant: ToastVariant, description?: string) => void;
}

function formatMoney(value?: number, currency?: string): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return '-';
  const formatted = Number.isInteger(value)
    ? value.toLocaleString('en-US')
    : value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  const unit = currency?.trim();
  if (!unit) return formatted;
  if (unit === '$' || unit.toUpperCase() === 'USD') return `$${formatted}`;
  return `${unit} ${formatted}`;
}

export const ProviderCard: React.FC<ProviderCardProps> = ({
  provider,
  onEdit,
  onDeleted,
  onOpenModels,
  onStatusUpdated,
  onMetaUpdated,
  onUnauthorized,
  onToast
}) => {
  const [testing, setTesting] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [creditOpen, setCreditOpen] = useState(false);
  const [savingCredit, setSavingCredit] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [creditUsed, setCreditUsed] = useState(
    provider.meta.creditUsed !== undefined ? String(provider.meta.creditUsed) : ''
  );
  const [creditLimit, setCreditLimit] = useState(
    provider.meta.creditLimit !== undefined ? String(provider.meta.creditLimit) : ''
  );
  const [creditCurrency, setCreditCurrency] = useState(
    provider.meta.creditCurrency ?? provider.meta.currency ?? ''
  );
  const [creditResetAt, setCreditResetAt] = useState(provider.meta.creditResetAt ?? '');
  const [creditNote, setCreditNote] = useState(provider.meta.notes ?? '');

  const status = provider.status;
  const tone = providerStatus(status?.online, status?.errorMessage ?? status?.message);
  const activeModels = provider.models.filter((model) => !model.disabled).length;

  const handleTest = async () => {
    setTesting(true);
    try {
      const result = await testProviderConnection({
        providerId: provider.id,
        baseURL: provider.baseURL
      });
      const checkedAt = new Date().toISOString();
      const nextStatus: ProviderStatusInfo = result.updatedStatus
        ? {
            ...result.updatedStatus,
            providerId: result.updatedStatus.providerId ?? provider.id,
            checkedAt: result.updatedStatus.checkedAt ?? result.updatedStatus.lastChecked ?? checkedAt,
            lastChecked: result.updatedStatus.lastChecked ?? result.updatedStatus.checkedAt ?? checkedAt
          }
        : {
            providerId: provider.id,
            status: result.success ? 'active' : 'inactive',
            online: result.success,
            latencyMs: result.latencyMs,
            checkedAt,
            lastChecked: checkedAt,
            message: result.success ? undefined : result.message,
            errorMessage: result.success ? undefined : result.message,
            quotaSource: result.quotaSource,
            remainingCredits: result.remainingCredits,
            totalCredits: result.totalCredits,
            usedCredits: result.usedCredits,
            creditUnit: result.creditUnit,
            rateLimitRemaining: result.rateLimitRemaining,
            quota: result.quota
          };
      const normalized: NormalizedStatus | undefined = normalizeStatus(nextStatus, provider.id) ?? undefined;
      if (normalized) {
        onStatusUpdated?.(provider.id, {
          ...nextStatus,
          online: normalized.online ?? undefined
        });
      }
      onToast(
        result.success ? 'Koneksi berhasil' : 'Koneksi gagal',
        result.success ? 'success' : 'error',
        `${provider.name} merespons dalam ${formatLatency(result.latencyMs)}.`
      );
      await onMetaUpdated();
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      const message =
        error instanceof Error ? error.message : 'Gagal menguji koneksi provider.';
      const checkedAt = new Date().toISOString();
      onStatusUpdated?.(provider.id, {
        providerId: provider.id,
        status: 'inactive',
        online: false,
        latencyMs: 0,
        checkedAt,
        lastChecked: checkedAt,
        message,
        errorMessage: message
      });
      onToast('Koneksi gagal', 'error', message);
    } finally {
      setTesting(false);
    }
  };

  const handleToggleReveal = async () => {
    if (revealedKey) {
      setRevealedKey(null);
      return;
    }
    setRevealing(true);
    try {
      const key = await revealProviderKey(provider.id);
      if (!key) {
        onToast('API key tidak tersedia', 'info', 'Provider ini memakai env var tanpa nilai tersimpan.');
        return;
      }
      setRevealedKey(key);
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Gagal membuka API key', 'error', error instanceof Error ? error.message : undefined);
    } finally {
      setRevealing(false);
    }
  };

  const handleCopyKey = async () => {
    try {
      const key = revealedKey ?? (await revealProviderKey(provider.id));
      if (!key) {
        onToast('API key tidak tersedia', 'info');
        return;
      }
      const ok = await copyToClipboard(key);
      onToast(ok ? 'API key disalin' : 'Gagal menyalin', ok ? 'success' : 'error');
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Gagal menyalin API key', 'error', error instanceof Error ? error.message : undefined);
    }
  };

  const handleSaveCredit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSavingCredit(true);
    try {
      await updateProviderQuickMeta(provider, {
        creditUsed: creditUsed.trim() === '' ? undefined : Number(creditUsed),
        creditLimit: creditLimit.trim() === '' ? undefined : Number(creditLimit),
        creditCurrency: creditCurrency.trim() || undefined,
        creditResetAt: creditResetAt.trim() || undefined,
        notes: creditNote.trim() || undefined
      });
      setCreditOpen(false);
      onToast('Kuota manual disimpan', 'success', `Catatan kuota ${provider.name} diperbarui.`);
      await onMetaUpdated();
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Gagal menyimpan kuota', 'error', error instanceof Error ? error.message : undefined);
    } finally {
      setSavingCredit(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteProvider(provider.id);
      setDeleteOpen(false);
      onToast('Provider dihapus', 'info', `${provider.name} dikeluarkan dari konfigurasi.`);
      onDeleted(provider.id);
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Gagal menghapus provider', 'error', error instanceof Error ? error.message : undefined);
    } finally {
      setDeleting(false);
    }
  };

  const autoCredits = status?.credits;
  const hasAutoCredit = autoCredits && autoCredits.source === 'auto';
  const manualUsed = provider.meta.creditUsed;
  const manualLimit = provider.meta.creditLimit;

  const creditSummary = hasAutoCredit
    ? autoCredits?.unlimited
      ? 'Tanpa batas'
      : `${formatMoney(autoCredits?.used, autoCredits?.currency ?? autoCredits?.unit)} / ${formatMoney(
          autoCredits?.limit,
          autoCredits?.currency ?? autoCredits?.unit
        )}`
    : manualUsed !== undefined || manualLimit !== undefined
      ? `${formatMoney(manualUsed, provider.meta.creditCurrency ?? provider.meta.currency)} / ${formatMoney(
          manualLimit,
          provider.meta.creditCurrency ?? provider.meta.currency
        )}`
      : 'Belum diatur';

  return (
    <>
      <article className="card flex h-full flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-ink" title={provider.name}>
              {provider.name}
            </h3>
            <p className="mt-0.5 truncate font-mono text-[11px] text-ink-secondary">
              {provider.id}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onEdit(provider)}
              className="icon-btn"
              title="Edit provider"
              aria-label={`Edit ${provider.name}`}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setDeleteOpen(true)}
              className="icon-btn hover:bg-rose-500/10 hover:text-rose-500"
              title="Hapus provider"
              aria-label={`Hapus ${provider.name}`}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <StatusBadge label={tone.label} tone={tone.tone} />
          <span className="font-mono text-[11px] text-ink-secondary">
            {tone.tone === 'online' ? formatLatency(status?.latencyMs) : '-'}
          </span>
        </div>

        <div className="mt-3 space-y-2 border-t border-line pt-3">
          <div className="flex items-center gap-2">
            <Link2 className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
            <span
              className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-secondary"
              title={provider.baseURL ?? 'Base URL belum diatur'}
            >
              {provider.baseURL || 'Base URL belum diatur'}
            </span>
            <CopyButton value={provider.baseURL ?? ''} disabled={!provider.baseURL} title="Salin Base URL" />
            <button
              type="button"
              onClick={handleTest}
              disabled={testing}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] font-medium text-ink-secondary transition hover:border-amber hover:text-ink disabled:opacity-60"
              title="Uji koneksi provider"
            >
              {testing ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <Plug className="h-3 w-3" aria-hidden="true" />
              )}
              Test
            </button>
          </div>

          <div className="flex items-center gap-2">
            <KeyRound className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
            <span className="badge-env min-w-0 truncate rounded px-1.5 py-0.5 font-mono text-[10px] font-medium">
              {provider.envVarName || (provider.hasApiKey ? 'API Key tersimpan' : 'Belum ada API key')}
            </span>
            <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-ink-muted">
              {revealedKey ?? provider.maskedApiKey ?? '••••••••'}
            </span>
            <button
              type="button"
              onClick={handleToggleReveal}
              disabled={revealing || !provider.hasApiKey}
              className="shrink-0 text-[10px] font-medium text-ink-secondary transition hover:text-ink disabled:opacity-50"
            >
              {revealedKey ? 'Hide' : 'Show'}
            </button>
            <button
              type="button"
              onClick={handleCopyKey}
              disabled={!provider.hasApiKey}
              className="icon-btn disabled:opacity-50"
              title="Salin API key"
              aria-label="Salin API key"
            >
              <Copy className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <Wallet className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-secondary">
              {creditSummary}
            </span>
            <button
              type="button"
              onClick={() => setCreditOpen(true)}
              className="shrink-0 rounded-md border border-line px-2 py-1 text-[10px] font-medium text-ink-secondary transition hover:border-amber hover:text-ink"
            >
              Atur Manual
            </button>
          </div>
        </div>

        <div className="mt-auto flex items-center justify-between gap-2 pt-3">
          <span className="text-[11px] text-ink-secondary">
            Model:{' '}
            <strong className="font-mono text-ink">{activeModels}</strong> aktif /{' '}
            <span className="font-mono">{provider.models.length}</span> total
          </span>
          <button
            type="button"
            onClick={() => onOpenModels(provider)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink-secondary transition hover:text-amber-500"
          >
            Lihat Model
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </article>

      <Modal
        open={creditOpen}
        title="Atur Kuota Manual"
        subtitle={provider.name}
        onClose={() => setCreditOpen(false)}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreditOpen(false)}
              className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              form={`credit-form-${provider.id}`}
              disabled={savingCredit}
              className="btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
            >
              {savingCredit && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              Simpan
            </button>
          </>
        }
      >
        <form id={`credit-form-${provider.id}`} onSubmit={handleSaveCredit} className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="label-caps">Terpakai</span>
            <input
              type="number"
              step="any"
              min="0"
              value={creditUsed}
              onChange={(event) => setCreditUsed(event.target.value)}
              className="field mt-1.5"
              placeholder="0"
            />
          </label>
          <label className="block">
            <span className="label-caps">Limit</span>
            <input
              type="number"
              step="any"
              min="0"
              value={creditLimit}
              onChange={(event) => setCreditLimit(event.target.value)}
              className="field mt-1.5"
              placeholder="0"
            />
          </label>
          <label className="block">
            <span className="label-caps">Mata uang / unit</span>
            <input
              type="text"
              value={creditCurrency}
              onChange={(event) => setCreditCurrency(event.target.value)}
              className="field mt-1.5"
              placeholder="USD"
            />
          </label>
          <label className="block">
            <span className="label-caps">Reset berikutnya</span>
            <input
              type="date"
              value={creditResetAt ? creditResetAt.slice(0, 10) : ''}
              onChange={(event) => setCreditResetAt(event.target.value)}
              className="field mt-1.5"
            />
          </label>
          <label className="col-span-2 block">
            <span className="label-caps">Catatan</span>
            <textarea
              value={creditNote}
              onChange={(event) => setCreditNote(event.target.value)}
              rows={2}
              className="field mt-1.5 resize-y"
              placeholder="Catatan kuota atau langganan manual"
            />
          </label>
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteOpen}
        title="Hapus provider?"
        description={`Provider ${provider.name} akan dihapus dari opencode.json. Tindakan ini tidak dapat dibatalkan.`}
        confirmLabel="Hapus Provider"
        busy={deleting}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={handleDelete}
      />
    </>
  );
};

export default ProviderCard;
