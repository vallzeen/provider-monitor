import React, { useEffect, useState } from 'react';
import {
  Plus,
  Trash2,
  X,
  Save,
  Loader2,
  Server,
  Layers,
  AlertCircle,
  Eye,
  EyeOff
} from 'lucide-react';
import type {
  ExtendedProviderMeta,
  NormalizedProvider,
  OpenCodeModelConfig,
  OpenCodeProviderConfig,
  ToastVariant,
  UpsertProviderPayload
} from '../types';
import { UnauthorizedError, upsertProvider } from '../lib/api';

interface ProviderFormModalProps {
  open: boolean;
  provider?: NormalizedProvider | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onUnauthorized: () => void;
  onToast: (title: string, variant: ToastVariant, description?: string) => void;
}

interface ModelRowState {
  rowId: string;
  key: string;
  name: string;
  modelID: string;
  disabled: boolean;
  raw?: OpenCodeModelConfig;
}

function slugifyId(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function createEmptyModelRow(): ModelRowState {
  return {
    rowId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    key: '',
    name: '',
    modelID: '',
    disabled: false
  };
}

export const ProviderFormModal: React.FC<ProviderFormModalProps> = ({
  open,
  provider,
  onClose,
  onSaved,
  onUnauthorized,
  onToast
}) => {
  const isEditMode = Boolean(provider);

  const [id, setId] = useState('');
  const [idTouched, setIdTouched] = useState(false);
  const [name, setName] = useState('');
  const [active, setActive] = useState(true);
  const [baseURL, setBaseURL] = useState('');
  const [dashboardUrl, setDashboardUrl] = useState('');
  const [envVarName, setEnvVarName] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [npmPackage, setNpmPackage] = useState('@ai-sdk/openai-compatible');
  const [tagsInput, setTagsInput] = useState('');
  const [creditUsed, setCreditUsed] = useState('');
  const [creditLimit, setCreditLimit] = useState('');
  const [creditCurrency, setCreditCurrency] = useState('$');
  const [creditResetAt, setCreditResetAt] = useState('');
  const [notes, setNotes] = useState('');
  const [models, setModels] = useState<ModelRowState[]>([createEmptyModelRow()]);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;

    setFormError(null);
    setShowApiKey(false);
    setApiKey('');

    if (provider) {
      setId(provider.id);
      setIdTouched(true);
      setName(provider.name);
      setActive(provider.active);
      setBaseURL(provider.baseURL ?? '');
      setDashboardUrl(provider.dashboardUrl ?? '');
      setEnvVarName(provider.envVarName ?? '');
      setNpmPackage(provider.npm ?? '@ai-sdk/openai-compatible');
      setTagsInput(provider.tags.join(', '));
      setCreditUsed(
        provider.meta.creditUsed !== undefined ? String(provider.meta.creditUsed) : ''
      );
      setCreditLimit(
        provider.meta.creditLimit !== undefined ? String(provider.meta.creditLimit) : ''
      );
      setCreditCurrency(provider.meta.creditCurrency ?? '$');
      setCreditResetAt(provider.meta.creditResetAt ?? '');
      setNotes(provider.meta.notes ?? '');

      if (provider.models.length > 0) {
        setModels(
          provider.models.map((m, idx) => ({
            rowId: `${provider.id}-${m.key}-${idx}`,
            key: m.key,
            name: m.name,
            modelID: m.modelID,
            disabled: m.disabled,
            raw: m.raw
          }))
        );
      } else {
        setModels([]);
      }
    } else {
      setId('');
      setIdTouched(false);
      setName('');
      setActive(true);
      setBaseURL('');
      setDashboardUrl('');
      setEnvVarName('');
      setNpmPackage('@ai-sdk/openai-compatible');
      setTagsInput('');
      setCreditUsed('');
      setCreditLimit('');
      setCreditCurrency('$');
      setCreditResetAt('');
      setNotes('');
      setModels([createEmptyModelRow()]);
    }
  }, [open, provider]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const handleNameChange = (value: string) => {
    setName(value);
    if (!isEditMode && !idTouched) {
      setId(slugifyId(value));
    }
  };

  const handleAddModelRow = () => {
    setModels((prev) => [...prev, createEmptyModelRow()]);
  };

  const handleRemoveModelRow = (rowId: string) => {
    setModels((prev) => prev.filter((row) => row.rowId !== rowId));
  };

  const handleUpdateModelRow = (
    rowId: string,
    field: keyof Omit<ModelRowState, 'rowId' | 'raw'>,
    value: string | boolean
  ) => {
    setModels((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        return { ...row, [field]: value };
      })
    );
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    const trimmedId = id.trim();
    const trimmedName = name.trim();
    const trimmedBaseURL = baseURL.trim();
    const trimmedDashboardUrl = dashboardUrl.trim();
    const trimmedEnvVar = envVarName.trim();
    const trimmedApiKey = apiKey.trim();
    const trimmedNpm = npmPackage.trim();

    if (!trimmedId) {
      setFormError('Provider ID wajib diisi.');
      return;
    }

    if (!/^[a-zA-Z0-9._-]+$/.test(trimmedId)) {
      setFormError('Provider ID hanya boleh mengandung huruf, angka, titik, underscore, atau strip.');
      return;
    }

    if (!trimmedName) {
      setFormError('Nama provider wajib diisi.');
      return;
    }

    const parsedCreditUsed = creditUsed.trim() === '' ? undefined : Number(creditUsed);
    const parsedCreditLimit = creditLimit.trim() === '' ? undefined : Number(creditLimit);
    if (
      (parsedCreditUsed !== undefined && Number.isNaN(parsedCreditUsed)) ||
      (parsedCreditLimit !== undefined && Number.isNaN(parsedCreditLimit))
    ) {
      setFormError('Nilai kredit terpakai dan limit harus berupa angka yang valid.');
      return;
    }

    // Validate & build models map
    const modelsRecord: Record<string, OpenCodeModelConfig> = {};
    const seenKeys = new Set<string>();

    for (let i = 0; i < models.length; i += 1) {
      const row = models[i];
      const mKey = row.key.trim();
      const mName = row.name.trim();
      const mId = row.modelID.trim();

      // Skip completely empty rows
      if (!mKey && !mName && !mId) continue;

      if (!mKey) {
        setFormError(`Baris model #${i + 1}: kolom Key wajib diisi.`);
        return;
      }

      if (seenKeys.has(mKey)) {
        setFormError(`Duplikat model key "${mKey}". Setiap model harus memiliki key unik.`);
        return;
      }
      seenKeys.add(mKey);

      const entry: OpenCodeModelConfig = {
        ...(row.raw ?? {}),
        name: mName || mKey,
        id: mId || mKey
      };

      if (row.disabled) {
        entry.disabled = true;
      } else {
        delete entry.disabled;
      }

      modelsRecord[mKey] = entry;
    }

    const parsedTags = tagsInput
      .split(',')
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0);

    const existingSettings = provider?.config?.settings ?? {};
    const nextSettings: NonNullable<OpenCodeProviderConfig['settings']> = {
      ...existingSettings
    };
    if (trimmedBaseURL) {
      nextSettings.baseURL = trimmedBaseURL;
    } else {
      delete nextSettings.baseURL;
    }
    if (trimmedApiKey) {
      nextSettings.apiKey = trimmedApiKey;
    }

    const config: OpenCodeProviderConfig = {
      ...(provider?.config ?? {}),
      name: trimmedName,
      ...(trimmedNpm ? { npm: trimmedNpm } : {}),
      ...(trimmedEnvVar ? { env: [trimmedEnvVar] } : {}),
      ...(trimmedBaseURL ? { baseURL: trimmedBaseURL } : {}),
      ...(trimmedApiKey ? { apiKey: trimmedApiKey } : {}),
      ...(Object.keys(nextSettings).length > 0 ? { settings: nextSettings } : {}),
      models: modelsRecord
    };

    if (!trimmedEnvVar) {
      delete config.env;
    }
    if (!trimmedBaseURL) {
      delete config.baseURL;
    }

    const meta: ExtendedProviderMeta = {
      ...(provider?.meta ?? {}),
      id: trimmedId,
      name: trimmedName,
      active,
      dashboardUrl: trimmedDashboardUrl,
      tags: parsedTags,
      notes: notes.trim() || undefined,
      creditUsed: parsedCreditUsed,
      creditLimit: parsedCreditLimit,
      creditCurrency: creditCurrency.trim() || undefined,
      creditResetAt: creditResetAt.trim() || undefined
    };

    const payload: UpsertProviderPayload = {
      id: trimmedId,
      config,
      meta
    };

    setSubmitting(true);
    try {
      await upsertProvider(payload);
      onToast(
        isEditMode ? 'Provider diperbarui' : 'Provider ditambahkan',
        'success',
        `${trimmedName} (${Object.keys(modelsRecord).length} model) berhasil disimpan.`
      );
      await onSaved();
      onClose();
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi provider.';
      setFormError(message);
      onToast('Gagal menyimpan provider', 'error', message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="provider-form-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 sm:p-5 backdrop-blur-sm"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/95 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-400 ring-1 ring-cyan-500/30">
              <Server className="h-4 w-4" />
            </div>
            <div>
              <h2 id="provider-form-title" className="text-base font-semibold text-slate-50">
                {isEditMode ? `Edit Provider: ${provider?.name}` : 'Tambah Provider Baru'}
              </h2>
              <p className="text-xs text-slate-400">
                Konfigurasi akan disimpan dan disinkronkan via POST /api/providers
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Tutup modal"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form Body */}
        <form id="provider-upsert-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{formError}</span>
            </div>
          )}

          {/* Basic Info */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Informasi Utama
              </h3>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-800 text-cyan-500 focus:ring-cyan-500/40"
                />
                Provider Aktif
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Nama Provider <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="cth. OpenRouter / NVIDIA NIM"
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Provider ID <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={id}
                  disabled={isEditMode}
                  onChange={(e) => {
                    setIdTouched(true);
                    setId(e.target.value);
                  }}
                  placeholder="cth. openrouter-prod"
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950/80 px-3 py-2 font-mono text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Base URL</label>
                <input
                  type="url"
                  value={baseURL}
                  onChange={(e) => setBaseURL(e.target.value)}
                  placeholder="https://api.example.com/v1"
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950/80 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Dashboard URL
                </label>
                <input
                  type="url"
                  value={dashboardUrl}
                  onChange={(e) => setDashboardUrl(e.target.value)}
                  placeholder="https://dashboard.example.com"
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950/80 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Env Var Name
                </label>
                <input
                  type="text"
                  value={envVarName}
                  onChange={(e) => setEnvVarName(e.target.value)}
                  placeholder="cth. OPENAI_API_KEY"
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950/80 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  API Key{' '}
                  {isEditMode && (
                    <span className="font-normal text-slate-500">(kosongkan jika tidak diubah)</span>
                  )}
                </label>
                <div className="relative">
                  <input
                    type={showApiKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={isEditMode ? '•••••••• (biarkan kosong)' : 'sk-...'}
                    autoComplete="off"
                    className="w-full rounded-xl border border-slate-700/80 bg-slate-950/80 py-2 pl-3 pr-9 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey((prev) => !prev)}
                    tabIndex={-1}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-200"
                  >
                    {showApiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  SDK / NPM Package
                </label>
                <input
                  type="text"
                  value={npmPackage}
                  onChange={(e) => setNpmPackage(e.target.value)}
                  placeholder="@ai-sdk/openai-compatible"
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950/80 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Tags <span className="font-normal text-slate-500">(pisahkan dengan koma)</span>
                </label>
                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="cth. free, coding, relay"
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950/80 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
                />
              </div>
            </div>
          </section>

          {/* Manual Credits & Notes */}
          <section className="space-y-3 rounded-xl border border-slate-800/80 bg-slate-950/40 p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Catatan & Limit Manual (Opsional)
            </h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Terpakai</label>
                <input
                  type="number"
                  step="any"
                  value={creditUsed}
                  onChange={(e) => setCreditUsed(e.target.value)}
                  placeholder="0"
                  className="w-full rounded-lg border border-slate-700/80 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Limit</label>
                <input
                  type="number"
                  step="any"
                  value={creditLimit}
                  onChange={(e) => setCreditLimit(e.target.value)}
                  placeholder="100"
                  className="w-full rounded-lg border border-slate-700/80 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Mata Uang / Unit</label>
                <input
                  type="text"
                  value={creditCurrency}
                  onChange={(e) => setCreditCurrency(e.target.value)}
                  placeholder="$"
                  className="w-full rounded-lg border border-slate-700/80 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Jadwal Reset</label>
                <input
                  type="text"
                  value={creditResetAt}
                  onChange={(e) => setCreditResetAt(e.target.value)}
                  placeholder="Tiap bulan"
                  className="w-full rounded-lg border border-slate-700/80 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Catatan</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Catatan tambahan mengenai kuota, RPM, atau akun..."
                className="w-full rounded-lg border border-slate-700/80 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-cyan-500"
              />
            </div>
          </section>

          {/* Dynamic Models Section */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-cyan-400" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Daftar Model ({models.length})
                </h3>
              </div>

              <button
                type="button"
                onClick={handleAddModelRow}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-xs font-medium text-cyan-300 transition hover:bg-cyan-500/20"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Model
              </button>
            </div>

            {models.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 px-4 py-6 text-center text-xs text-slate-500">
                Belum ada model. Klik &quot;Tambah Model&quot; untuk menambahkan baris model.
              </div>
            ) : (
              <div className="space-y-2.5">
                {models.map((row, index) => (
                  <div
                    key={row.rowId}
                    className={`rounded-xl border p-3 transition ${
                      row.disabled
                        ? 'border-dashed border-slate-800 bg-slate-950/30'
                        : 'border-slate-800 bg-slate-950/70'
                    }`}
                  >
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                      <div className="sm:col-span-3">
                        <label className="mb-1 block text-[10px] uppercase tracking-wider text-slate-400">
                          Key #{index + 1} <span className="text-rose-400">*</span>
                        </label>
                        <input
                          type="text"
                          value={row.key}
                          onChange={(e) => handleUpdateModelRow(row.rowId, 'key', e.target.value)}
                          placeholder="cth. claude-sonnet"
                          className="w-full rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500"
                        />
                      </div>

                      <div className="sm:col-span-4">
                        <label className="mb-1 block text-[10px] uppercase tracking-wider text-slate-400">
                          Name
                        </label>
                        <input
                          type="text"
                          value={row.name}
                          onChange={(e) => handleUpdateModelRow(row.rowId, 'name', e.target.value)}
                          placeholder="cth. Claude 3.7 Sonnet"
                          className="w-full rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500"
                        />
                      </div>

                      <div className="sm:col-span-4">
                        <label className="mb-1 block text-[10px] uppercase tracking-wider text-slate-400">
                          Model ID
                        </label>
                        <input
                          type="text"
                          value={row.modelID}
                          onChange={(e) =>
                            handleUpdateModelRow(row.rowId, 'modelID', e.target.value)
                          }
                          placeholder="cth. anthropic/claude-3.7-sonnet"
                          className="w-full rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500"
                        />
                      </div>

                      <div className="flex items-end justify-between gap-2 sm:col-span-1 sm:flex-col sm:items-end sm:justify-between">
                        <label
                          title="Nonaktifkan model ini (disabled: true)"
                          className="inline-flex cursor-pointer items-center gap-1 text-[10px] text-slate-400"
                        >
                          <input
                            type="checkbox"
                            checked={row.disabled}
                            onChange={(e) =>
                              handleUpdateModelRow(row.rowId, 'disabled', e.target.checked)
                            }
                            className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-800 text-amber-500 focus:ring-amber-500/40"
                          />
                          <span>Off</span>
                        </label>

                        <button
                          type="button"
                          onClick={() => handleRemoveModelRow(row.rowId)}
                          title="Hapus baris model"
                          className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </form>

        {/* Modal Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-slate-800 bg-slate-900/95 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-slate-800 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="submit"
            form="provider-upsert-form"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-5 py-2 text-xs font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Menyimpan...
              </>
            ) : (
              <>
                <Save className="h-3.5 w-3.5" />
                {isEditMode ? 'Simpan Perubahan' : 'Simpan Provider'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
