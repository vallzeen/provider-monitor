import React from 'react';
import { Bell, CalendarRange, ChevronDown, FileJson, Menu, Search, X } from 'lucide-react';
import type { OverviewRange } from '../types';

interface TopBarProps {
  pageLabel: string;
  onOpenMenu: () => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  range: OverviewRange;
  onRangeChange: (range: OverviewRange) => void;
  alertCount: number;
  onOpenAlerts: () => void;
  serverOnline: boolean;
  serverLabel: string;
  /** Label sumber konfigurasi, mis. "opencode.json · local first". */
  configLabel?: string;
  onLogout?: () => void;
}

const RANGE_OPTIONS: Array<{ value: OverviewRange; label: string }> = [
  { value: '24h', label: 'Hari ini • 24 Jam' },
  { value: '7d', label: '7 Hari Terakhir' },
  { value: '30d', label: '30 Hari Terakhir' }
];

export const TopBar: React.FC<TopBarProps> = ({
  pageLabel,
  onOpenMenu,
  searchQuery,
  onSearchChange,
  range,
  onRangeChange,
  alertCount,
  onOpenAlerts,
  serverOnline,
  serverLabel,
  configLabel,
  onLogout
}) => {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface">
      <div className="flex min-h-16 flex-wrap items-center gap-2 px-4 py-3 sm:px-6 lg:flex-nowrap lg:gap-3">
        <button
          type="button"
          onClick={onOpenMenu}
          className="icon-btn shrink-0 md:hidden"
          aria-label="Buka navigasi"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="hidden shrink-0 items-center gap-2 text-xs xl:flex">
          <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">Konsol</span>
          <span aria-hidden="true" className="text-meta">/</span>
          <span className="font-semibold text-ink">{pageLabel}</span>
        </div>

        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Cari provider atau model…"
            aria-label="Pencarian global"
            className="field h-9 w-full pl-9 pr-9"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-muted hover:bg-subtle hover:text-ink"
              aria-label="Hapus pencarian"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <label className="relative hidden sm:block">
            <span className="sr-only">Rentang waktu</span>
            <CalendarRange
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-secondary"
              aria-hidden="true"
            />
            <select
              value={range}
              onChange={(event) => onRangeChange(event.target.value as OverviewRange)}
              className="field h-9 w-[186px] appearance-none py-0 pl-8 pr-8 text-xs font-medium"
            >
              {RANGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-secondary"
              aria-hidden="true"
            />
          </label>

          <button
            type="button"
            onClick={onOpenAlerts}
            className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-ink-secondary transition hover:border-line-hover hover:text-ink"
            aria-label={
              alertCount > 0
                ? `${alertCount} peringatan provider perlu dicek`
                : 'Tidak ada peringatan provider'
            }
            title={alertCount > 0 ? `${alertCount} provider offline / terbatas` : 'Semua provider aman'}
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
            {alertCount > 0 && (
              <span
                className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber ring-2 ring-surface"
                aria-hidden="true"
              />
            )}
          </button>

          <div
            className="hidden items-center gap-2 rounded-lg border border-line bg-canvas px-2.5 py-1.5 sm:inline-flex"
            title="Server monitor berjalan lokal di jaringan"
          >
            <span className="relative flex h-2 w-2 shrink-0">
              <span
                className={`relative inline-flex h-2 w-2 rounded-full ${
                  serverOnline ? 'bg-emerald-500' : 'bg-rose-500'
                }`}
              />
            </span>
            <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
              {serverLabel}
            </span>
          </div>

          {configLabel && (
            <div
              className="hidden items-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 py-1.5 xl:inline-flex"
              title="Sumber konfigurasi OpenCode yang dipantau"
            >
              <FileJson className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
              <span className="whitespace-nowrap font-mono text-[11px] font-medium text-ink-secondary">
                {configLabel}
              </span>
            </div>
          )}

          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="hidden text-[13px] font-medium text-ink-muted transition hover:text-ink lg:inline"
            >
              Keluar
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
