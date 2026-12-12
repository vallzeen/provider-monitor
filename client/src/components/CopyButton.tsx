import React, { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyToClipboard } from '../lib/api';

interface CopyButtonProps {
  value: string;
  label?: string;
  className?: string;
  title?: string;
  disabled?: boolean;
  onCopied?: (ok: boolean) => void;
}

export const CopyButton: React.FC<CopyButtonProps> = ({
  value,
  label,
  className = '',
  title = 'Salin',
  disabled = false,
  onCopied
}) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopy = async () => {
    const ok = await copyToClipboard(value);
    setCopied(ok);
    onCopied?.(ok);
  };

  const Icon = copied ? Check : Copy;

  if (label) {
    return (
      <button
        type="button"
        onClick={handleCopy}
        disabled={disabled || !value}
        title={title}
        className={`inline-flex items-center gap-1.5 rounded-md border border-line px-2 py-1 text-[11px] font-medium text-ink-secondary transition hover:border-line-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      >
        <Icon className={`h-3.5 w-3.5 ${copied ? 'text-emerald-500' : ''}`} aria-hidden="true" />
        <span>{copied ? 'Tersalin' : label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      disabled={disabled || !value}
      title={title}
      aria-label={title}
      className={`icon-btn disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      <Icon className={`h-3.5 w-3.5 ${copied ? 'text-emerald-500' : ''}`} aria-hidden="true" />
    </button>
  );
};
