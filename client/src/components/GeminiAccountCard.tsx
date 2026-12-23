import React, { useState } from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2
} from 'lucide-react';
import type {
  GeminiAccountViewModel,
  GeminiModelQuotaBucket,
  GeminiQuotaWindowInfo,
  ToastVariant
} from '../types';
import {
  UnauthorizedError,
  copyToClipboard,
  deleteGeminiAccount,
  refreshGeminiAccount,
  revealGeminiAccountToken
} from '../lib/api';
import { formatLatency, formatResetCountdown, formatResetLabel, providerStatus } from '../lib/format';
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
const GEMINI_CONSOLE_URL = 'https://aistudio.google.com/';

type QuotaTone = 'safe' | 'warn' | 'danger';
type QuotaVariant = 'fiveHour' | 'weekly';

interface QuotaGroupView {
  id: 'gemini' | 'claude-gpt';
  title: string;
  fiveHour?: GeminiQuotaWindowInfo;
  weekly?: GeminiQuotaWindowInfo;
}

/** Sisa terendah untuk satu jenis jendela, dipakai bila ringkasan server kosong. */
function lowestWindow(
  buckets: GeminiModelQuotaBucket[],
  windowType: '5h' | 'weekly'
): GeminiQuotaWindowInfo | undefined {
  const matches = buckets.filter((bucket) => bucket.windowType === windowType);
  if (matches.length === 0) return undefined;
  const lowest = matches.reduce((min, bucket) =>
    bucket.remainingPercent < min.remainingPercent ? bucket : min
  );
  return {
    remainingFraction: lowest.remainingFraction,
    remainingPercent: lowest.remainingPercent,
    ...(lowest.resetTime ? { resetTime: lowest.resetTime } : {})
  };
}

function isGeminiBucket(bucket: GeminiModelQuotaBucket): boolean {
  const id = bucket.modelId.toLowerCase();
  const name = (bucket.displayName ?? '').toLowerCase();
  return (
    id.startsWith('gemini') ||
    id.includes('hydrogen') ||
    id.includes('neon') ||
    id.includes('carbon') ||
    id.includes('argon') ||
    name.includes('gemini')
  );
}

function isClaudeGptBucket(bucket: GeminiModelQuotaBucket): boolean {
  const id = bucket.modelId.toLowerCase();
  const name = (bucket.displayName ?? '').toLowerCase();
  return (
    id.startsWith('claude') ||
    id.startsWith('gpt') ||
    name.includes('claude') ||
    name.includes('gpt')
  );
}

/**
 * Menyusun dua kelompok kuota (Gemini dan Claude & GPT) dengan jendela
 * 5 jam dan mingguan. Ringkasan server diutamakan; bila kosong, bucket
 * per model dipakai sebagai cadangan.
 */
function resolveQuotaGroups(account: GeminiAccountViewModel): QuotaGroupView[] {
  const summary = account.status?.quotaSummary;
  const buckets = account.status?.buckets ?? [];
  const geminiBuckets = buckets.filter(isGeminiBucket);
  const claudeBuckets = buckets.filter(isClaudeGptBucket);

  const groups: QuotaGroupView[] = [];

  const geminiSummary = summary?.gemini;
  const geminiFiveHour = geminiSummary?.fiveHour ?? lowestWindow(geminiBuckets, '5h');
  const geminiWeekly = geminiSummary?.weekly ?? lowestWindow(geminiBuckets, 'weekly');
  if (geminiSummary || geminiFiveHour || geminiWeekly) {
    groups.push({
      id: 'gemini',
      title: 'Gemini',
      fiveHour: geminiFiveHour,
      weekly: geminiWeekly
    });
  }

  const claudeSummary = summary?.claudeGpt;
  const claudeFiveHour = claudeSummary?.fiveHour ?? lowestWindow(claudeBuckets, '5h');
  const claudeWeekly = claudeSummary?.weekly ?? lowestWindow(claudeBuckets, 'weekly');
  if (claudeSummary || claudeFiveHour || claudeWeekly) {
    groups.push({
      id: 'claude-gpt',
      title: 'Claude & GPT',
      fiveHour: claudeFiveHour,
      weekly: claudeWeekly
    });
  }

  return groups;
}

function quotaTone(remainingPercent: number): QuotaTone {
  if (remainingPercent <= 10) return 'danger';
  if (remainingPercent <= 25) return 'warn';
  return 'safe';
}

const QUOTA_TONE_LABEL: Record<QuotaTone, string> = {
  safe: 'aman',
  warn: 'menipis',
  danger: 'kritis'
};

const QUOTA_BAR_CLASS: Record<QuotaTone, string> = {
  safe: 'bg-emerald-500',
  warn: 'bg-amber',
  danger: 'bg-rose-500'
};

/**
 * Bar mingguan memakai hue dingin agar mudah dibedakan dari bar 5 jam,
 * tetapi tetap turun ke amber/rose saat sisa kuota menipis.
 */
function weeklyBarClass(remainingPercent: number): string {
  if (remainingPercent <= 10) return 'bg-rose-500';
  if (remainingPercent <= 25) return 'bg-amber';
  return 'bg-sky-400';
}

interface QuotaBarProps {
  label: string;
  window: GeminiQuotaWindowInfo;
  variant: QuotaVariant;
}

export const QuotaBar: React.FC<QuotaBarProps> = ({ label, window, variant }) => {
  const remaining = Math.max(0, Math.min(100, Math.round(window.remainingPercent)));
  const used = 100 - remaining;
  const tone = quotaTone(remaining);
  const resetLabel = formatResetLabel(window.resetTime);
  const countdown = formatResetCountdown(window.resetTime);
  const barClass = variant === 'weekly' ? weeklyBarClass(remaining) : QUOTA_BAR_CLASS[tone];
  const ariaLabel = `${label}: ${remaining}% tersisa, ${used}% terpakai, status ${QUOTA_TONE_LABEL[tone]}${
    resetLabel ? `, reset ${resetLabel}` : ''
  }${countdown ? ` (${countdown})` : ''}`;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-ink-secondary">{label}</span>
        <span className="font-mono text-[13px] tabular-nums text-ink-secondary">
          <strong className="font-semibold text-ink">{remaining}%</strong> tersisa
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={ariaLabel}
        aria-valuenow={remaining}
        aria-valuemin={0}
        aria-valuemax={100}
        className="mt-1.5 h-2 overflow-hidden rounded-full bg-line"
      >
        <div
          className={`quota-bar-fill h-full rounded-full ${barClass}`}
          style={{ width: `${remaining}%` }}
        />
      </div>
      <p className="mt-1 font-mono text-[11px] leading-relaxed text-meta">
        {resetLabel ? `Reset ${resetLabel}` : 'Jadwal reset belum tersedia'}
        {resetLabel && countdown ? ' · ' : ''}
        {countdown ?? ''}
      </p>
    </div>
  );
};

const QuotaEmpty: React.FC<{ label: string }> = ({ label }) => (
  <div>
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-xs font-semibold text-ink-secondary">{label}</span>
      <span className="font-mono text-[13px] text-ink-muted">—</span>
    </div>
    <div
      className="mt-1.5 h-2 rounded-full border border-dashed border-line"
      aria-hidden="true"
    />
    <p className="mt-1 font-mono text-[11px] leading-relaxed text-ink-muted">Belum tersedia dari API akun ini</p>
  </div>
);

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
  const quotaGroups = resolveQuotaGroups(account);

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
            <p className="mt-0.5 truncate font-mono text-[13px] leading-relaxed text-ink-secondary">
              {account.email ?? account.id}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <a
              href={GEMINI_CONSOLE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="icon-btn"
              title="Kunjungi Google AI Studio"
              aria-label={`Kunjungi Google AI Studio untuk ${account.label}`}
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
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
          <span className="font-mono text-[13px] text-ink-secondary">
            {tone.tone === 'online' ? formatLatency(status?.latencyMs) : '-'}
          </span>
        </div>

        <div className="mt-3 space-y-3 border-t border-line pt-3">
          <div>
            <div className="flex items-center gap-1.5">
              <Link2 className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
              <span className="label-caps">Base URL</span>
            </div>
            {/* Satu titik patah setelah skema: domain tetap utuh, `.com` tidak pernah terbelah. */}
            <p
              className="mt-1 break-words font-mono text-[13px] leading-relaxed tracking-tight text-ink-secondary"
              title={GEMINI_BASE_URL}
            >
              https://<wbr />
              generativelanguage.googleapis.com
            </p>
            <div className="mt-1.5 flex items-center justify-end gap-1.5">
              <CopyButton value={GEMINI_BASE_URL} title="Salin Base URL" />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <KeyRound className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
            <span className="badge-env shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] font-medium uppercase">
              {account.source === 'google-oauth' ? 'oauth' : 'manual'}
            </span>
            <span className="min-w-0 flex-1 break-all font-mono text-[12px] leading-relaxed text-ink-secondary">
              {revealedToken ?? account.maskedToken ?? '••••••••'}
            </span>
            <button
              type="button"
              onClick={handleToggleReveal}
              disabled={revealing}
              className="shrink-0 text-[11px] font-semibold text-ink-secondary transition hover:text-ink disabled:opacity-50"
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

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink">
                <CalendarClock className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                Kuota
              </span>
              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] font-semibold text-ink-secondary transition hover:border-amber hover:text-ink disabled:opacity-60"
                title="Refresh status dan kuota akun"
              >
                {refreshing ? (
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                )}
                Refresh
              </button>
            </div>

            {quotaGroups.length === 0 ? (
              <p className="rounded-lg border border-dashed border-line px-2.5 py-2 font-mono text-[12px] text-ink-muted">
                Belum tersedia
              </p>
            ) : (
              <div className="space-y-2">
                {quotaGroups.map((group) => (
                  <div key={group.id} className="rounded-lg border border-line bg-canvas/60 p-2.5">
                    <p className="label-caps">{group.title}</p>
                    <div className="mt-2 space-y-2.5">
                      {group.fiveHour ? (
                        <QuotaBar label="5h Limit" window={group.fiveHour} variant="fiveHour" />
                      ) : (
                        <QuotaEmpty label="5h Limit" />
                      )}
                      {group.weekly ? (
                        <QuotaBar label="Weekly Limit" window={group.weekly} variant="weekly" />
                      ) : (
                        <QuotaEmpty label="Weekly Limit" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="mt-auto flex items-center justify-between gap-2 pt-3">
          <span className="text-[13px] text-ink-secondary">
            Model: <strong className="font-mono text-ink">{modelCount}</strong> tersedia
          </span>
          <button
            type="button"
            onClick={() => onOpenModels(account)}
            className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink-secondary transition hover:text-amber-500"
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
