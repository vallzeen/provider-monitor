import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  Save,
  X
} from 'lucide-react';
import type {
  GeminiAccountViewModel,
  ToastVariant,
  UpsertGeminiAccountPayload
} from '../types';
import {
  UnauthorizedError,
  exchangeGeminiOAuth,
  getGeminiOAuthStatus,
  startGeminiOAuth,
  upsertGeminiAccount
} from '../lib/api';

interface GeminiAccountModalProps {
  open: boolean;
  account?: GeminiAccountViewModel | null;
  onClose: () => void;
  onSaved: (account: GeminiAccountViewModel) => Promise<void> | void;
  onUnauthorized: () => void;
  onToast: (title: string, variant: ToastVariant, description?: string) => void;
}

const OAUTH_POLL_INTERVAL_MS = 1500;

const GoogleIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.87-3a7.21 7.21 0 0 1-10.72-3.78H1.36v3.09A12 12 0 0 0 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.36 14.31A7.18 7.18 0 0 1 4.98 12c0-.8.14-1.58.38-2.31V6.6H1.36A12 12 0 0 0 0 12c0 1.94.46 3.77 1.36 5.4l4-3.09Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.76 0 3.35.61 4.6 1.8l3.45-3.45C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.36 6.6l4 3.09A7.15 7.15 0 0 1 12 4.75Z"
    />
  </svg>
);

export const GeminiAccountModal: React.FC<GeminiAccountModalProps> = ({
  open,
  account,
  onClose,
  onSaved,
  onUnauthorized,
  onToast
}) => {
  const isEditMode = Boolean(account);

  const [label, setLabel] = useState('');
  const [email, setEmail] = useState('');

  // Direct Google OAuth states
  const [oauthStarting, setOauthStarting] = useState(false);
  const [oauthState, setOauthState] = useState<string | null>(null);
  const [oauthAuthUrl, setOauthAuthUrl] = useState<string | null>(null);
  const [oauthPolling, setOauthPolling] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);

  // Fallback redirect URL paste (remote / VPS)
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [callbackUrlOrCode, setCallbackUrlOrCode] = useState('');
  const [exchangingCode, setExchangingCode] = useState(false);

  // Manual token collapsible section
  const [manualOpen, setManualOpen] = useState(false);
  const [refreshToken, setRefreshToken] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [projectId, setProjectId] = useState('');
  const [showSecrets, setShowSecrets] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const pollTimerRef = useRef<number | null>(null);
  const popupRef = useRef<Window | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setOauthPolling(false);
  };

  useEffect(() => {
    if (!open) {
      stopPolling();
      return;
    }

    setFormError(null);
    setOauthError(null);
    setOauthStarting(false);
    setOauthState(null);
    setOauthAuthUrl(null);
    setOauthPolling(false);
    setFallbackOpen(false);
    setCallbackUrlOrCode('');
    setExchangingCode(false);
    setShowSecrets(false);

    if (account) {
      setLabel(account.label);
      setEmail(account.email ?? '');
      setManualOpen(true);
    } else {
      setLabel('');
      setEmail('');
      setManualOpen(false);
    }

    setRefreshToken('');
    setAccessToken('');
    setClientId('');
    setClientSecret('');
    setProjectId('');

    return () => {
      stopPolling();
    };
  }, [open, account]);

  useEffect(() => {
    if (!open || !oauthState || !oauthPolling) return;

    let cancelled = false;

    const pollOnce = async () => {
      try {
        const res = await getGeminiOAuthStatus(oauthState);
        if (cancelled) return;

        if (res.status === 'success' && res.account) {
          stopPolling();
          try {
            popupRef.current?.close();
          } catch {
            // Abaikan jika browser membatasi penutupan popup lintas-origin
          }
          onToast(
            'Login Google berhasil',
            'success',
            res.account.email ? `${res.account.label} (${res.account.email})` : res.account.label
          );
          await onSaved(res.account);
          onClose();
        } else if (res.status === 'error') {
          stopPolling();
          const msg = res.errorMessage || 'Autentikasi Google gagal atau kedaluwarsa.';
          setOauthError(msg);
          onToast('Login Google gagal', 'error', msg);
        }
      } catch (error) {
        if (cancelled) return;
        if (error instanceof UnauthorizedError) {
          stopPolling();
          onUnauthorized();
        }
      }
    };

    pollTimerRef.current = window.setInterval(() => {
      void pollOnce();
    }, OAUTH_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [open, oauthState, oauthPolling, onClose, onSaved, onToast, onUnauthorized]);

  if (!open) return null;

  const handleStartGoogleLogin = async () => {
    setOauthError(null);
    setFormError(null);
    stopPolling();
    setOauthStarting(true);

    try {
      const started = await startGeminiOAuth({
        label: label.trim() || undefined
      });
      setOauthState(started.state);
      setOauthAuthUrl(started.authUrl);

      const width = 540;
      const height = 680;
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
      const popup = window.open(
        started.authUrl,
        'google-gemini-oauth',
        `width=${width},height=${height},left=${left},top=${top},popup=yes,resizable=yes,scrollbars=yes`
      );
      popupRef.current = popup;

      if (!popup) {
        setOauthError(
          'Browser memblokir jendela popup. Izinkan popup atau buka tautan login secara manual di bawah.'
        );
      }

      setOauthPolling(true);
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      const message =
        error instanceof Error ? error.message : 'Gagal memulai sesi login Google OAuth.';
      setOauthError(message);
      onToast('Gagal memulai OAuth', 'error', message);
    } finally {
      setOauthStarting(false);
    }
  };

  const handleFallbackExchange = async () => {
    if (!callbackUrlOrCode.trim()) {
      setOauthError('Tempel URL redirect Google (yang memuat ?code=...) atau kode otorisasi.');
      return;
    }

    setOauthError(null);
    setExchangingCode(true);
    try {
      const saved = await exchangeGeminiOAuth({
        label: label.trim() || undefined,
        callbackUrlOrCode: callbackUrlOrCode.trim(),
        state: oauthState ?? undefined
      });
      stopPolling();
      onToast(
        'Akun Google terhubung',
        'success',
        saved.email ? `${saved.label} (${saved.email})` : saved.label
      );
      await onSaved(saved);
      onClose();
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      const message =
        error instanceof Error ? error.message : 'Gagal menukar URL redirect / kode OAuth.';
      setOauthError(message);
      onToast('Gagal menukar kode OAuth', 'error', message);
    } finally {
      setExchangingCode(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    const trimmedLabel = label.trim() || email.trim();
    if (!trimmedLabel) {
      setFormError('Label akun atau Email wajib diisi.');
      return;
    }

    if (!isEditMode && !refreshToken.trim() && !accessToken.trim()) {
      setFormError('Masukkan minimal Refresh Token atau Access Token.');
      return;
    }

    const payload: UpsertGeminiAccountPayload = {
      ...(account ? { id: account.id } : {}),
      label: trimmedLabel,
      email: email.trim() || undefined,
      accessToken: accessToken.trim() || undefined,
      refreshToken: refreshToken.trim() || undefined,
      clientId: clientId.trim() || undefined,
      clientSecret: clientSecret.trim() || undefined,
      projectId: projectId.trim() || undefined
    };

    setSubmitting(true);
    try {
      const saved = await upsertGeminiAccount(payload);
      onToast(
        isEditMode ? 'Akun Gemini diperbarui' : 'Akun Gemini ditambahkan',
        'success',
        saved.label
      );
      await onSaved(saved);
      onClose();
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      const message =
        error instanceof Error ? error.message : 'Gagal menyimpan akun Google Gemini.';
      setFormError(message);
      onToast('Gagal menyimpan akun Gemini', 'error', message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gemini-account-modal-title"
      className="bg-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-overlay">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-primary/15 text-primary dark:text-[#C4B5FD]">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="gemini-account-modal-title"
                className="text-base font-semibold text-ink"
              >
                {isEditMode ? 'Edit Akun Google Gemini' : 'Hubungkan Akun Google Gemini'}
              </h2>
              <p className="text-xs text-ink-secondary">
                Login langsung dengan akun Google One AI Pro untuk memantau kuota & uji model.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-canvas text-ink-secondary transition hover:border-line-hover hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Primary Section: Direct Google OAuth Login */}
          <section className="space-y-4 rounded-md border border-cyan-500/25 bg-slate-950/60 p-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Label Akun{' '}
                <span className="font-normal text-slate-500">
                  (opsional, otomatis memakai email Google jika kosong)
                </span>
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="cth. Google AI Pro Utama"
                className="w-full rounded-md border border-slate-700/80 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
              />
            </div>

            {oauthError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{oauthError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleStartGoogleLogin}
              disabled={oauthStarting}
              className="btn-secondary flex w-full items-center justify-center gap-2.5 rounded-lg px-4 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {oauthStarting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-slate-700" />
                  <span>Menyiapkan Login Google...</span>
                </>
              ) : (
                <>
                  <GoogleIcon className="h-4 w-4 shrink-0" />
                  <span>{isEditMode ? 'Login Ulang dengan Google' : 'Login dengan Google'}</span>
                </>
              )}
            </button>

            {oauthPolling && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-200">
                <div className="flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-cyan-300" />
                  <span>Menunggu autentikasi selesai di jendela popup Google...</span>
                </div>
                {oauthAuthUrl && (
                  <a
                    href={oauthAuthUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-cyan-300 underline-offset-2 hover:underline"
                  >
                    <span>Buka ulang</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}

            {/* Remote/VPS Manual Redirect URL Fallback */}
            <div className="pt-0.5">
              <button
                type="button"
                onClick={() => setFallbackOpen((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs text-slate-400 transition hover:text-cyan-300"
              >
                <Link2 className="h-3 w-3" />
                <span>Browser tidak otomatis kembali? Tempel URL redirect di sini</span>
              </button>

              {fallbackOpen && (
                <div className="mt-2.5 space-y-2 rounded-md border border-slate-800 bg-slate-900/90 p-3">
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    Jika dashboard diakses dari VPS/remote, salin URL dari address bar setelah login
                    Google (dimulai dengan{' '}
                    <code className="font-mono text-slate-300">
                      http://localhost:8085/oauth2callback?code=...
                    </code>
                    ) lalu tempel di bawah ini:
                  </p>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={callbackUrlOrCode}
                      onChange={(e) => setCallbackUrlOrCode(e.target.value)}
                      placeholder="http://localhost:8085/oauth2callback?state=...&code=..."
                      className="flex-1 rounded-lg border border-slate-700/80 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500"
                    />
                    <button
                      type="button"
                      onClick={handleFallbackExchange}
                      disabled={exchangingCode || !callbackUrlOrCode.trim()}
                      className="btn-primary inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {exchangingCode ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      <span>{exchangingCode ? 'Memproses...' : 'Hubungkan'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Collapsible Section: Manual Token Input */}
          <section className="rounded-md border border-slate-800/90 bg-slate-950/40">
            <button
              type="button"
              onClick={() => setManualOpen((prev) => !prev)}
              aria-expanded={manualOpen}
              className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-medium text-slate-300 transition hover:text-slate-100"
            >
              <span className="inline-flex items-center gap-2">
                <KeyRound className="h-3.5 w-3.5 text-slate-400" />
                <span>Atau Input Token Manual</span>
              </span>
              {manualOpen ? (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronRight className="h-4 w-4 text-slate-400" />
              )}
            </button>

            {manualOpen && (
              <form
                onSubmit={handleManualSubmit}
                className="space-y-3.5 border-t border-slate-800/80 px-4 py-4"
              >
                {formError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-400">
                    Masukkan Refresh Token / Access Token Google OAuth secara langsung.
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowSecrets((prev) => !prev)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
                  >
                    {showSecrets ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                    <span>{showSecrets ? 'Sembunyikan' : 'Tampilkan'}</span>
                  </button>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-400">
                    Email <span className="text-slate-500">(opsional)</span>
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="cth. user@gmail.com"
                    className="w-full rounded-md border border-slate-700/80 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-400">
                    Refresh Token{' '}
                    {isEditMode && (
                      <span className="text-slate-500">(kosongkan jika tidak diubah)</span>
                    )}
                  </label>
                  <input
                    type={showSecrets ? 'text' : 'password'}
                    value={refreshToken}
                    onChange={(e) => setRefreshToken(e.target.value)}
                    placeholder={isEditMode ? '•••••••• (biarkan kosong)' : '1//0g...'}
                    autoComplete="off"
                    className="w-full rounded-md border border-slate-700/80 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-400">
                    Access Token{' '}
                    <span className="text-slate-500">(opsional, akan di-refresh otomatis)</span>
                  </label>
                  <input
                    type={showSecrets ? 'text' : 'password'}
                    value={accessToken}
                    onChange={(e) => setAccessToken(e.target.value)}
                    placeholder={isEditMode ? '•••••••• (biarkan kosong)' : 'ya29...'}
                    autoComplete="off"
                    className="w-full rounded-md border border-slate-700/80 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">
                      Client ID <span className="text-slate-500">(opsional)</span>
                    </label>
                    <input
                      type="text"
                      value={clientId}
                      onChange={(e) => setClientId(e.target.value)}
                      placeholder="Default Antigravity OAuth"
                      className="w-full rounded-md border border-slate-700/80 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-slate-400">
                      Client Secret <span className="text-slate-500">(opsional)</span>
                    </label>
                    <input
                      type={showSecrets ? 'text' : 'password'}
                      value={clientSecret}
                      onChange={(e) => setClientSecret(e.target.value)}
                      placeholder="Default Antigravity OAuth"
                      autoComplete="off"
                      className="w-full rounded-md border border-slate-700/80 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-400">
                    Cloud Companion Project ID{' '}
                    <span className="text-slate-500">(opsional, dideteksi otomatis)</span>
                  </label>
                  <input
                    type="text"
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    placeholder="cth. projects/123456"
                    className="w-full rounded-md border border-slate-700/80 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={submitting}
                    className="btn-secondary rounded-lg px-3.5 py-2 text-xs font-medium disabled:opacity-50"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="btn-primary inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Menyimpan...
                      </>
                    ) : (
                      <>
                        <Save className="h-3.5 w-3.5" />
                        {isEditMode ? 'Simpan Perubahan' : 'Simpan Token Manual'}
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
