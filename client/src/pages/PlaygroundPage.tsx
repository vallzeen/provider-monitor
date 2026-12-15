import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlaskConical, Loader2, Play, Plus, Trash2 } from 'lucide-react';
import { extractReplyText, summarizeRawJsonResponse } from '../../../shared/extractReplyText';
import type {
  GeminiAccountViewModel,
  NormalizedProvider,
  PlaygroundCompareResult,
  PlaygroundTarget,
  ToastVariant
} from '../types';
import {
  ApiError,
  UnauthorizedError,
  fetchGeminiAccounts,
  fetchProviders,
  testModelTarget
} from '../lib/api';
import { formatLatency } from '../lib/format';
import { StatusBadge } from '../components/StatusBadge';

interface PlaygroundPageProps {
  onUnauthorized: () => void;
  onToast: (title: string, variant: ToastVariant, description?: string) => void;
}

interface Slot {
  source: 'opencode' | 'gemini';
  providerId: string;
  modelKey: string;
}

interface ColumnRunItem {
  id: string;
  source: 'opencode' | 'gemini';
  providerId: string;
  providerName: string;
  modelKey: string;
  status: 'running' | 'done';
  startedAt: number;
  result?: PlaygroundCompareResult;
}

const EMPTY_SLOT: Slot = { source: 'opencode', providerId: '', modelKey: '' };

function resolveResultDisplayText(result: PlaygroundCompareResult): string {
  if (!result.success) {
    return result.errorMessage || 'Terjadi kesalahan tanpa pesan.';
  }
  const directText = result.text?.trim();
  if (directText) return directText;
  const extracted = extractReplyText(result);
  if (extracted) return extracted;
  return summarizeRawJsonResponse(result);
}

export const PlaygroundPage: React.FC<PlaygroundPageProps> = ({ onUnauthorized, onToast }) => {
  const [providers, setProviders] = useState<NormalizedProvider[]>([]);
  const [accounts, setAccounts] = useState<GeminiAccountViewModel[]>([]);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [slots, setSlots] = useState<Slot[]>([{ ...EMPTY_SLOT }, { ...EMPTY_SLOT }]);
  const [prompt, setPrompt] = useState('Jelaskan dalam dua kalimat mengapa monitoring provider penting.');
  const [runItems, setRunItems] = useState<ColumnRunItem[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const runIdRef = useRef(0);

  const loadOptions = useCallback(async () => {
    setLoadingOptions(true);
    try {
      const [providerList, accountList] = await Promise.all([fetchProviders(), fetchGeminiAccounts()]);
      setProviders(providerList);
      setAccounts(accountList);
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      onToast('Gagal memuat target', 'error', error instanceof Error ? error.message : undefined);
    } finally {
      setLoadingOptions(false);
    }
  }, [onToast, onUnauthorized]);

  useEffect(() => {
    void loadOptions();
  }, [loadOptions]);

  const runningCount = useMemo(
    () => runItems.filter((item) => item.status === 'running').length,
    [runItems]
  );
  const running = runningCount > 0;
  const completedCount = runItems.length - runningCount;

  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 100);
    return () => window.clearInterval(interval);
  }, [running]);

  const opencodeOptions = useMemo(
    () =>
      providers
        .filter((provider) => provider.models.length > 0)
        .map((provider) => ({
          id: provider.id,
          name: provider.name,
          models: provider.models.map((model) => ({ key: model.key, name: model.name }))
        })),
    [providers]
  );

  const geminiOptions = useMemo(
    () =>
      accounts.map((account) => ({
        id: account.id,
        name: account.label,
        models: account.models
      })),
    [accounts]
  );

  const updateSlot = (index: number, patch: Partial<Slot>) => {
    setSlots((prev) =>
      prev.map((slot, slotIndex) => {
        if (slotIndex !== index) return slot;
        const next = { ...slot, ...patch };
        if (patch.source && patch.source !== slot.source) {
          next.providerId = '';
          next.modelKey = '';
        }
        if (patch.providerId !== undefined) {
          next.modelKey = '';
        }
        return next;
      })
    );
  };

  const optionsForSlot = (slot: Slot) =>
    slot.source === 'gemini' ? geminiOptions : opencodeOptions;

  const modelsForSlot = (slot: Slot) => {
    const options = optionsForSlot(slot);
    return options.find((option) => option.id === slot.providerId)?.models ?? [];
  };

  const resolveProviderName = (target: PlaygroundTarget): string => {
    const options = target.source === 'gemini' ? geminiOptions : opencodeOptions;
    return options.find((option) => option.id === target.providerId)?.name ?? target.providerId;
  };

  const filledTargets: PlaygroundTarget[] = slots
    .filter((slot) => slot.providerId && slot.modelKey)
    .map((slot) => ({ source: slot.source, providerId: slot.providerId, modelKey: slot.modelKey }));

  const canRun = filledTargets.length >= 2 && prompt.trim().length > 0 && !running;

  const run = () => {
    if (!canRun) return;

    const trimmedPrompt = prompt.trim();
    const currentRunId = ++runIdRef.current;
    const runStartedAt = Date.now();
    const initialItems: ColumnRunItem[] = filledTargets.map((target, index) => ({
      id: `${currentRunId}-${target.source}-${target.providerId}-${target.modelKey}-${index}`,
      source: target.source,
      providerId: target.providerId,
      providerName: resolveProviderName(target),
      modelKey: target.modelKey,
      status: 'running',
      startedAt: runStartedAt
    }));

    setNowMs(runStartedAt);
    setRunItems(initialItems);

    let finished = 0;
    let failed = 0;
    let unauthorizedHandled = false;
    const total = initialItems.length;

    // Eksekusi paralel dan independen per kolom — siapa selesai duluan langsung merender hasilnya.
    initialItems.forEach((item, index) => {
      void (async () => {
        const itemStartedPerf = performance.now();
        let columnResult: PlaygroundCompareResult;

        try {
          columnResult = await testModelTarget({
            source: item.source,
            providerId: item.providerId,
            modelKey: item.modelKey,
            prompt: trimmedPrompt
          });
        } catch (error) {
          const fallbackLatency = Math.round(performance.now() - itemStartedPerf);
          if (error instanceof UnauthorizedError) {
            if (!unauthorizedHandled && runIdRef.current === currentRunId) {
              unauthorizedHandled = true;
              onUnauthorized();
            }
            columnResult = {
              source: item.source,
              providerId: item.providerId,
              providerName: item.providerName,
              modelKey: item.modelKey,
              success: false,
              latencyMs: fallbackLatency,
              statusCode: 401,
              errorMessage: error.message
            };
          } else {
            columnResult = {
              source: item.source,
              providerId: item.providerId,
              providerName: item.providerName,
              modelKey: item.modelKey,
              success: false,
              latencyMs: fallbackLatency,
              ...(error instanceof ApiError ? { statusCode: error.status } : {}),
              errorMessage: error instanceof Error ? error.message : 'Gagal menguji model.'
            };
          }
        }

        if (runIdRef.current !== currentRunId) return;

        if (!columnResult.success) {
          failed += 1;
        }
        finished += 1;

        setRunItems((prev) =>
          prev.map((entry, entryIndex) =>
            entryIndex === index
              ? {
                  ...entry,
                  providerName: columnResult.providerName || entry.providerName,
                  status: 'done',
                  result: columnResult
                }
              : entry
          )
        );

        if (finished === total && !unauthorizedHandled) {
          const totalElapsedMs = Date.now() - runStartedAt;
          onToast(
            failed === 0 ? 'Perbandingan selesai' : `${failed} model gagal`,
            failed === 0 ? 'success' : 'info',
            `${total} model diuji dalam ${formatLatency(totalElapsedMs)}.`
          );
        }
      })();
    });
  };

  return (
    <div className="space-y-5">
      <div>
        <p className="label-caps">Eksperimen Model</p>
        <h1 className="mt-1 text-xl font-semibold tracking-tight text-ink">Model Playground</h1>
        <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
          Bandingkan 2 sampai 3 model secara paralel dengan prompt yang sama.
        </p>
      </div>

      <div className="card p-4">
        <label className="block">
          <span className="label-caps">Prompt</span>
          <textarea
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            rows={3}
            className="field mt-1.5 resize-y leading-relaxed"
            placeholder="Tulis prompt yang akan dikirim ke semua model..."
          />
        </label>

        <div className="mt-4 flex items-center justify-between">
          <span className="label-caps">Target Model</span>
          <div className="flex items-center gap-2">
            {slots.length > 2 && (
              <button
                type="button"
                onClick={() => setSlots((prev) => prev.slice(0, -1))}
                className="btn-ghost inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                Kurangi kolom
              </button>
            )}
            {slots.length < 3 && (
              <button
                type="button"
                onClick={() => setSlots((prev) => [...prev, { ...EMPTY_SLOT }])}
                className="btn-ghost inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                Tambah kolom
              </button>
            )}
          </div>
        </div>

        <div className={`mt-2 grid grid-cols-1 gap-3 ${slots.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
          {slots.map((slot, index) => {
            const options = optionsForSlot(slot);
            const models = modelsForSlot(slot);
            return (
              <div key={index} className="rounded-lg border border-line bg-canvas p-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                    Kolom {index + 1}
                  </span>
                  <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] font-medium text-ink-muted">
                    {slot.source === 'gemini' ? 'Gemini' : 'OpenCode'}
                  </span>
                </div>
                <label className="mt-2 block">
                  <span className="sr-only">Sumber model {index + 1}</span>
                  <select
                    value={slot.source}
                    onChange={(event) =>
                      updateSlot(index, { source: event.target.value as Slot['source'] })
                    }
                    className="field"
                  >
                    <option value="opencode">OpenCode Provider</option>
                    <option value="gemini">Google Gemini</option>
                  </select>
                </label>
                <label className="mt-2 block">
                  <span className="sr-only">Provider {index + 1}</span>
                  <select
                    value={slot.providerId}
                    onChange={(event) => updateSlot(index, { providerId: event.target.value })}
                    className="field"
                    disabled={loadingOptions}
                  >
                    <option value="">Pilih provider</option>
                    {options.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="mt-2 block">
                  <span className="sr-only">Model {index + 1}</span>
                  <select
                    value={slot.modelKey}
                    onChange={(event) => updateSlot(index, { modelKey: event.target.value })}
                    className="field"
                    disabled={!slot.providerId}
                  >
                    <option value="">Pilih model</option>
                    {models.map((model) => (
                      <option key={model.key} value={model.key}>
                        {model.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] text-ink-secondary">
            {filledTargets.length} target siap diuji. Minimal 2 target terisi.
          </p>
          <button
            type="button"
            onClick={run}
            disabled={!canRun}
            className="btn-amber inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60"
          >
            {running ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {running
              ? `Menjalankan... (${completedCount}/${runItems.length})`
              : 'Jalankan Perbandingan'}
          </button>
        </div>
      </div>

      {runItems.length > 0 ? (
        <div className={`grid grid-cols-1 gap-4 ${runItems.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
          {runItems.map((item) => {
            const isItemRunning = item.status === 'running';
            const result = item.result;
            const liveElapsedMs = Math.max(0, nowMs - item.startedAt);

            return (
              <article key={item.id} className="card flex h-full flex-col p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-ink">{item.providerName}</p>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-ink-secondary">
                      {item.modelKey}
                    </p>
                  </div>
                  {isItemRunning ? (
                    <span className="badge-warn inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium leading-5">
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      <span className="whitespace-nowrap">Menguji...</span>
                    </span>
                  ) : (
                    <StatusBadge
                      label={result?.success ? 'Berhasil' : 'Gagal'}
                      tone={result?.success ? 'online' : 'offline'}
                      dot={false}
                    />
                  )}
                </div>

                <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-ink-secondary">
                  <span>
                    {isItemRunning
                      ? formatLatency(liveElapsedMs)
                      : formatLatency(result?.latencyMs)}
                  </span>
                  {isItemRunning ? (
                    <span className="text-[11px] text-ink-muted">Menunggu respons...</span>
                  ) : (
                    result?.statusCode !== undefined && <span>HTTP {result.statusCode}</span>
                  )}
                </div>

                <div className="mt-3 flex-1 overflow-hidden rounded-lg border border-line bg-canvas p-3">
                  {isItemRunning ? (
                    <div className="flex min-h-[7rem] flex-col items-center justify-center gap-2 text-center text-ink-secondary">
                      <Loader2 className="h-5 w-5 animate-spin text-amber-500" aria-hidden="true" />
                      <p className="text-[11px]">Menguji model secara paralel...</p>
                    </div>
                  ) : (
                    <p className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words text-[11px] leading-relaxed text-ink">
                      {result ? resolveResultDisplayText(result) : 'Tidak ada hasil.'}
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="card flex flex-col items-center justify-center px-6 py-12 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-soft text-amber-500">
            <FlaskConical className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="mt-3 text-sm font-semibold text-ink">Belum ada hasil perbandingan</p>
          <p className="mt-1 max-w-md text-sm leading-relaxed text-ink-secondary">
            Pilih dua model atau lebih, lalu jalankan prompt yang sama untuk membandingkan jawaban dan latensi.
          </p>
        </div>
      )}
    </div>
  );
};
