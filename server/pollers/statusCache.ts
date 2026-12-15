import type { ProviderStatusInfo } from '../../shared/types.js';
import type { ProviderProbeResult } from '../providers/probeProvider.js';

export const STATUS_TTL_MS = 5 * 60 * 1000;
export const MAX_CONCURRENT_PROBES = 4;

// Masa berlaku dihitung dari checkedAt, sehingga Map cukup menyimpan status itu sendiri.
export class StatusCache<T extends ProviderStatusInfo = ProviderStatusInfo> {
  private readonly entries = new Map<string, T>();

  constructor(
    private readonly ttlMs: number = STATUS_TTL_MS,
    private readonly now: () => number = Date.now
  ) {}

  get(id: string): T | undefined {
    const value = this.entries.get(id);
    if (!value) return undefined;
    if (this.isExpired(value)) {
      this.entries.delete(id);
      return undefined;
    }
    return value;
  }

  set(id: string, value: T): void {
    this.entries.set(id, value);
  }

  // Membuang entri provider yang sudah tidak ada di konfigurasi.
  retain(ids: Iterable<string>): void {
    const keep = new Set(ids);
    for (const id of this.entries.keys()) {
      if (!keep.has(id)) this.entries.delete(id);
    }
  }

  get size(): number {
    return this.entries.size;
  }

  private isExpired(value: T): boolean {
    const checkedAt = value.checkedAt ? Date.parse(value.checkedAt) : Number.NaN;
    return Number.isNaN(checkedAt) || this.now() - checkedAt >= this.ttlMs;
  }
}

export const sharedStatusCache = new StatusCache<ProviderProbeResult>();

export function setCachedProviderStatus(
  providerId: string,
  status: ProviderStatusInfo
): ProviderProbeResult {
  const previous = sharedStatusCache.get(providerId);
  const checkedAt = status.checkedAt ?? status.lastChecked ?? new Date().toISOString();
  const hasIncomingAutoQuota =
    status.quotaSource === 'billing-api' || status.quotaSource === 'rate-limit-header';
  const quotaSource = status.quotaSource ?? previous?.quotaSource ?? 'manual';
  const updatedStatus: ProviderProbeResult = {
    ...previous,
    ...status,
    providerId,
    checkedAt,
    lastChecked: status.lastChecked ?? checkedAt,
    online: status.online ?? status.status === 'active',
    latencyMs: status.latencyMs ?? previous?.latencyMs,
    quotaSource,
    remainingCredits: hasIncomingAutoQuota
      ? status.remainingCredits
      : status.remainingCredits ?? previous?.remainingCredits,
    totalCredits: hasIncomingAutoQuota
      ? status.totalCredits
      : status.totalCredits ?? previous?.totalCredits,
    usedCredits: hasIncomingAutoQuota
      ? status.usedCredits
      : status.usedCredits ?? previous?.usedCredits,
    creditUnit: hasIncomingAutoQuota
      ? status.creditUnit
      : status.creditUnit ?? previous?.creditUnit,
    rateLimitRemaining: hasIncomingAutoQuota
      ? status.rateLimitRemaining
      : status.rateLimitRemaining ?? previous?.rateLimitRemaining,
    quota: hasIncomingAutoQuota ? status.quota : status.quota ?? previous?.quota,
    hasQuota: hasIncomingAutoQuota
      ? status.hasQuota ?? true
      : status.hasQuota ?? previous?.hasQuota
  };

  sharedStatusCache.set(providerId, updatedStatus);
  return updatedStatus;
}

// Membatasi jumlah tugas yang berjalan bersamaan secara global, termasuk antar-request HTTP.
export class ConcurrencyLimiter {
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(private readonly limit: number = MAX_CONCURRENT_PROBES) {}

  async run<R>(task: () => Promise<R>): Promise<R> {
    if (this.active < this.limit) {
      this.active++;
    } else {
      // Slot diserahkan langsung oleh tugas yang selesai, jadi counter tidak dinaikkan lagi.
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }

    try {
      return await task();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.active--;
    }
  }
}
