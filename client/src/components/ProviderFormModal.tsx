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
  EyeOff,
  Wifi,
  CheckCircle2,
  XCircle,
  Settings2,
  ChevronDown,
  ChevronUp,
  FileJson
} from 'lucide-react';
import type {
  ExtendedProviderMeta,
  NormalizedProvider,
  OpenCodeModelConfig,
  OpenCodeProviderConfig,
  TestConnectionResult,
  ToastVariant,
  UpsertProviderPayload
} from '../types';
import { ApiError, UnauthorizedError, testProviderConnection, upsertProvider } from '../lib/api';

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
  advancedOpen: boolean;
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

const DEFAULT_V2_PACKAGE = 'aisdk:@ai-sdk/openai-compatible';

const V2_PACKAGE_PRESETS = [
  { label: 'OpenAI-Compatible', value: 'aisdk:@ai-sdk/openai-compatible' },
  { label: 'Anthropic', value: 'aisdk:@ai-sdk/anthropic' },
  { label: 'Google', value: 'aisdk:@ai-sdk/google' },
  { label: 'OpenAI', value: 'aisdk:@ai-sdk/openai' }
] as const;

function normalizeV2Package(rawPackage?: string, rawNpm?: string): string {
  const candidate = (rawPackage?.trim() || rawNpm?.trim() || '').trim();
  if (!candidate) return DEFAULT_V2_PACKAGE;
  if (/^[a-z][a-z0-9+.-]*:/i.test(candidate)) return candidate;
  if (candidate.startsWith('@') || candidate.includes('/')) {
    return `aisdk:${candidate}`;
  }
  return candidate;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractEnvRef(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  const match = /^\{env:([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(trimmed) ?? /^env:([A-Za-z_][A-Za-z0-9_]*)$/.exec(trimmed);
  return match?.[1];
}

function createEmptyModelRow(): ModelRowState {
  return {
    rowId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    key: '',
    name: '',
    modelID: '',
    disabled: false,
    advancedOpen: false
  };
}

function getConnectionResultTitle(result: TestConnectionResult): string {
  if (result.success) return 'Koneksi berhasil';
  if (result.statusCode === 401) return '401 Unauthorized';
  if (result.statusCode === 403) return '403 Forbidden';
  if (result.statusCode === 404) return '404 Not Found';
  if (result.statusCode && result.statusCode >= 500) return `${result.statusCode} Server Error`;
  if (result.statusCode) return `HTTP ${result.statusCode}`;
  if (result.message.toLowerCase().includes('timeout')) return 'Timeout';
  return 'Koneksi gagal';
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
  const [packageName, setPackageName] = useState(DEFAULT_V2_PACKAGE);
  const [jsonImportOpen, setJsonImportOpen] = useState(false);
  const [jsonImportText, setJsonImportText] = useState('');
  const [jsonImportError, setJsonImportError] = useState<string | null>(null);
  const [jsonImportNotice, setJsonImportNotice] = useState<string | null>(null);
  const [tagsInput, setTagsInput] = useState('');
  const [creditUsed, setCreditUsed] = useState('');
  const [creditLimit, setCreditLimit] = useState('');
  const [creditCurrency, setCreditCurrency] = useState('$');
  const [creditResetAt, setCreditResetAt] = useState('');
  const [notes, setNotes] = useState('');
  const [models, setModels] = useState<ModelRowState[]>([createEmptyModelRow()]);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [connectionResult, setConnectionResult] = useState<TestConnectionResult | null>(null);

  useEffect(() => {
    if (!open) return;

    setFormError(null);
    setConnectionResult(null);
    setShowApiKey(false);
    setApiKey('');
    setJsonImportOpen(false);
    setJsonImportText('');
    setJsonImportError(null);
    setJsonImportNotice(null);

    if (provider) {
      setId(provider.id);
      setIdTouched(true);
      setName(provider.name);
      setActive(provider.active);
      setBaseURL(provider.baseURL ?? '');
      setDashboardUrl(provider.dashboardUrl || provider.meta?.dashboardUrl || '');
      setEnvVarName(provider.envVarName ?? '');
      setPackageName(normalizeV2Package(provider.package ?? provider.config?.package, provider.npm ?? provider.config?.npm));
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
            modelID: m.modelID === m.key ? '' : m.modelID,
            disabled: m.disabled,
            advancedOpen: m.name !== m.key || m.modelID !== m.key,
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
      setPackageName(DEFAULT_V2_PACKAGE);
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

  const importableModels = (connectionResult?.detectedModels ?? []).filter(
    (modelId) => !models.some((model) => model.key.trim() === modelId)
  );

  const handleNameChange = (value: string) => {
    setName(value);
    setConnectionResult(null);
    if (!isEditMode && !idTouched) {
      setId(slugifyId(value));
    }
  };

  const handleTestConnection = async () => {
    setTestingConnection(true);
    setConnectionResult(null);

    try {
      const firstModel = models.find((model) => model.modelID.trim() || model.key.trim());
      const result = await testProviderConnection({
        baseURL: baseURL.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(id.trim() ? { providerId: id.trim() } : {}),
        ...(envVarName.trim() ? { envVarName: envVarName.trim() } : {}),
        ...(firstModel ? { testModel: firstModel.modelID.trim() || firstModel.key.trim() } : {}),
        ...(packageName.trim() ? { packageName: normalizeV2Package(packageName) } : {})
      });
      setConnectionResult(result);
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }

      setConnectionResult({
        success: false,
        latencyMs: 0,
        ...(error instanceof ApiError ? { statusCode: error.status } : {}),
        message: error instanceof Error ? error.message : 'Gagal menguji koneksi provider.'
      });
    } finally {
      setTestingConnection(false);
    }
  };

  const importDetectedModels = () => {
    const detectedModels = connectionResult?.detectedModels ?? [];
    setModels((current) => {
      const existingKeys = new Set(current.map((model) => model.key.trim()));
      const newModels = detectedModels
        .filter((modelId) => !existingKeys.has(modelId))
        .map((modelId, index) => ({
          rowId: `detected-${Date.now()}-${index}`,
          key: modelId,
          name: modelId,
          modelID: '',
          disabled: false,
          advancedOpen: false
        }));
      return [...current, ...newModels];
    });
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

  const handleMainModelChange = (rowId: string, value: string) => {
    setModels((current) =>
      current.map((row) => {
        if (row.rowId !== rowId) return row;
        const modelID =
          row.modelID.trim() === row.key.trim() || row.modelID.trim() === value.trim()
            ? ''
            : row.modelID;
        return { ...row, key: value, name: value, modelID };
      })
    );
  };

  const handleDisplayNameChange = (rowId: string, value: string) => {
    setModels((current) =>
      current.map((row) =>
        row.rowId === rowId ? { ...row, name: value || row.key } : row
      )
    );
  };

  const handleUpstreamModelIdChange = (rowId: string, value: string) => {
    setModels((current) =>
      current.map((row) =>
        row.rowId === rowId
          ? { ...row, modelID: value.trim() === row.key.trim() ? '' : value }
          : row
      )
    );
  };

  const handleImportProviderJson = () => {
    setJsonImportError(null);
    setJsonImportNotice(null);

    const trimmed = jsonImportText.trim();
    if (!trimmed) {
      setJsonImportError('Tempel objek JSON provider terlebih dahulu.');
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      setJsonImportError('Format JSON tidak valid. Periksa tanda kutip dan koma.');
      return;
    }

    if (!isPlainRecord(parsed)) {
      setJsonImportError('JSON harus berupa objek konfigurasi provider.');
      return;
    }

    let extractedId: string | undefined;
    let providerObj: Record<string, unknown> = parsed;

    // Dukung format { "providers": { "<id>": { ... } } } atau { "provider": { "<id>": { ... } } }
    const wrapper = isPlainRecord(parsed.providers)
      ? parsed.providers
      : isPlainRecord(parsed.provider)
        ? parsed.provider
        : undefined;
    if (wrapper) {
      const firstEntry = Object.entries(wrapper).find(([, val]) => isPlainRecord(val));
      if (!firstEntry) {
        setJsonImportError('Objek providers kosong.');
        return;
      }
      extractedId = firstEntry[0];
      providerObj = firstEntry[1] as Record<string, unknown>;
    } else {
      // Dukung format { "<providerId>": { "npm": ..., "models": ... } }
      const keys = Object.keys(parsed);
      const looksLikeDirectConfig =
        'package' in parsed ||
        'npm' in parsed ||
        'settings' in parsed ||
        'options' in parsed ||
        'baseURL' in parsed ||
        'models' in parsed;
      if (!looksLikeDirectConfig && keys.length === 1 && isPlainRecord(parsed[keys[0]])) {
        extractedId = keys[0];
        providerObj = parsed[keys[0]] as Record<string, unknown>;
      }
    }

    const conversions: string[] = [];

    if (extractedId && !isEditMode) {
      setId(extractedId);
      setIdTouched(true);
    }
    if (typeof providerObj.name === 'string' && providerObj.name.trim()) {
      setName(providerObj.name.trim());
    } else if (extractedId && !name.trim()) {
      setName(extractedId);
    }

    const rawPkg = typeof providerObj.package === 'string' ? providerObj.package.trim() : undefined;
    const rawNpm = typeof providerObj.npm === 'string' ? providerObj.npm.trim() : undefined;
    const normalizedPkg = normalizeV2Package(rawPkg, rawNpm);
    setPackageName(normalizedPkg);
    if (rawNpm && !rawPkg) {
      conversions.push(`npm → package: "${normalizedPkg}"`);
    } else if (rawPkg && rawPkg !== normalizedPkg) {
      conversions.push(`package dinormalkan → "${normalizedPkg}"`);
    }

    const settingsObj = isPlainRecord(providerObj.settings) ? providerObj.settings : undefined;
    const optionsObj = isPlainRecord(providerObj.options) ? providerObj.options : undefined;
    const extractedBaseURL =
      (typeof settingsObj?.baseURL === 'string' && settingsObj.baseURL.trim()) ||
      (typeof optionsObj?.baseURL === 'string' && optionsObj.baseURL.trim()) ||
      (typeof providerObj.baseURL === 'string' && providerObj.baseURL.trim()) ||
      '';
    if (extractedBaseURL) {
      setBaseURL(extractedBaseURL);
    }

    const rawApiKey =
      (typeof settingsObj?.apiKey === 'string' && settingsObj.apiKey.trim()) ||
      (typeof optionsObj?.apiKey === 'string' && optionsObj.apiKey.trim()) ||
      (typeof providerObj.apiKey === 'string' && providerObj.apiKey.trim()) ||
      '';
    const envArray = Array.isArray(providerObj.env)
      ? providerObj.env.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      : [];
    const envRefFromKey = extractEnvRef(rawApiKey);
    const extractedEnvVar = envArray[0]?.trim() || envRefFromKey;
    if (extractedEnvVar) {
      setEnvVarName(extractedEnvVar);
    }
    if (rawApiKey && !envRefFromKey) {
      setApiKey(rawApiKey);
    }

    if (isPlainRecord(providerObj.models)) {
      let convertedModelIdCount = 0;
      const importedRows: ModelRowState[] = Object.entries(providerObj.models).map(
        ([mKey, rawModel], idx) => {
          const modelRec: OpenCodeModelConfig = isPlainRecord(rawModel)
            ? { ...(rawModel as OpenCodeModelConfig) }
            : {};
          const resolvedModelID =
            (typeof modelRec.modelID === 'string' && modelRec.modelID.trim()) ||
            (typeof modelRec.id === 'string' && modelRec.id.trim()) ||
            mKey;
          if (!modelRec.modelID && modelRec.id) {
            convertedModelIdCount += 1;
          }
          delete modelRec.id;
          modelRec.modelID = resolvedModelID;

          const resolvedName =
            (typeof modelRec.name === 'string' && modelRec.name.trim()) || mKey;

          return {
            rowId: `import-${Date.now()}-${idx}`,
            key: mKey,
            name: resolvedName,
            modelID: resolvedModelID === mKey ? '' : resolvedModelID,
            disabled: Boolean(modelRec.disabled),
            advancedOpen: resolvedName !== mKey || resolvedModelID !== mKey,
            raw: modelRec
          };
        }
      );

      if (importedRows.length > 0) {
        setModels(importedRows);
      }
      if (convertedModelIdCount > 0) {
        conversions.push(`${convertedModelIdCount} model id → modelID`);
      }
    }

    setConnectionResult(null);
    setJsonImportNotice(
      conversions.length > 0
        ? `Berhasil diimpor & dikonversi ke OpenCode V2 (${conversions.join(', ')}).`
        : 'Konfigurasi provider berhasil diimpor ke form.'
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
    const normalizedPackage = normalizeV2Package(packageName);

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
        modelID: mId || mKey
      };
      delete entry.id;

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
      package: normalizedPackage,
      ...(trimmedEnvVar ? { env: [trimmedEnvVar] } : {}),
      ...(trimmedBaseURL ? { baseURL: trimmedBaseURL } : {}),
      ...(Object.keys(nextSettings).length > 0 ? { settings: nextSettings } : {}),
      models: modelsRecord
    };

    delete config.npm;
    delete config.apiKey;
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
      dashboardUrl: trimmedDashboardUrl,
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
      className="bg-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-overlay">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-line bg-surface px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-primary/15 text-primary dark:text-[#C4B5FD]">
              <Server className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="provider-form-title" className="text-base font-semibold text-ink">
                {isEditMode ? `Edit Provider: ${provider?.name}` : 'Tambah Provider Baru'}
              </h2>
              <p className="text-xs text-ink-secondary">
                Konfigurasi akan disimpan dan disinkronkan via POST /api/providers
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Tutup modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-canvas text-ink-secondary transition hover:border-line-hover hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form Body */}
        <form id="provider-upsert-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-md border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{formError}</span>
            </div>
          )}

          {/* Paste / Import JSON Provider (Auto-Convert Legacy → OpenCode V2) */}
          <section className="rounded-md border border-slate-800/90 bg-slate-950/50">
            <button
              type="button"
              onClick={() => setJsonImportOpen((prev) => !prev)}
              aria-expanded={jsonImportOpen}
              className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-medium text-slate-300 transition hover:text-cyan-300"
            >
              <span className="inline-flex items-center gap-2">
                <FileJson className="h-3.5 w-3.5 text-cyan-400" />
                <span>Paste / Impor JSON Provider (Auto-konversi ke OpenCode V2)</span>
              </span>
              {jsonImportOpen ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </button>

            {jsonImportOpen && (
              <div className="space-y-2.5 border-t border-slate-800/80 px-4 py-3">
                <textarea
                  rows={4}
                  value={jsonImportText}
                  onChange={(e) => {
                    setJsonImportText(e.target.value);
                    setJsonImportError(null);
                    setJsonImportNotice(null);
                  }}
                  placeholder='{"npm": "@ai-sdk/openai-compatible", "settings": {"baseURL": "https://api.example.com/v1"}, "models": {"gpt-4o": {"id": "gpt-4o", "name": "GPT-4o"}}}'
                  className="w-full resize-y rounded-lg border border-slate-700/80 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500"
                />

                {jsonImportError && (
                  <p className="flex items-center gap-1.5 text-[11px] text-rose-300">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>{jsonImportError}</span>
                  </p>
                )}

                {jsonImportNotice && (
                  <p className="flex items-center gap-1.5 text-[11px] text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{jsonImportNotice}</span>
                  </p>
                )}

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Otomatis mengubah <code className="font-mono text-slate-400">npm</code> →{' '}
                    <code className="font-mono text-cyan-400">package: &quot;aisdk:...&quot;</code>{' '}
                    dan <code className="font-mono text-slate-400">id</code> →{' '}
                    <code className="font-mono text-cyan-400">modelID</code>.
                  </span>
                  <button
                    type="button"
                    onClick={handleImportProviderJson}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/25"
                  >
                    <FileJson className="h-3.5 w-3.5" />
                    <span>Impor &amp; Konversi</span>
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Basic Info */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium text-slate-200">Informasi utama</h3>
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
                  className="w-full rounded-md border border-slate-700/80 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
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
                    setConnectionResult(null);
                  }}
                  placeholder="cth. openrouter-prod"
                  className="w-full rounded-md border border-slate-700/80 bg-slate-950/80 px-3 py-2 font-mono text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Base URL</label>
                <input
                  type="url"
                  value={baseURL}
                  onChange={(e) => {
                    setBaseURL(e.target.value);
                    setConnectionResult(null);
                  }}
                  placeholder="https://api.example.com/v1"
                  className="w-full rounded-md border border-slate-700/80 bg-slate-950/80 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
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
                  className="w-full rounded-md border border-slate-700/80 bg-slate-950/80 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Env Var Name
                </label>
                <input
                  type="text"
                  value={envVarName}
                  onChange={(e) => {
                    setEnvVarName(e.target.value);
                    setConnectionResult(null);
                  }}
                  placeholder="cth. OPENAI_API_KEY"
                  className="w-full rounded-md border border-slate-700/80 bg-slate-950/80 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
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
                    onChange={(e) => {
                      setApiKey(e.target.value);
                      setConnectionResult(null);
                    }}
                    placeholder={isEditMode ? '•••••••• (biarkan kosong)' : 'sk-...'}
                    autoComplete="off"
                    className="w-full rounded-md border border-slate-700/80 bg-slate-950/80 py-2 pl-3 pr-9 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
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
                <p className="mt-1 text-[11px] text-slate-500">
                  Nilai API key disimpan di file <code className="font-mono text-slate-400">.env</code>;{' '}
                  <code className="font-mono text-slate-400">opencode.json</code> hanya menyimpan referensi{' '}
                  <code className="font-mono text-cyan-400/90">
                    {`{env:${envVarName.trim() || `${(id.trim() || 'PROVIDER').toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`}}`}
                  </code>
                  .
                </p>
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={!baseURL.trim() || testingConnection || submitting}
                  className="btn-secondary mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {testingConnection ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wifi className="h-3.5 w-3.5" />
                  )}
                  {testingConnection ? 'Menguji...' : 'Uji Koneksi'}
                </button>
                {connectionResult && (
                  <div
                    role="status"
                    className={`mt-2 rounded-lg border px-3 py-2 text-xs ${
                      connectionResult.success
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                        : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-medium">
                      {connectionResult.success ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>{getConnectionResultTitle(connectionResult)}</span>
                    </div>
                    <p className="mt-1 break-words">
                      {connectionResult.message}
                      {connectionResult.success && ` · ${connectionResult.latencyMs} ms`}
                    </p>
                    {connectionResult.success && (connectionResult.detectedModels?.length ?? 0) > 0 && (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          Terdeteksi {connectionResult.detectedModels?.length ?? 0} model.
                        </span>
                        <button
                          type="button"
                          onClick={importDetectedModels}
                          disabled={importableModels.length === 0}
                          className="rounded-md border border-emerald-400/30 px-2 py-1 font-medium text-emerald-200 transition hover:bg-emerald-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Impor {importableModels.length} Model
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Package (OpenCode V2)
                </label>
                <input
                  type="text"
                  value={packageName}
                  onChange={(e) => setPackageName(e.target.value)}
                  placeholder={DEFAULT_V2_PACKAGE}
                  className="w-full rounded-md border border-slate-700/80 bg-slate-950/80 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
                />
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  {V2_PACKAGE_PRESETS.map((preset) => {
                    const isSelected = packageName.trim() === preset.value;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => setPackageName(preset.value)}
                        title={preset.value}
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition ${
                          isSelected
                            ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                            : 'border-slate-700/80 bg-slate-900 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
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
                  className="w-full rounded-md border border-slate-700/80 bg-slate-950/80 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
                />
              </div>
            </div>
          </section>

          {/* Manual Credits & Notes */}
          <section className="space-y-3 rounded-md border border-slate-800/80 bg-slate-950/40 p-4">
            <h3 className="text-sm font-medium text-slate-200">
              Catatan dan limit manual (opsional)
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
                <h3 className="text-sm font-medium text-slate-200">
                  Daftar model ({models.length})
                </h3>
              </div>

              <button
                type="button"
                onClick={handleAddModelRow}
                className="btn-secondary inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Model
              </button>
            </div>

            {models.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-800 px-4 py-6 text-center text-xs text-slate-500">
                Belum ada model. Klik &quot;Tambah Model&quot; untuk menambahkan baris model.
              </div>
            ) : (
              <div className="space-y-2.5">
                {models.map((row, index) => (
                  <div
                    key={row.rowId}
                    className={`rounded-md border p-3 transition ${
                      row.disabled
                        ? 'border-dashed border-slate-800 bg-slate-950/30'
                        : 'border-slate-800 bg-slate-950/70'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2.5">
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-400">
                            MODEL ID / KEY #{index + 1} <span className="text-rose-400">*</span>
                          </label>
                          <input
                            type="text"
                            value={row.key}
                            onChange={(e) => handleMainModelChange(row.rowId, e.target.value)}
                            placeholder="cth. anthropic/claude-sonnet"
                            className="w-full rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500"
                          />
                        </div>

                        <div className="flex items-center gap-2 pb-0.5">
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
                            aria-label="Hapus baris model"
                            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateModelRow(row.rowId, 'advancedOpen', !row.advancedOpen)
                        }
                        aria-expanded={row.advancedOpen}
                        className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[11px] text-slate-400 transition hover:bg-slate-800 hover:text-cyan-300"
                      >
                        <Settings2 className="h-3 w-3" />
                        <span>Alias / Model ID</span>
                        {row.advancedOpen ? (
                          <ChevronUp className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        )}
                      </button>

                      {row.advancedOpen && (
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-400">
                              Display Name
                            </label>
                            <input
                              type="text"
                              value={row.name === row.key ? '' : row.name}
                              onChange={(e) =>
                                handleDisplayNameChange(row.rowId, e.target.value)
                              }
                              placeholder="Sama dengan key"
                              className="w-full rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-400">
                              Upstream Model ID
                            </label>
                            <input
                              type="text"
                              value={row.modelID}
                              onChange={(e) =>
                                handleUpstreamModelIdChange(row.rowId, e.target.value)
                              }
                              placeholder="Sama dengan key"
                              className="w-full rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </form>

        {/* Modal Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-line bg-surface px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="btn-secondary rounded-lg px-4 py-2 text-xs font-medium disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="submit"
            form="provider-upsert-form"
            disabled={submitting}
            className="btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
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
