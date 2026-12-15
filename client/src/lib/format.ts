import type { HealthLogStatus } from '../types';

export function formatLatency(value?: number | null): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return '-';
  if (value >= 1000) return `${(value / 1000).toFixed(1)} s`;
  return `${Math.round(value)} ms`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('id-ID').format(value);
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function formatTime(iso?: string): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

export function formatRelative(iso?: string): string {
  if (!iso) return 'belum pernah';
  const date = new Date(iso).getTime();
  if (!Number.isFinite(date)) return 'belum pernah';
  const diff = Date.now() - date;
  if (diff < 60_000) return 'baru saja';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} menit lalu`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} jam lalu`;
  return `${Math.floor(diff / 86_400_000)} hari lalu`;
}

/**
 * Hitung mundur ke waktu reset kuota dalam bahasa Indonesia,
 * mis. "2 jam lagi". Mengembalikan null bila tanggal kosong/tidak valid.
 */
export function formatResetLabel(iso?: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function formatResetCountdown(iso?: string): string | null {
  if (!iso) return null;
  const target = new Date(iso).getTime();
  if (!Number.isFinite(target)) return null;
  const diff = target - Date.now();
  if (diff <= 0) return 'segera';
  if (diff < 60_000) return 'kurang dari 1 menit lagi';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} menit lagi`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} jam lagi`;
  return `${Math.floor(diff / 86_400_000)} hari lagi`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type StatusTone = 'online' | 'warn' | 'offline' | 'unknown';

export function statusLabel(status?: HealthLogStatus | null): string {
  switch (status) {
    case 'online':
      return 'Online';
    case 'rate_limit':
      return '429 Rate Limit';
    case 'unavailable':
      return '503 Unavailable';
    case 'timeout':
      return 'Timeout';
    case 'error':
      return 'Error';
    default:
      return 'Belum dicek';
  }
}

export function statusTone(status?: HealthLogStatus | null): StatusTone {
  switch (status) {
    case 'online':
      return 'online';
    case 'rate_limit':
    case 'timeout':
      return 'warn';
    case 'unavailable':
    case 'error':
      return 'offline';
    default:
      return 'unknown';
  }
}

export function statusBadgeClass(tone: StatusTone): string {
  switch (tone) {
    case 'online':
      return 'badge-online';
    case 'warn':
      return 'badge-warn';
    case 'offline':
      return 'badge-offline';
    default:
      return 'badge-unknown';
  }
}

/**
 * Menerjemahkan status provider dari cache (online + pesan) menjadi label
 * riwayat yang konsisten: Online, 429 Rate Limit, 503 Unavailable, Timeout.
 */
export function providerStatus(
  online: boolean | null | undefined,
  message?: string,
  httpStatus?: number
): { label: string; tone: StatusTone; status: HealthLogStatus } {
  if (online === null || online === undefined) {
    return { label: 'Belum dicek', tone: 'unknown', status: 'unknown' };
  }
  if (online) {
    return { label: 'Online', tone: 'online', status: 'online' };
  }
  const text = (message ?? '').toLowerCase();
  if (httpStatus === 429 || /429|rate limit|kuota/.test(text)) {
    return { label: '429 Rate Limit', tone: 'warn', status: 'rate_limit' };
  }
  if (/timeout|timed out|abort/.test(text)) {
    return { label: 'Timeout', tone: 'warn', status: 'timeout' };
  }
  if (httpStatus === 503 || /503|unavailable|down|offline/.test(text)) {
    return { label: '503 Unavailable', tone: 'offline', status: 'unavailable' };
  }
  return { label: 'Offline', tone: 'offline', status: 'error' };
}
