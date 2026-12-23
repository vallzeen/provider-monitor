import React from 'react';
import {
  Activity,
  ArrowRight,
  ChevronsLeft,
  ChevronsRight,
  FlaskConical,
  GitBranch,
  Gem,
  Globe,
  LayoutDashboard,
  RefreshCw,
  Server,
  SlidersHorizontal,
  X
} from 'lucide-react';
import type { PageId } from '../types';
import { ThemeToggle } from './ThemeToggle';
import { SIDEBAR_EASE, sidebarLabelMotion } from '../lib/motion';

interface SidebarProps {
  page: PageId;
  onNavigate: (page: PageId) => void;
  syncLabel: string;
  syncDetail: string;
  open: boolean;
  onClose: () => void;
  version: string;
  /** Mode ringkas desktop: lebar 72px, hanya ikon. Diabaikan di layar kecil. */
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

export const NAV_ITEMS: Array<{ id: PageId; label: string; icon: React.ElementType }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'providers', label: 'OpenCode Providers', icon: Server },
  { id: 'free-chinese', label: 'Free Chinese Provider', icon: Globe },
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
  version,
  collapsed,
  onToggleCollapsed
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

  // Mode ringkas hanya berlaku di desktop; drawer mobile selalu tampil penuh.
  const isCollapsed = collapsed && isDesktop;
  const syncPending = syncLabel.toLowerCase().includes('pending');
  const syncDotClass = syncPending ? 'bg-amber' : 'bg-emerald-400';

  const goToConfig = () => {
    onNavigate('config');
    onClose();
  };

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
        className={`fixed inset-y-0 left-0 z-40 flex w-[260px] flex-col bg-sidebar text-sidebar-text transition-[width,transform] duration-300 ${SIDEBAR_EASE} md:translate-x-0 ${
          isCollapsed ? 'md:w-[72px]' : 'md:w-[224px]'
        } ${open ? 'translate-x-0' : '-translate-x-full'}`}
        aria-label="Navigasi utama"
      >
        <div
          className="flex items-center gap-2.5 px-[18px] pb-5 pt-6"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-text">
            <img src="/monitor-mark.svg" alt="" width="24" height="24" />
          </span>
          <div className={sidebarLabelMotion(isCollapsed)}>
            <p className="truncate text-[13px] font-semibold tracking-tight text-white">
              Provider Monitor
            </p>
            <div className="mt-0.5 flex items-center gap-1.5">
              <p className="truncate font-mono text-[11px] text-sidebar-text">
                Signal Console
              </p>
              <span className="shrink-0 rounded border border-white/10 bg-white/5 px-1 py-0.5 font-mono text-[9px] font-medium leading-none text-sidebar-text">
                {version}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto rounded-md p-1 text-sidebar-text hover:bg-white/10 hover:text-white md:hidden"
            aria-label="Tutup navigasi"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-4 py-2">
          {NAV_ITEMS.map((item, index) => {
            const Icon = item.icon;
            const active = item.id === page;
            return (
              <React.Fragment key={item.id}>
              {(index === 0 || index === 5) && (
                <div className="flex h-8 items-center border-t border-sidebar-text/25 px-3 text-[10px] font-semibold uppercase tracking-widest">
                  <span className={sidebarLabelMotion(isCollapsed)}>{index === 0 ? 'Ruang kerja' : 'Operasional'}</span>
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  onClose();
                }}
                aria-current={active ? 'page' : undefined}
                aria-label={item.label}
                title={isCollapsed ? item.label : undefined}
                className={`group flex h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-sidebar-active text-white'
                    : 'text-sidebar-text hover:bg-white/5 hover:text-white'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 transition-colors duration-200 ${
                    active ? 'text-sidebar-text-active' : 'text-sidebar-text group-hover:text-sidebar-text-active'
                  }`}
                  aria-hidden="true"
                />
                <span className={sidebarLabelMotion(isCollapsed)}>{item.label}</span>
              </button>
              </React.Fragment>
            );
          })}
        </nav>

        <div className="shrink-0 space-y-2 p-3">
          <div className="rounded-xl bg-sidebar-widget p-1">
            <div className="flex h-6 items-center gap-2 px-4">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${syncDotClass}`}
                title={isCollapsed ? syncLabel : undefined}
                aria-hidden="true"
              />
              <span className={sidebarLabelMotion(isCollapsed)}>
                <span className="text-xs font-semibold text-white">{syncLabel}</span>
              </span>
            </div>
            <div className="h-8 px-4">
              <p className={`${sidebarLabelMotion(isCollapsed)} text-ellipsis font-mono text-[11px] leading-relaxed text-sidebar-text`} title={syncDetail}>
                {syncDetail}
              </p>
            </div>
            <button
              type="button"
              onClick={goToConfig}
              title={`${syncLabel} · ${syncDetail}`}
              aria-label={`Sinkronkan konfigurasi. ${syncLabel}, ${syncDetail}`}
              className="flex h-10 w-full items-center gap-3 rounded-lg bg-primary px-3 text-primary-text transition-colors duration-150 hover:bg-primary-hover"
            >
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className={sidebarLabelMotion(isCollapsed, 'max-w-[140px]')}>
                <span className="text-[11px] font-semibold">Sync / Export JSON</span>
              </span>
            </button>
          </div>

          <ThemeToggle collapsed={isCollapsed} />

          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
            title={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
            className="hidden h-10 w-full items-center gap-3 rounded-lg border border-white/10 bg-white/5 pl-[15px] text-[13px] font-medium text-sidebar-text transition-colors hover:bg-white/10 hover:text-white md:flex"
          >
            {isCollapsed ? (
              <ChevronsRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronsLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className={sidebarLabelMotion(isCollapsed)}>Ciutkan sidebar</span>
          </button>
        </div>
      </aside>
    </>
  );
};
