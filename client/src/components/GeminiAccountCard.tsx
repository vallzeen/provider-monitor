import React, { useState } from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2
} from 'lucide-react';
import type { GeminiAccountViewModel, ToastVariant } from '../types';
import {
  UnauthorizedError,
  copyToClipboard,
  deleteGeminiAccount,
  refreshGeminiAccount,
  revealGeminiAccountToken
} from '../lib/api';
import { formatLatency, providerStatus } from '../lib/format';
import { StatusBadge } from './StatusBadge';
import { CopyButton } from './CopyButton';
import { ConfirmDialog } from './ConfirmDialog';

interface GeminiAccountCardProps {
  account: GeminiAccountViewModel;
  onEdit: (account: GeminiAccountViewModel) => void;
  onDeleted: (id: string) => void;
  onOpenModels: (account: GeminiAccountViewModel) => void;
  onRefreshed?: (account: GeminiAccountViewModel) => void;
  onUnauthorized: () => void;
  onToast: (title: string, variant: ToastVariant, description?: string) => void;
}

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';

function quotaLabel(account: GeminiAccountViewModel): string {
  const summary = account.status?.quotaSummary?.gemini;
  const parts: string[] = [];
  if (summary?.fiveHour?.remainingPercent !== undefined) {
    parts.push(`5 jam ${Math.round(summary.fiveHour.remainingPercent)}%`);
  }
  if (summary?.weekly?.remainingPercent !== undefined) {
    parts.push(`minggu ${Math.round(summary.weekly.remainingPercent)}%`);
  }
  if (parts.length > 0) return parts.join(' · ');
  const buckets = account.status?.buckets?.length ?? 0;
  if (buckets > 0) return `${buckets} bucket kuota`;
  return 'Belum tersedia';
}

export const GeminiAccountCard: React.FC<GeminiAccountCardProps> = ({
  account,
  onEdit,
  onDeleted,
  onOpenModels,
  onRefreshed,
  onUnauthorized,
  onToast
}) => {
  const [refreshing, setRefreshing] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const status = account.status;
  const tone = providerStatus(status?.online, status?.errorMessage);
  const modelCount = account.models.length;

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const result = await refreshGeminiAccount(account.id);
      onRefreshed?.(result.account);
      onToast(
        result.status.online ? 'Kuota diperbarui' : 'Refresh selesai dengan catatan',
        result.status.online ? 'success' : 'info',
        `${account.label} diperiksa dalam ${formatLatency(result.status.latencyMs)}.`
      );
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Gagal refresh kuota', 'error', error instanceof Error ? error.message : undefined);
    } finally {
      setRefreshing(false);
    }
  };

  const handleToggleReveal = async () => {
    if (revealedToken) {
      setRevealedToken(null);
      return;
    }
    setRevealing(true);
    try {
      const token = await revealGeminiAccountToken(account.id);
      if (!token) {
        onToast('Token tidak tersedia', 'info');
        return;
      }
      setRevealedToken(token);
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Gagal membuka token', 'error', error instanceof Error ? error.message : undefined);
    } finally {
      setRevealing(false);
    }
  };

  const handleCopyToken = async () => {
    try {
      const token = revealedToken ?? (await revealGeminiAccountToken(account.id));
      if (!token) {
        onToast('Token tidak tersedia', 'info');
        return;
      }
      const ok = await copyToClipboard(token);
      onToast(ok ? 'Token disalin' : 'Gagal menyalin', ok ? 'success' : 'error');
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Gagal menyalin token', 'error', error instanceof Error ? error.message : undefined);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteGeminiAccount(account.id);
      setDeleteOpen(false);
      onToast('Akun Gemini dihapus', 'info', account.label);
      onDeleted(account.id);
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Gagal menghapus akun', 'error', error instanceof Error ? error.message : undefined);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <article className="card flex h-full flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-ink" title={account.label}>
              {account.label}
            </h3>
            <p className="mt-0.5 truncate font-mono text-[11px] text-ink-secondary">
              {account.email ?? account.id}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onEdit(account)}
              className="icon-btn"
              title="Edit akun"
              aria-label={`Edit ${account.label}`}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setDeleteOpen(true)}
              className="icon-btn hover:bg-rose-500/10 hover:text-rose-500"
              title="Hapus akun"
              aria-label={`Hapus ${account.label}`}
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
            <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-secondary">
              {GEMINI_BASE_URL}
            </span>
            <CopyButton value={GEMINI_BASE_URL} title="Salin Base URL" />
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] font-medium text-ink-secondary transition hover:border-amber hover:text-ink disabled:opacity-60"
              title="Refresh status dan kuota akun"
            >
              {refreshing ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
              )}
              Test
            </button>
          </div>

          <div className="flex items-center gap-2">
            <KeyRound className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
            <span className="badge-env shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase">
              {account.source === 'google-oauth' ? 'oauth' : 'manual'}
            </span>
            <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-ink-muted">
              {revealedToken ?? account.maskedToken ?? '••••••••'}
            </span>
            <button
              type="button"
              onClick={handleToggleReveal}
              disabled={revealing}
              className="shrink-0 text-[10px] font-medium text-ink-secondary transition hover:text-ink disabled:opacity-50"
            >
              {revealedToken ? 'Hide' : 'Show'}
            </button>
            <button
              type="button"
              onClick={handleCopyToken}
              className="icon-btn"
              title="Salin token"
              aria-label="Salin token"
            >
              <Copy className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <CalendarClock className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-secondary">
              {quotaLabel(account)}
            </span>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="shrink-0 rounded-md border border-line px-2 py-1 text-[10px] font-medium text-ink-secondary transition hover:border-amber hover:text-ink disabled:opacity-60"
            >
              Refresh Kuota
            </button>
          </div>
        </div>

        <div className="mt-auto flex items-center justify-between gap-2 pt-3">
          <span className="text-[11px] text-ink-secondary">
            Model: <strong className="font-mono text-ink">{modelCount}</strong> tersedia
          </span>
          <button
            type="button"
            onClick={() => onOpenModels(account)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink-secondary transition hover:text-amber-500"
          >
            Lihat Model
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </article>

      <ConfirmDialog
        open={deleteOpen}
        title="Hapus akun Gemini?"
        description={`Akun ${account.label} beserta token tersimpannya akan dihapus dari monitor. Tindakan ini tidak dapat dibatalkan.`}
        confirmLabel="Hapus Akun"
        busy={deleting}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={handleDelete}
      />
    </>
  );
};

export default GeminiAccountCard;
