import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import type { ThemeMode } from '../lib/theme';
import { applyTheme, getInitialTheme, storeTheme } from '../lib/theme';
import { sidebarLabelMotion } from '../lib/motion';

interface ThemeToggleProps {
  /**
   * Mode ringkas sidebar: label ikut mengecil, bukan komponen yang ditukar,
   * agar transisi lebar sidebar tetap mulus.
   */
  collapsed?: boolean;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({ collapsed = false }) => {
  const [theme, setTheme] = useState<ThemeMode>(() => getInitialTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      storeTheme(next);
      return next;
    });
  };

  const isDark = theme === 'dark';
  const label = isDark ? 'Dark Mode' : 'Bright Mode';
  const actionLabel = isDark
    ? 'Aktifkan mode terang (Bright Mode)'
    : 'Aktifkan mode gelap (Dark Mode)';
  const Icon = isDark ? Sun : Moon;

  return (
    <button
      type="button"
      onClick={toggleTheme}
      role="switch"
      aria-checked={isDark}
      aria-label={actionLabel}
      title={label}
      className="flex h-10 w-full items-center gap-3 rounded-lg border border-white/10 bg-white/5 pl-[15px] text-[13px] font-medium text-sidebar-text transition-colors hover:bg-white/10 hover:text-white"
    >
      <Icon className="h-4 w-4 shrink-0 text-sidebar-text-active" aria-hidden="true" />
      <span className={sidebarLabelMotion(collapsed)}>{label}</span>
    </button>
  );
};
