import React, { useCallback, useEffect, useState } from 'react';
import { Gem, Plus } from 'lucide-react';
import type { GeminiAccountViewModel, ToastVariant } from '../types';
import { UnauthorizedError, fetchGeminiAccounts } from '../lib/api';
import { GeminiAccountCard } from '../components/GeminiAccountCard';
import { GeminiAccountModal } from '../components/GeminiAccountModal';
import { ModelListModal } from '../components/ModelListModal';
import { TestDock } from '../components/TestDock';

interface GeminiPageProps {
  searchQuery: string;
  onUnauthorized: () => void;
  onToast: (title: string, variant: ToastVariant, description?: string) => void;
  onAccountsCountChange?: (count: number) => void;
  addSignal?: number;
}

interface TestTarget {
  account: GeminiAccountViewModel;
  modelKey: string;
}

export const GeminiPage: React.FC<GeminiPageProps> = ({
  searchQuery,
  onUnauthorized,
  onToast,
  onAccountsCountChange,
  addSignal = 0
}) => {
  const [accounts, setAccounts] = useState<GeminiAccountViewModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<GeminiAccountViewModel | null>(null);
  const [modelAccount, setModelAccount] = useState<GeminiAccountViewModel | null>(null);
  const [testTarget, setTestTarget] = useState<TestTarget | null>(null);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const list = await fetchGeminiAccounts();
      setAccounts(list);
      onAccountsCountChange?.(list.length);
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      setLoadError(error instanceof Error ? error.message : 'Gagal memuat akun Gemini.');
    } finally {
      setLoading(false);
    }
  }, [onAccountsCountChange, onUnauthorized]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  useEffect(() => {
    if (addSignal > 0) {
      setEditing(null);
      setModalOpen(true);
    }
  }, [addSignal]);

  const query = searchQuery.trim().toLowerCase();
  const filtered = accounts.filter((account) => {
    if (!query) return true;
    return (
      account.label.toLowerCase().includes(query) ||
      account.id.toLowerCase().includes(query) ||
      account.email?.toLowerCase().includes(query) ||
      account.models.some(
        (model) => model.key.toLowerCase().includes(query) || model.name.toLowerCase().includes(query)
      )
    );
  });

  const handleRefreshed = (updated: GeminiAccountViewModel) => {
    setAccounts((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    setModelAccount((prev) => (prev && prev.id === updated.id ? updated : prev));
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="label-caps">Akun Google</p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-ink">Google Gemini</h1>
          <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
            {accounts.length} akun terhubung · {accounts.reduce((total, account) => total + account.models.length, 0)} model
            tersedia
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditing(null);
            setModalOpen(true);
          }}
          className="btn-primary inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Tambah Akun
        </button>
      </div>

      {loadError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-300">
          {loadError}
          <button
            type="button"
            onClick={() => void loadAccounts()}
            className="btn-secondary ml-3 rounded-md px-2 py-1 text-[11px] font-semibold"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {loading && accounts.length === 0 ? (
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
      ) : filtered.length === 0 ? (
        <div className="card flex flex-col items-center justify-center px-6 py-14 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-soft text-amber-500">
            <Gem className="h-5 w-5" aria-hidden="true" />
          </span>
          <h2 className="mt-3 text-sm font-semibold text-ink">
            {accounts.length === 0 ? 'Belum ada akun Gemini' : 'Tidak ada akun yang cocok'}
          </h2>
          <p className="mt-1 max-w-md text-sm leading-relaxed text-ink-secondary">
            {accounts.length === 0
              ? 'Hubungkan akun Google lewat OAuth atau tambahkan access token manual untuk memantau kuota model Gemini.'
              : 'Ubah kata kunci pencarian untuk menemukan akun lain.'}
          </p>
          {accounts.length === 0 && (
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setModalOpen(true);
              }}
              className="btn-primary mt-4 inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Tambah Akun
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((account) => (
            <GeminiAccountCard
              key={account.id}
              account={account}
              onEdit={(item) => {
                setEditing(item);
                setModalOpen(true);
              }}
              onDeleted={(id) => {
                setAccounts((prev) => {
                  const next = prev.filter((item) => item.id !== id);
                  onAccountsCountChange?.(next.length);
                  return next;
                });
              }}
              onOpenModels={(item) => setModelAccount(item)}
              onRefreshed={handleRefreshed}
              onUnauthorized={onUnauthorized}
              onToast={onToast}
            />
          ))}
        </div>
      )}

      <GeminiAccountModal
        open={modalOpen}
        account={editing}
        onClose={() => {
          setModalOpen(false);
          setEditing(null);
        }}
        onSaved={(saved) => {
          setAccounts((prev) => {
            const exists = prev.some((item) => item.id === saved.id);
            const next = exists ? prev.map((item) => (item.id === saved.id ? saved : item)) : [...prev, saved];
            onAccountsCountChange?.(next.length);
            return next;
          });
          setModalOpen(false);
          setEditing(null);
          void loadAccounts();
        }}
        onUnauthorized={onUnauthorized}
        onToast={onToast}
      />

      <ModelListModal
        open={modelAccount !== null}
        title={modelAccount ? `Model ${modelAccount.label}` : 'Model Gemini'}
        subtitle={modelAccount ? `${modelAccount.models.length} model tersedia untuk akun ini` : undefined}
        models={(modelAccount?.models ?? []).map((model) => ({
          id: model.key,
          name: model.name
        }))}
        onClose={() => setModelAccount(null)}
        onPlay={(model) => {
          if (!modelAccount) return;
          setTestTarget({ account: modelAccount, modelKey: model.id });
          setModelAccount(null);
        }}
      />

      <TestDock
        open={testTarget !== null}
        source="gemini"
        providerId={testTarget?.account.id ?? ''}
        providerName={testTarget?.account.label ?? ''}
        modelKey={testTarget?.modelKey ?? ''}
        onClose={() => setTestTarget(null)}
        onUnauthorized={onUnauthorized}
        onToast={onToast}
        onTested={() => void loadAccounts()}
      />
    </div>
  );
};
