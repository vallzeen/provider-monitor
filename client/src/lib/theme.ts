export type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'provider-monitor-theme';

export function getStoredTheme(): ThemeMode | null {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

export function getSystemTheme(): ThemeMode {
  return 'light';
}

export function getInitialTheme(): ThemeMode {
  return getStoredTheme() ?? 'light';
}

export function applyTheme(mode: ThemeMode): void {
  document.documentElement.classList.toggle('dark', mode === 'dark');
  document.documentElement.setAttribute('data-theme', mode);
  document.documentElement.style.colorScheme = mode;
}

export function storeTheme(mode: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Penyimpanan tidak tersedia (mis. mode privat). Tema tetap berlaku untuk sesi ini.
  }
}

// Dijalankan sebelum render agar halaman tidak berkedip dengan tema yang salah.
export function initTheme(): void {
  applyTheme(getInitialTheme());
}
