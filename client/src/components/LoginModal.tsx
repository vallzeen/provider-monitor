import React, { useEffect, useState } from 'react';
import { Lock, Eye, EyeOff, Loader2, ShieldCheck, AlertCircle, Cpu } from 'lucide-react';
import { ApiError, UnauthorizedError, checkAuth, login } from '../lib/api';

interface LoginModalProps {
  /** Force showing the login overlay (e.g., when a subsequent API call returns 401). */
  forceOpen?: boolean;
  /** Called once GET /api/auth/me or POST /api/auth/login succeeds. */
  onAuthenticated: () => void;
  /** Dashboard content rendered once authenticated. */
  children: React.ReactNode;
}

type AuthState = 'checking' | 'unauthenticated' | 'authenticated';

export const LoginModal: React.FC<LoginModalProps> = ({
  forceOpen = false,
  onAuthenticated,
  children
}) => {
  const [authState, setAuthState] = useState<AuthState>('checking');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function verifySession() {
      setAuthState('checking');
      try {
        await checkAuth();
        if (!active) return;
        setAuthState('authenticated');
        onAuthenticated();
      } catch (err) {
        if (!active) return;
        if (err instanceof UnauthorizedError) {
          setAuthState('unauthenticated');
        } else {
          // If backend auth check fails with non-401 (e.g. network error), keep login screen with message
          setAuthState('unauthenticated');
          setError(
            err instanceof Error
              ? err.message
              : 'Tidak dapat menghubungi server autentikasi.'
          );
        }
      }
    }

    void verifySession();
    return () => {
      active = false;
    };
  }, [onAuthenticated]);

  useEffect(() => {
    if (forceOpen) {
      setAuthState('unauthenticated');
    }
  }, [forceOpen]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('Masukkan password terlebih dahulu.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      await login(password);
      setPassword('');
      setAuthState('authenticated');
      onAuthenticated();
    } catch (err) {
      if (err instanceof UnauthorizedError || err instanceof ApiError) {
        setError(err.message || 'Password salah. Silakan coba lagi.');
      } else {
        setError('Gagal terhubung ke server. Pastikan backend berjalan.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (authState === 'checking') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4">
        <div className="flex flex-col items-center gap-4 rounded-xl border border-line bg-surface px-8 py-7 shadow-card">
          <Loader2 className="h-6 w-6 animate-spin text-primary dark:text-[#C4B5FD]" aria-hidden="true" />
          <div className="text-center">
            <p className="text-sm font-medium text-ink">Memeriksa sesi autentikasi...</p>
            <p className="mt-1 text-xs text-ink-secondary">OpenCode Provider Monitor</p>
          </div>
        </div>
      </div>
    );
  }

  if (authState === 'unauthenticated' || forceOpen) {
    return (
      <div className="fixed inset-0 z-50 flex min-h-screen items-center justify-center bg-canvas px-4 py-8">
        <div className="w-full max-w-md overflow-hidden rounded-xl border border-line bg-surface shadow-overlay">
          <div className="border-b border-line px-6 py-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-primary/15 text-primary dark:text-[#C4B5FD]">
                <Cpu className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-lg font-semibold tracking-tight text-ink">
                  OpenCode Provider Monitor
                </h1>
                <p className="text-xs text-ink-secondary">
                  Masukkan password dashboard untuk melanjutkan
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5 p-6">
            <div>
              <label
                htmlFor="dashboard-password"
                className="mb-1.5 block text-xs font-medium text-ink-secondary"
              >
                Password akses
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input
                  id="dashboard-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  autoFocus
                  autoComplete="current-password"
                  placeholder="••••••••••••"
                  disabled={submitting}
                  className="w-full rounded-lg border border-line bg-canvas py-2.5 pl-10 pr-11 text-sm text-ink placeholder:text-ink-muted transition focus:border-primary disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  tabIndex={-1}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-ink-secondary transition-colors hover:bg-secondary hover:text-secondary-text"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="badge-offline flex items-start gap-2.5 rounded-lg px-3.5 py-2.5 text-xs"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="btn-primary flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Memverifikasi...
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4" />
                  Masuk ke Dashboard
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
