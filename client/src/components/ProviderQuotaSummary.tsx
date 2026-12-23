import React from 'react';
import { Gauge } from 'lucide-react';
import type { NormalizedStatus } from '../types';

/**
 * Ringkasan saldo & kuota otomatis.
 *
 * Komponen ini hanya menampilkan data yang benar-benar tersedia dari provider
 * (endpoint billing, endpoint saldo, atau header rate limit). Bila tidak ada
 * satu pun nilai yang bisa ditampilkan, komponen mengembalikan `null` sehingga
 * baris kuota hilang sepenuhnya dari kartu provider.
 */

interface ProviderQuotaSummaryProps {
  status?: NormalizedStatus | null;
  className?: string;
  compact?: boolean;
}

interface QuotaRow {
  key: string;
  label: string;
  value: string;
  /** Sisa kuota dalam persen (0-100) bila batas diketahui. */
  remainingPercent?: number;
  detail?: string;
}

function formatMoney(value: number, currency?: string): string {
  if (!Number.isFinite(value)) return '-';
  const formatted = Number.isInteger(value)
    ? value.toLocaleString('en-US')
    : value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  const unit = currency?.trim();
  if (!unit) return formatted;
  const upper = unit.toUpperCase();
  if (unit === '$' || upper === 'USD') return `$${formatted}`;
  if (unit === '¥' || upper === 'CNY' || upper === 'RMB') return `¥${formatted}`;
  return `${unit} ${formatted}`;
}

function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

function percentOf(remaining: number, limit?: number): number | undefined {
  if (limit === undefined || limit <= 0) return undefined;
  return Math.max(0, Math.min(100, (remaining / limit) * 100));
}

function barClass(remainingPercent: number): string {
  if (remainingPercent <= 10) return 'bg-rose-500';
  if (remainingPercent <= 25) return 'bg-amber';
  return 'bg-emerald-400';
}

function buildRows(status?: NormalizedStatus | null): QuotaRow[] {
  if (!status) return [];
  const rows: QuotaRow[] = [];

  const quota = status.quota;
  const remainingCredits = status.remainingCredits ?? quota?.remainingUsd;
  const totalCredits = status.totalCredits ?? quota?.hardLimitUsd;
  const usedCredits = status.usedCredits ?? quota?.usedUsd;
  const unit = status.creditUnit ?? (remainingCredits !== undefined && quota?.remainingUsd === remainingCredits ? 'USD' : undefined);

  let saldoRemaining = remainingCredits;
  if (
    saldoRemaining === undefined &&
    totalCredits !== undefined &&
    usedCredits !== undefined
  ) {
    saldoRemaining = Math.max(0, totalCredits - usedCredits);
  }

  if (saldoRemaining !== undefined) {
    const percent = percentOf(saldoRemaining, totalCredits);
    rows.push({
      key: 'saldo',
      label: 'Saldo',
      value:
        totalCredits !== undefined
          ? `${formatMoney(saldoRemaining, unit)} / ${formatMoney(totalCredits, unit)}`
          : formatMoney(saldoRemaining, unit),
      remainingPercent: percent,
      detail: totalCredits !== undefined ? 'sisa / batas' : undefined
    });
  } else if (totalCredits !== undefined) {
    rows.push({ key: 'credit-limit', label: 'Batas kredit', value: formatMoney(totalCredits, unit) });
  }

  const remainingTokens = quota?.remainingTokens;
  const limitTokens = quota?.limitTokens;
  if (remainingTokens !== undefined || limitTokens !== undefined) {
    const percent =
      remainingTokens !== undefined ? percentOf(remainingTokens, limitTokens) : undefined;
    rows.push({
      key: 'token',
      label: 'Token',
      value:
        remainingTokens !== undefined && limitTokens !== undefined
          ? `${formatCount(remainingTokens)} / ${formatCount(limitTokens)}`
          : remainingTokens !== undefined
            ? formatCount(remainingTokens)
            : `Limit ${formatCount(limitTokens as number)}`,
      remainingPercent: percent
    });
  }

  const remainingRequests = quota?.remainingRequests;
  const limitRequests = quota?.limitRequests;
  if (remainingRequests !== undefined || limitRequests !== undefined) {
    const percent =
      remainingRequests !== undefined
        ? percentOf(remainingRequests, limitRequests)
        : undefined;
    rows.push({
      key: 'request',
      label: 'Request',
      value:
        remainingRequests !== undefined && limitRequests !== undefined
          ? `${formatCount(remainingRequests)} / ${formatCount(limitRequests)}`
          : remainingRequests !== undefined
            ? formatCount(remainingRequests)
            : `Limit ${formatCount(limitRequests as number)}`,
      remainingPercent: percent
    });
  }

  return rows;
}

export const ProviderQuotaSummary: React.FC<ProviderQuotaSummaryProps> = ({
  status,
  className,
  compact = false
}) => {
  // `hasQuota === false` berarti backend sudah memastikan tidak ada data kuota
  // dari metode apa pun — baris kuota harus hilang, bukan menampilkan placeholder.
  const rows = status?.hasQuota === false ? [] : buildRows(status);
  if (compact) {
    if (!rows.length) return <span className="whitespace-nowrap text-xs text-ink-muted">Belum dilaporkan</span>;
    return (
      <dl className="space-y-1 text-xs">
        {rows.map((row) => (
          <div key={row.key} className="flex flex-wrap gap-x-2">
            <dt className="text-ink-muted">{row.label}</dt>
            <dd className="font-mono text-ink">{row.value}</dd>
          </div>
        ))}
      </dl>
    );
  }
  if (rows.length === 0) return null;

  return (
    <div className={`space-y-2 ${className ?? ''}`}>
      <div className="flex items-center gap-2">
        <Gauge className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
        <span className="label-caps">Saldo / Kuota</span>
      </div>

      <div className="space-y-1.5">
        {rows.map((row) => (
          <div key={row.key}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[12px] font-medium text-ink-secondary">{row.label}</span>
              <span
                className="min-w-0 truncate font-mono text-[12px] tabular-nums text-ink"
                title={row.value}
              >
                {row.value}
              </span>
            </div>
            {row.remainingPercent !== undefined && (
              <div
                role="progressbar"
                aria-label={`${row.label}: ${Math.round(row.remainingPercent)}% tersisa`}
                aria-valuenow={Math.round(row.remainingPercent)}
                aria-valuemin={0}
                aria-valuemax={100}
                className="mt-1 h-1.5 overflow-hidden rounded-full bg-line"
              >
                <div
                  className={`quota-bar-fill h-full rounded-full ${barClass(row.remainingPercent)}`}
                  style={{ width: `${row.remainingPercent}%` }}
                />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export default ProviderQuotaSummary;
