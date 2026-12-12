import React, { useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { Modal } from './Modal';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Hapus',
  cancelLabel = 'Batal',
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel
}) => {
  if (!open) return null;

  return (
    <Modal
      open={open}
      title={title}
      onClose={busy ? () => undefined : onCancel}
      size="md"
      footer={
        <>
          <button type="button" onClick={onCancel} disabled={busy} className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-semibold">
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={
              tone === 'danger'
                ? 'inline-flex items-center gap-1.5 rounded-lg border border-transparent bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-600 disabled:opacity-60'
                : 'btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60'
            }
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="flex items-start gap-3">
        <span
          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
            tone === 'danger' ? 'bg-rose-500/10 text-rose-500' : 'bg-amber-soft text-amber-500'
          }`}
        >
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
        </span>
        <p className="text-sm leading-relaxed text-ink-secondary">{description}</p>
      </div>
    </Modal>
  );
};

export function useConfirmState() {
  const [state, setState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: (() => void) | null;
  }>({ open: false, title: '', description: '', confirmLabel: 'Hapus', onConfirm: null });

  const requestConfirm = (input: {
    title: string;
    description: string;
    confirmLabel?: string;
    onConfirm: () => void;
  }) => {
    setState({
      open: true,
      title: input.title,
      description: input.description,
      confirmLabel: input.confirmLabel ?? 'Hapus',
      onConfirm: input.onConfirm
    });
  };

  const close = () => setState((prev) => ({ ...prev, open: false, onConfirm: null }));

  return { state, requestConfirm, close };
}
