import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Copy,
  Download,
  FileJson,
  FolderOpen,
  Loader2,
  Save,
  ShieldCheck,
  UploadCloud
} from 'lucide-react';
import type {
  ConfigBackupInfo,
  ConfigFileView,
  ToastVariant
} from '../types';
import {
  UnauthorizedError,
  copyToClipboard,
  createConfigBackup,
  exportConfig,
  fetchConfigBackups,
  fetchConfigView,
  restoreConfigBackup,
  saveConfigContent,
  validateConfigContent
} from '../lib/api';
import { formatBytes, formatDateTime, formatRelative } from '../lib/format';
import { ConfirmDialog } from '../components/ConfirmDialog';

interface ConfigPageProps {
  onUnauthorized: () => void;
  onToast: (title: string, variant: ToastVariant, description?: string) => void;
  onSynced?: () => void;
}

type PendingAction = 'save' | 'restore' | null;

export const ConfigPage: React.FC<ConfigPageProps> = ({ onUnauthorized, onToast, onSynced }) => {
  const [view, setView] = useState<ConfigFileView | null>(null);
  const [backups, setBackups] = useState<ConfigBackupInfo[]>([]);
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [validation, setValidation] = useState<{ valid: boolean; error?: string } | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [restoreName, setRestoreName] = useState<string | null>(null);
  const lineNumbers = useRef<HTMLDivElement>(null);
  const lineCount = content.split('\n').length;

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [configView, backupList] = await Promise.all([fetchConfigView(), fetchConfigBackups()]);
      setView(configView);
      setContent(configView.content);
      setBackups(backupList);
      setValidation(null);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      setError(err instanceof Error ? err.message : 'Gagal memuat konfigurasi.');
    } finally {
      setLoading(false);
    }
  }, [onUnauthorized]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const dirty = view !== null && content !== view.content;

  const handleValidate = async () => {
    setValidating(true);
    setValidation(null);
    try {
      const result = await validateConfigContent(content);
      setValidation(result);
      onToast(
        result.valid ? 'JSON valid' : 'JSON tidak valid',
        result.valid ? 'success' : 'error',
        result.valid ? 'Struktur konfigurasi dapat disimpan.' : result.error
      );
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Validasi gagal', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setValidating(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await saveConfigContent(content);
      setView(updated);
      setContent(updated.content);
      setValidation({ valid: true });
      setPendingAction(null);
      onSynced?.();
      onToast(
        'Konfigurasi disinkronkan',
        'success',
        'opencode.json ditulis ulang dan file sebelumnya dicadangkan otomatis.'
      );
      const list = await fetchConfigBackups().catch(() => backups);
      setBackups(list);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Gagal menyimpan konfigurasi', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateBackup = async () => {
    setBackingUp(true);
    try {
      const backup = await createConfigBackup();
      const list = await fetchConfigBackups().catch(() => backups);
      setBackups(list);
      onSynced?.();
      onToast(
        backup ? 'Backup dibuat' : 'Backup tidak dibuat',
        backup ? 'success' : 'info',
        backup ? `${backup.name} · ${formatBytes(backup.size)}` : 'File konfigurasi belum tersedia.'
      );
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Gagal membuat backup', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBackingUp(false);
    }
  };

  const handleRestore = async () => {
    if (!restoreName) return;
    setSaving(true);
    try {
      const restored = await restoreConfigBackup(restoreName);
      setView(restored);
      setContent(restored.content);
      setPendingAction(null);
      setRestoreName(null);
      onSynced?.();
      onToast('Backup dipulihkan', 'success', `Konfigurasi dikembalikan dari ${restoreName}.`);
      const list = await fetchConfigBackups().catch(() => backups);
      setBackups(list);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Gagal memulihkan backup', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const exported = await exportConfig();
      const ok = await copyToClipboard(exported.content);
      const blob = new Blob([exported.content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'opencode.json';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      onToast(
        'JSON diekspor',
        'success',
        ok ? 'File diunduh dan isi disalin ke clipboard.' : 'File opencode.json diunduh.'
      );
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Gagal mengekspor', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="label-caps">Konfigurasi Lokal</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Config &amp; Sync</h1>
          <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
            Edit dan sinkronkan <code className="font-mono">opencode.json</code>. Setiap penulisan membuat backup otomatis.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleValidate}
            disabled={validating || loading}
            className="btn-secondary inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-semibold disabled:opacity-60"
          >
            {validating ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Validasi JSON
          </button>
          <button
            type="button"
            onClick={() => setPendingAction('save')}
            disabled={saving || loading || !dirty}
            className="btn-primary inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-semibold disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Sync Sekarang
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-300">
          {error}
          <button
            type="button"
            onClick={() => void loadConfig()}
            className="btn-secondary ml-3 rounded-md px-2 py-1 text-[11px] font-semibold"
          >
            Coba Lagi
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,0.63fr)_minmax(0,0.37fr)]">
        <section className="card flex min-h-[420px] flex-col overflow-hidden">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <div className="flex items-center gap-2">
              <FileJson className="h-4 w-4 text-brand" aria-hidden="true" />
              <div>
                <h2 className="text-base font-semibold text-ink">Editor konfigurasi</h2>
                <p className="mt-0.5 text-xs text-ink-muted">Tinjau perubahan sebelum menulis ke file lokal.</p>
              </div>
              {dirty && (
                <span className="rounded-full bg-amber-soft px-2 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                  belum disimpan
                </span>
              )}
            </div>

          </header>

          {validation && (
            <div
              className={`border-b px-4 py-2 text-[11px] ${
                validation.valid
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300'
              }`}
            >
              {validation.valid ? 'JSON valid dan siap disimpan.' : validation.error ?? 'JSON tidak valid.'}
            </div>
          )}

          <div className="m-4 min-h-0 overflow-hidden rounded-lg border border-line bg-canvas">
            <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2 font-mono text-[11px] text-ink-muted">
              <span>OPENCODE.JSON</span><span>UTF-8 · JSON</span>
            </div>
            {loading && !view ? (
              <div className="space-y-2 p-4">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div key={n} className="h-4 animate-pulse rounded bg-subtle" />
                ))}
              </div>
            ) : (
              <div className="flex h-[390px] min-w-0">
              <div ref={lineNumbers} aria-hidden="true" className="w-11 shrink-0 select-none overflow-hidden border-r border-line bg-subtle px-2 py-3 text-right font-mono text-xs leading-[22px] text-ink-muted">
                {Array.from({ length: lineCount }, (_, index) => <div key={index}>{index + 1}</div>)}
              </div>
              <textarea
                value={content}
                onChange={(event) => {
                  setContent(event.target.value);
                  setValidation(null);
                }}
                spellCheck={false}
                wrap="off"
                onScroll={(event) => {
                  if (lineNumbers.current) lineNumbers.current.scrollTop = event.currentTarget.scrollTop;
                }}
                aria-label="Isi opencode.json"
                className="scrollbar-thin h-full w-full min-w-0 resize-none border-0 bg-canvas px-3 py-3 font-mono text-xs leading-[22px] text-ink focus-visible:outline-offset-[-2px]"
              />
              </div>
            )}
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-canvas px-4 py-2 text-[11px] text-ink-secondary">
            <span className="font-mono">
              {lineCount} baris · {formatBytes(new Blob([content]).size)}
            </span>
            <span>
              {view?.updatedAt ? `Terakhir diubah ${formatRelative(view.updatedAt)}` : 'Belum ada file'}
            </span>
          </footer>
          <div className="flex flex-wrap justify-end gap-2 px-4 py-3">
            <button type="button" disabled={loading} onClick={async () => {
              try {
                await copyToClipboard(content);
                onToast('JSON disalin', 'success');
              } catch {
                onToast('Gagal menyalin JSON', 'error');
              }
            }} className="btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-60">
              <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Salin JSON
            </button>
            <button type="button" onClick={handleExport} disabled={exporting} className="btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-60">
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Ekspor JSON
            </button>
          </div>
        </section>

        <div className="space-y-4">
          <section className="card p-4">
            <div className="flex items-center gap-2">
              <FolderOpen className="h-4 w-4 text-brand" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-ink">Lokasi Konfigurasi</h2>
            </div>
            <div className="mt-3 rounded-lg border border-line bg-canvas px-3 py-2">
              <p className="break-all font-mono text-[11px] text-ink">
                {view?.path ?? 'Memuat path...'}
              </p>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
              <div className="rounded-lg border border-line px-2.5 py-2">
                <dt className="text-ink-secondary">Status file</dt>
                <dd className="mt-0.5 font-medium text-ink">
                  {view?.exists ? 'Tersedia' : 'Belum ada'}
                </dd>
              </div>
              <div className="rounded-lg border border-line px-2.5 py-2">
                <dt className="text-ink-secondary">Ukuran</dt>
                <dd className="mt-0.5 font-mono font-medium text-ink">
                  {view ? formatBytes(view.size) : '-'}
                </dd>
              </div>
              <div className="rounded-lg border border-line px-2.5 py-2">
                <dt className="text-ink-secondary">Jumlah backup</dt>
                <dd className="mt-0.5 font-mono font-medium text-ink">{view?.backupCount ?? 0}</dd>
              </div>
              <div className="rounded-lg border border-line px-2.5 py-2">
                <dt className="text-ink-secondary">Backup terakhir</dt>
                <dd className="mt-0.5 font-medium text-ink">
                  {view?.lastBackupAt ? formatRelative(view.lastBackupAt) : 'Belum ada'}
                </dd>
              </div>
            </dl>
          </section>

          <section className="card p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UploadCloud className="h-4 w-4 text-brand" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-ink">Riwayat Backup</h2>
              </div>
              <button type="button" onClick={handleCreateBackup} disabled={backingUp}
                className="btn-secondary inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-60">
                {backingUp ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Archive className="h-3.5 w-3.5" aria-hidden="true" />}
                Buat Cadangan
              </button>
            </div>
            {backups.length === 0 ? (
              <p className="mt-3 rounded-lg border border-dashed border-line bg-canvas px-3 py-5 text-center text-[11px] text-ink-secondary">
                Belum ada backup. Backup otomatis dibuat setiap kali konfigurasi disimpan.
              </p>
            ) : (
              <ul className="scrollbar-thin mt-3 max-h-72 space-y-1.5 overflow-y-auto pr-1">
                {backups.map((backup) => (
                  <li
                    key={backup.name}
                    className="flex items-center gap-2 rounded-lg border border-line px-2.5 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-mono text-[11px] text-ink" title={backup.name}>
                        {backup.name}
                      </p>
                      <p className="font-mono text-[12px] text-meta">
                        {formatDateTime(backup.createdAt)} · {formatBytes(backup.size)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setRestoreName(backup.name);
                        setPendingAction('restore');
                      }}
                      className="shrink-0 rounded-md border border-line px-2 py-1 text-[11px] font-semibold text-ink-secondary transition hover:border-amber hover:text-ink"
                    >
                      Pulihkan
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>


        </div>
      </div>

      <aside className="badge-online flex items-start gap-3 rounded-xl p-4">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold">Kredensial tetap di environment</p>
          <p className="mt-1 text-xs">Gunakan referensi <code className="font-mono">{'{env:VAR}'}</code> untuk API key di opencode.json.</p>
        </div>
      </aside>

      <ConfirmDialog
        open={pendingAction === 'save'}
        title="Sinkronkan konfigurasi sekarang?"
        description={`Isi editor akan ditulis ke ${view?.path ?? 'opencode.json'} global. File sebelumnya dicadangkan otomatis sebelum ditimpa. Pastikan JSON sudah divalidasi.`}
        confirmLabel="Ya, Sync Sekarang"
        tone="primary"
        busy={saving}
        onCancel={() => setPendingAction(null)}
        onConfirm={handleSave}
      />

      <ConfirmDialog
        open={pendingAction === 'restore'}
        title="Pulihkan backup ini?"
        description={`Konfigurasi saat ini akan diganti dengan isi ${restoreName ?? 'backup terpilih'}. File aktif saat ini tetap dicadangkan sebelum pemulihan.`}
        confirmLabel="Pulihkan Backup"
        tone="primary"
        busy={saving}
        onCancel={() => {
          setPendingAction(null);
          setRestoreName(null);
        }}
        onConfirm={handleRestore}
      />
    </div>
  );
};
