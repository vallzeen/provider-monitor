import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Play, X, XCircle } from 'lucide-react';
import type { TestModelMessageResult, TestGeminiModelResult, ToastVariant } from '../types';
import {
  ApiError,
  UnauthorizedError,
  testGeminiAccountModel,
  testProviderModelMessage
} from '../lib/api';
import { extractReplyText, summarizeRawJsonResponse } from '../../../shared/extractReplyText';
import { formatLatency } from '../lib/format';

interface TestDockProps {
  open: boolean;
  source: 'opencode' | 'gemini';
  providerId: string;
  providerName: string;
  modelKey: string;
  onClose: () => void;
  onUnauthorized: () => void;
  onToast: (title: string, variant: ToastVariant, description?: string) => void;
  onTested?: () => void;
}

type Result = TestModelMessageResult | TestGeminiModelResult;

const DEFAULT_PROMPT = 'Balas dengan satu kalimat singkat: koneksi model berhasil.';

export const TestDock: React.FC<TestDockProps> = ({
  open,
  source,
  providerId,
  providerName,
  modelKey,
  onClose,
  onUnauthorized,
  onToast,
  onTested
}) => {
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (open) {
      setResult(null);
      setSending(false);
    }
  }, [open, providerId, modelKey]);

  if (!open) return null;

  const runTest = async () => {
    const trimmed = prompt.trim();
    if (!trimmed) return;
    setSending(true);
    setResult(null);
    try {
      const response =
        source === 'gemini'
          ? await testGeminiAccountModel({ accountId: providerId, modelKey, prompt: trimmed })
          : await testProviderModelMessage({ providerId, modelKey, prompt: trimmed });
      setResult(response);
      if (response.success) {
        onToast('Model merespons', 'success', `${modelKey} membalas dalam ${formatLatency(response.latencyMs)}.`);
      } else {
        onToast('Model gagal merespons', 'error', response.errorMessage ?? 'Permintaan model gagal.');
      }
      onTested?.();
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      setResult({
        success: false,
        latencyMs: 0,
        statusCode: error instanceof ApiError ? error.status : undefined,
        errorMessage: error instanceof Error ? error.message : 'Gagal menguji model.'
      });
      onToast('Gagal menguji model', 'error', error instanceof Error ? error.message : undefined);
    } finally {
      setSending(false);
    }
  };

  return (
    <aside
      className="dock-enter fixed inset-y-0 right-0 z-40 flex w-full max-w-sm flex-col border-l border-line bg-surface shadow-overlay"
      aria-label="Panel uji model"
    >
      <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3.5">
        <div className="min-w-0">
          <p className="label-caps">Uji Model</p>
          <h2 className="mt-1 truncate text-sm font-semibold text-ink">{providerName}</h2>
          <p className="mt-0.5 truncate font-mono text-[11px] text-ink-secondary">{modelKey}</p>
        </div>
        <button type="button" onClick={onClose} className="icon-btn shrink-0" aria-label="Tutup panel uji">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        <label className="block">
          <span className="label-caps">Prompt</span>
          <textarea
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            rows={4}
            className="field mt-1.5 resize-y leading-relaxed"
            placeholder="Tulis prompt uji..."
          />
        </label>

        <button
          type="button"
          onClick={runTest}
          disabled={sending || !prompt.trim()}
          className="btn-amber inline-flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-60"
        >
          {sending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {sending ? 'Mengirim...' : 'Kirim Uji'}
        </button>

        {result && (
          <div
            className={`rounded-lg border p-3 ${
              result.success ? 'badge-online' : 'badge-offline'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-semibold">
              {result.success ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{result.success ? 'Berhasil' : 'Gagal'}</span>
              <span className="ml-auto font-mono text-[11px]">
                {formatLatency(result.latencyMs)}
              </span>
            </div>
            {result.statusCode !== undefined && (
              <p className="mt-1 font-mono text-[11px] opacity-80">HTTP {result.statusCode}</p>
            )}
            <p className="mt-2 whitespace-pre-wrap break-words text-[11px] leading-relaxed">
              {result.success
                ? result.replyText?.trim() ||
                  extractReplyText(result) ||
                  summarizeRawJsonResponse(result)
                : result.errorMessage || 'Terjadi kesalahan tanpa pesan.'}
            </p>
          </div>
        )}

        <p className="text-xs leading-relaxed text-ink-muted">
          Setiap pengujian tercatat otomatis di Health Logs (provider, model, latensi, status HTTP).
        </p>
      </div>
    </aside>
  );
};
