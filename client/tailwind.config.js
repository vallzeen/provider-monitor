import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const toGlob = (p) => p.replace(/\\/g, '/');

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    toGlob(path.resolve(__dirname, 'index.html')),
    toGlob(path.resolve(__dirname, 'src/**/*.{ts,tsx,js,jsx}'))
  ],
  theme: {
    extend: {
      colors: {
        // Semantic dual-theme tokens mapped to CSS variables
        canvas: 'rgb(var(--bg-canvas-rgb) / <alpha-value>)',
        surface: 'rgb(var(--bg-surface-rgb) / <alpha-value>)',
        subtle: 'rgb(var(--bg-subtle-rgb) / <alpha-value>)',
        line: 'rgb(var(--border-default-rgb) / <alpha-value>)',
        'line-hover': 'rgb(var(--border-hover-rgb) / <alpha-value>)',
        ink: 'rgb(var(--text-primary-rgb) / <alpha-value>)',
        'ink-secondary': 'rgb(var(--text-secondary-rgb) / <alpha-value>)',
        'ink-muted': 'rgb(var(--text-muted-rgb) / <alpha-value>)',
        meta: 'rgb(var(--text-meta-rgb) / <alpha-value>)',
        brand: 'rgb(var(--brand-rgb) / <alpha-value>)',
        'brand-soft': 'rgb(var(--brand-soft-rgb) / <alpha-value>)',
        sidebar: {
          DEFAULT: 'rgb(var(--sidebar-bg-rgb) / <alpha-value>)',
          active: 'rgb(var(--sidebar-active-rgb) / <alpha-value>)',
          widget: 'rgb(var(--sidebar-widget-rgb) / <alpha-value>)',
          text: 'rgb(var(--sidebar-text-rgb) / <alpha-value>)',
          'text-active': 'rgb(var(--sidebar-text-active-rgb) / <alpha-value>)'
        },
        primary: {
          DEFAULT: 'rgb(var(--btn-primary-bg-rgb) / <alpha-value>)',
          hover: 'rgb(var(--btn-primary-hover-rgb) / <alpha-value>)',
          text: 'rgb(var(--btn-primary-text-rgb) / <alpha-value>)'
        },
        secondary: {
          DEFAULT: 'rgb(var(--btn-secondary-bg-rgb) / <alpha-value>)',
          hover: 'rgb(var(--btn-secondary-hover-rgb) / <alpha-value>)',
          border: 'rgb(var(--btn-secondary-border-rgb) / <alpha-value>)',
          text: 'rgb(var(--btn-secondary-text-rgb) / <alpha-value>)'
        },
        // Compatibility palette aligned to Deep Plum/Obsidian (Dark) & Soft Lavender-White (Bright)
        slate: {
          50: 'rgb(var(--s50) / <alpha-value>)',
          100: 'rgb(var(--s100) / <alpha-value>)',
          200: 'rgb(var(--s200) / <alpha-value>)',
          300: 'rgb(var(--s300) / <alpha-value>)',
          400: 'rgb(var(--s400) / <alpha-value>)',
          500: 'rgb(var(--s500) / <alpha-value>)',
          600: 'rgb(var(--s600) / <alpha-value>)',
          700: 'rgb(var(--s700) / <alpha-value>)',
          800: 'rgb(var(--s800) / <alpha-value>)',
          900: 'rgb(var(--s900) / <alpha-value>)',
          950: 'rgb(var(--s950) / <alpha-value>)'
        },
        cyan: {
          100: 'rgb(var(--accent-100) / <alpha-value>)',
          200: 'rgb(var(--accent-200) / <alpha-value>)',
          300: 'rgb(var(--accent-300) / <alpha-value>)',
          400: 'rgb(var(--accent-400) / <alpha-value>)',
          500: 'rgb(var(--accent-500) / <alpha-value>)',
          950: 'rgb(var(--accent-950) / <alpha-value>)'
        },
        violet: {
          100: 'rgb(var(--accent-100) / <alpha-value>)',
          200: 'rgb(var(--accent-200) / <alpha-value>)',
          300: 'rgb(var(--accent-300) / <alpha-value>)',
          400: 'rgb(var(--accent-400) / <alpha-value>)',
          500: 'rgb(var(--accent-500) / <alpha-value>)'
        },
        indigo: {
          300: 'rgb(var(--accent-300) / <alpha-value>)',
          400: 'rgb(var(--accent-400) / <alpha-value>)',
          500: 'rgb(var(--accent-500) / <alpha-value>)'
        },
        emerald: {
          100: 'rgb(var(--ok-100) / <alpha-value>)',
          200: 'rgb(var(--ok-200) / <alpha-value>)',
          300: 'rgb(var(--ok-300) / <alpha-value>)',
          400: 'rgb(var(--ok-400) / <alpha-value>)',
          500: 'rgb(var(--ok-500) / <alpha-value>)'
        },
        rose: {
          100: 'rgb(var(--bad-100) / <alpha-value>)',
          200: 'rgb(var(--bad-200) / <alpha-value>)',
          300: 'rgb(var(--bad-300) / <alpha-value>)',
          400: 'rgb(var(--bad-400) / <alpha-value>)',
          500: 'rgb(var(--bad-500) / <alpha-value>)'
        },
        amber: {
          DEFAULT: 'rgb(var(--accent-amber-rgb) / <alpha-value>)',
          ink: 'rgb(var(--accent-amber-ink-rgb) / <alpha-value>)',
          soft: 'rgb(var(--accent-amber-soft-rgb) / <alpha-value>)',
          100: 'rgb(var(--warn-100) / <alpha-value>)',
          200: 'rgb(var(--warn-200) / <alpha-value>)',
          300: 'rgb(var(--warn-300) / <alpha-value>)',
          // 400/600 memakai aksen teks agar terbaca di tema terang (AA) maupun gelap.
          400: 'rgb(var(--accent-300) / <alpha-value>)',
          500: 'rgb(var(--warn-500) / <alpha-value>)',
          600: 'rgb(var(--accent-100) / <alpha-value>)'
        },
        amberSoft: 'rgb(var(--accent-amber-soft-rgb) / <alpha-value>)'
      },
      fontFamily: {
        sans: [
          'Inter Variable',
          'Inter',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'Roboto',
          'sans-serif'
        ],
        mono: [
          'JetBrains Mono',
          'Fira Code',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          'monospace'
        ]
      },
      boxShadow: {
        overlay: 'var(--shadow-overlay)',
        card: 'var(--shadow-card)'
      }
    }
  },
  plugins: []
};
