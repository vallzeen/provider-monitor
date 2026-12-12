import React from 'react';
import {
  Activity,
  ArrowRight,
  Code2,
  FlaskConical,
  GitBranch,
  Gem,
  LayoutDashboard,
  Server,
  SlidersHorizontal,
  X
} from 'lucide-react';
import type { PageId } from '../types';

interface SidebarProps {
  page: PageId;
  onNavigate: (page: PageId) => void;
  syncLabel: string;
  syncDetail: string;
  open: boolean;
  onClose: () => void;
  version: string;
}

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: React.ElementType }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'providers', label: 'OpenCode Providers', icon: Server },
  { id: 'gemini', label: 'Google Gemini', icon: Gem },
  { id: 'playground', label: 'Model Playground', icon: FlaskConical },
  { id: 'routing', label: 'Routing & Fallbacks', icon: GitBranch },
  { id: 'logs', label: 'Health Logs', icon: Activity },
  { id: 'config', label: 'Config & Sync', icon: SlidersHorizontal }
];

export const Sidebar: React.FC<SidebarProps> = ({
  page,
  onNavigate,
  syncLabel,
  syncDetail,
  open,
  onClose,
  version
}) => {
  const [isDesktop, setIsDesktop] = React.useState(() => {
    if (typeof window === 'undefined') return true;
    return window.matchMedia('(min-width: 768px)').matches;
  });

  React.useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const update = () => setIsDesktop(mq.matches);
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <aside
        inert={!open && !isDesktop ? true : undefined}
        className={`fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col bg-sidebar text-sidebar-text transition-transform duration-200 md:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
        aria-label="Navigasi utama"
      >
        <div className="flex items-center gap-2.5 px-4 pb-5 pt-6">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber text-amber-ink">
            <Code2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold tracking-tight text-white">
              OpenCode Monitor
            </p>
            <div className="mt-0.5 flex items-center gap-1.5">
              <p className="truncate font-mono text-[10px] text-sidebar-text">Executive dashboard</p>
              <span className="shrink-0 rounded border border-white/10 bg-white/5 px-1 py-0.5 font-mono text-[9px] font-medium leading-none text-sidebar-text">
                {version}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-sidebar-text hover:bg-white/10 hover:text-white md:hidden"
            aria-label="Tutup navigasi"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.id === page;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  onClose();
                }}
                aria-current={active ? 'page' : undefined}
                className={`group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] font-medium transition-colors duration-200 ${
                  active
                    ? 'bg-sidebar-active text-white'
                    : 'text-sidebar-text hover:bg-white/5 hover:text-white'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 transition-colors duration-200 ${
                    active ? 'text-amber' : 'text-sidebar-text group-hover:text-amber'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3">
          <div className="rounded-xl bg-sidebar-widget p-3.5">
            <div className="flex items-center gap-2">
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
              <p className="text-xs font-semibold text-white">{syncLabel}</p>
            </div>
            <p className="mt-1 line-clamp-2 font-mono text-[10px] leading-relaxed text-sidebar-text">
              {syncDetail}
            </p>
            <button
              type="button"
              onClick={() => {
                onNavigate('config');
                onClose();
              }}
              className="mt-3 flex w-full items-center justify-between gap-2 rounded-lg bg-amber px-3 py-2 text-[11px] font-semibold text-amber-ink transition hover:bg-[#fbbf24]"
            >
              <span>Sync / Export JSON</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <p className="mt-3 px-1 text-center font-mono text-[10px] text-sidebar-text/70">
            opencode.json · local first
          </p>
        </div>
      </aside>
    </>
  );
};
