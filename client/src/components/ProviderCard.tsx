import React, { useState } from 'react';
import {
  ArrowUpRight,
  CircleMinus,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  Pencil,
  Plug,
  Trash2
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
  testProviderConnection
} from '../lib/api';
import { formatLatency, providerStatus } from '../lib/format';
import { StatusBadge } from './StatusBadge';
import { CopyButton } from './CopyButton';
import { ConfirmDialog } from './ConfirmDialog';
import { ProviderQuotaSummary } from './ProviderQuotaSummary';

export interface ProviderCardProps {
  provider: NormalizedProvider;
  onEdit: (provider: NormalizedProvider) => void;
  onDeleted: (id: string) => void;
  onOpenModels: (provider: NormalizedProvider) => void;
  onStatusUpdated?: (providerId: string, status: ProviderStatusInfo) => void;
  onMetaUpdated: () => Promise<void> | void;
  onUnauthorized: () => void;
  onToast: (title: string, variant: ToastVariant, description?: string) => void;
  /** Aksi menghapus provider dari daftar kurasi (halaman Free Chinese Provider). */
  onRemoveFromCollection?: (provider: NormalizedProvider) => Promise<void> | void;
  /** Label tombol hapus dari kurasi, mis. "Hapus dari Kurasi". */
  collectionLabel?: string;
}

function normalizeHttpUrl(raw?: string): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Abaikan URL tidak valid
  }
  return null;
}

function resolveProviderVisitUrl(provider: NormalizedProvider): string | null {
  const metaWebsite =
    typeof provider.meta?.websiteUrl === 'string' ? provider.meta.websiteUrl : undefined;
  const configWebsite =
    typeof provider.config?.websiteUrl === 'string' ? provider.config.websiteUrl : undefined;
  const configDashboard =
    typeof provider.config?.dashboardUrl === 'string' ? provider.config.dashboardUrl : undefined;

  for (const candidate of [
    metaWebsite,
    configWebsite,
    provider.dashboardUrl,
    provider.meta?.dashboardUrl,
    configDashboard
  ]) {
    const normalized = normalizeHttpUrl(candidate);
    if (normalized) return normalized;
  }

  if (provider.baseURL) {
    try {
      const parsed = new URL(provider.baseURL.trim());
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Abaikan baseURL tidak valid
    }
  }

  return null;
}

export const ProviderCard: React.FC<ProviderCardProps> = ({
  provider,
  onEdit,
  onDeleted,
  onOpenModels,
  onStatusUpdated,
  onMetaUpdated,
  onUnauthorized,
  onToast,
  onRemoveFromCollection,
  collectionLabel
}) => {
  const [testing, setTesting] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [removing, setRemoving] = useState(false);

  const status = provider.status;
  const tone = providerStatus(status?.online, status?.errorMessage ?? status?.message);
  const activeModels = provider.models.filter((model) => !model.disabled).length;
  const visitUrl = resolveProviderVisitUrl(provider);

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
            quota: result.quota,
            hasQuota: result.hasQuota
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

  const handleRemoveFromCollection = async () => {
    if (!onRemoveFromCollection) return;
    setRemoving(true);
    try {
      await onRemoveFromCollection(provider);
    } finally {
      setRemoving(false);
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

  return (
    <>
      <article className="card flex h-full flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-ink" title={provider.name}>
              {provider.name}
            </h3>
            <p className="mt-0.5 truncate font-mono text-[13px] leading-relaxed text-ink-secondary">
              {provider.id}
            </p>
            {collectionLabel && (
              <span className="mt-1.5 inline-flex items-center rounded-full bg-amber-soft px-2 py-0.5 text-[11px] font-medium text-amber-500">
                {collectionLabel}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {onRemoveFromCollection && (
              <button
                type="button"
                onClick={handleRemoveFromCollection}
                disabled={removing}
                className="icon-btn hover:bg-amber-soft hover:text-amber-500 disabled:opacity-60"
                title={collectionLabel ? `Hapus dari ${collectionLabel}` : 'Hapus dari kurasi'}
                aria-label={
                  collectionLabel
                    ? `Hapus ${provider.name} dari ${collectionLabel}`
                    : `Hapus ${provider.name} dari kurasi`
                }
              >
                {removing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <CircleMinus className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            )}
            {visitUrl && (
              <a
                href={visitUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="icon-btn"
                title={`Kunjungi website ${provider.name} (${visitUrl})`}
                aria-label={`Kunjungi website ${provider.name}`}
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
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
          <span className="font-mono text-[13px] text-ink-secondary">
            {tone.tone === 'online' ? formatLatency(status?.latencyMs) : '-'}
          </span>
        </div>

        <div className="mt-3 space-y-2 border-t border-line pt-3">
          <div className="flex items-start gap-2">
            <Link2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
            <span
              className="min-w-0 flex-1 break-all font-mono text-[13px] leading-relaxed text-ink-secondary"
              title={provider.baseURL ?? 'Base URL belum diatur'}
            >
              {provider.baseURL || 'Base URL belum diatur'}
            </span>
            <CopyButton value={provider.baseURL ?? ''} disabled={!provider.baseURL} title="Salin Base URL" />
            <button
              type="button"
              onClick={handleTest}
              disabled={testing}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line px-2 py-1 text-[12px] font-semibold text-ink-secondary transition hover:border-amber hover:text-ink disabled:opacity-60"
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
            <span className="badge-env min-w-0 truncate rounded px-1.5 py-0.5 font-mono text-[11px] font-medium">
              {provider.envVarName || (provider.hasApiKey ? 'API Key tersimpan' : 'Belum ada API key')}
            </span>
            <span className="min-w-0 flex-1 break-all font-mono text-[12px] leading-relaxed text-ink-secondary">
              {revealedKey ?? provider.maskedApiKey ?? '••••••••'}
            </span>
            <button
              type="button"
              onClick={handleToggleReveal}
              disabled={revealing || !provider.hasApiKey}
              className="shrink-0 text-[11px] font-semibold text-ink-secondary transition hover:text-ink disabled:opacity-50"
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

          <ProviderQuotaSummary status={status} />
        </div>

        <div className="mt-auto flex items-center justify-between gap-2 pt-3">
          <span className="text-[13px] text-ink-secondary">
            Model:{' '}
            <strong className="font-mono text-ink">{activeModels}</strong> aktif /{' '}
            <span className="font-mono">{provider.models.length}</span> total
          </span>
          <button
            type="button"
            onClick={() => onOpenModels(provider)}
            className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink-secondary transition hover:text-amber-500"
          >
            Lihat Model
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </article>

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
