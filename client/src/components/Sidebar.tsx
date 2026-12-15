import React from 'react';
import {
  Activity,
  ArrowRight,
  ChevronsLeft,
  ChevronsRight,
  Code2,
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

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: React.ElementType }> = [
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
          isCollapsed ? 'md:w-[72px]' : 'md:w-[260px]'
        } ${open ? 'translate-x-0' : '-translate-x-full'}`}
        aria-label="Navigasi utama"
      >
        <div
          className={`flex items-center pb-5 pt-6 transition-[padding,gap] duration-300 ${SIDEBAR_EASE} ${
            isCollapsed ? 'gap-0 px-[18px]' : 'gap-2.5 px-4'
          }`}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber text-amber-ink">
            <Code2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className={sidebarLabelMotion(isCollapsed)}>
            <p className="truncate text-[13px] font-semibold tracking-tight text-white">
              OpenCode Monitor
            </p>
            <div className="mt-0.5 flex items-center gap-1.5">
              <p className="truncate font-mono text-[11px] text-sidebar-text">
                Executive dashboard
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

        <nav
          className={`flex-1 space-y-1 py-2 transition-[padding] duration-300 ${SIDEBAR_EASE} ${
            isCollapsed ? 'overflow-visible px-4' : 'overflow-y-auto px-3'
          }`}
        >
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
                title={item.label}
                className={`group relative flex w-full items-center rounded-lg px-3 py-2.5 text-left text-[13px] font-medium transition-[gap,background-color,color] duration-300 ${SIDEBAR_EASE} ${
                  isCollapsed ? 'gap-0' : 'gap-3'
                } ${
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
                <span className={sidebarLabelMotion(isCollapsed)}>{item.label}</span>
                {isCollapsed && (
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-md border border-white/10 bg-sidebar-active px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
                  >
                    {item.label}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="space-y-2 p-3">
          <div
            className={`rounded-xl bg-sidebar-widget transition-[padding] duration-300 ${SIDEBAR_EASE} ${
              isCollapsed ? 'p-1' : 'p-3.5'
            }`}
          >
            <div
              className={`flex items-center transition-[padding,gap] duration-300 ${SIDEBAR_EASE} ${
                isCollapsed ? 'gap-0 px-4' : 'gap-2 px-0'
              }`}
            >
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${syncDotClass}`}
                title={isCollapsed ? syncLabel : undefined}
                aria-hidden="true"
              />
              <span className={sidebarLabelMotion(isCollapsed)}>
                <span className="text-xs font-semibold text-white">{syncLabel}</span>
              </span>
            </div>
            <div
              className={`overflow-hidden transition-[max-height,opacity,margin] duration-300 ${SIDEBAR_EASE} ${
                isCollapsed ? 'mt-0 max-h-0 opacity-0' : 'mt-1 max-h-16 opacity-100'
              }`}
            >
              <p className="line-clamp-2 font-mono text-[11px] leading-relaxed text-sidebar-text">
                {syncDetail}
              </p>
            </div>
            <button
              type="button"
              onClick={goToConfig}
              title={`${syncLabel} · ${syncDetail}`}
              aria-label={`Sinkronkan konfigurasi. ${syncLabel}, ${syncDetail}`}
              className="mt-3 flex h-10 w-full items-center justify-between rounded-lg bg-amber px-3 text-amber-ink transition-colors duration-150 hover:bg-[#fbbf24]"
            >
              <span className={sidebarLabelMotion(isCollapsed, 'max-w-[140px]')}>
                <span className="text-[11px] font-semibold">Sync / Export JSON</span>
              </span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          </div>

          <ThemeToggle collapsed={isCollapsed} />

          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
            title={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
            className={`hidden w-full items-center rounded-lg border border-white/10 bg-white/5 py-2.5 text-[13px] font-medium text-sidebar-text transition-[padding,gap,background-color,color] duration-300 ${SIDEBAR_EASE} hover:bg-white/10 hover:text-white md:flex ${
              isCollapsed ? 'gap-0 px-4' : 'gap-3 px-3'
            }`}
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
