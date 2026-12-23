/**
 * Colour themes (issue #478): ready-made palettes and the writer's own, laid
 * over Light or Dark.
 *
 * A colour theme is a handful of colours. It never replaces the built-in
 * appearance; it sits on top of one:
 *  - its `base` (light or dark) picks the appearance underneath, so every
 *    `[data-theme=…]` rule, the native window theme and anything reading
 *    `theme` from the store behave exactly as they do for Light or Dark;
 *  - its colours become the `--fd-*` chrome tokens and, unless the writer
 *    keeps white paper, the `--page-*` paper and ink tokens. Hover, overlay,
 *    separator and faded-ink tokens are worked out from those colours.
 *
 * The tokens go in one <style> element, scoped so that:
 *  - Increase Contrast still wins (`:not([data-contrast="more"])`);
 *  - printing still uses white paper (`@media screen`);
 *  - it outranks the `:root[data-dark-pages="on"]…` page tokens.
 *
 * What is remembered (per device, in localStorage, like the appearance and
 * macros): the active theme's id, the page choice, and the writer's own
 * themes. A saved theme file is `{ format, version, themes: [...] }`.
 */
import { t } from '../i18n';

export type ThemeBase = 'light' | 'dark';

/** The colours a theme is made of, all `#rrggbb`. */
export interface ThemeColors {
  /** Behind the pages. */
  background: string;
  /** Navigator and other side panels, the status bar. */
  surface: string;
  /** Menu bar, toolbar and menus. */
  toolbar: string;
  /** Dialogs and drop-downs. */
  dialog: string;
  /** Edges between areas, input outlines. */
  border: string;
  /** Interface text. */
  text: string;
  /** Hints and secondary text. */
  muted: string;
  /** Links, the selection, chosen buttons, focus rings. */
  accent: string;
  /** Error messages. */
  error: string;
  /** The script page. */
  paper: string;
  /** Text on the script page. */
  ink: string;
}

export const THEME_COLOR_KEYS: readonly (keyof ThemeColors)[] = [
  'background', 'surface', 'toolbar', 'dialog', 'border', 'text', 'muted', 'accent', 'error', 'paper', 'ink',
];

export interface ColorTheme {
  id: string;
  name: string;
  base: ThemeBase;
  colors: ThemeColors;
  /** True for the themes that ship with OpenDraft: they cannot be edited or deleted. */
  builtIn?: boolean;
}

/** Whether the script pages take the theme's paper and ink, or stay white. */
export type ThemePages = 'theme' | 'paper';

export interface ColorThemeState {
  /** The active theme's id, or null for plain Light / Dark / Dark Pages. */
  active: string | null;
  pages: ThemePages;
  custom: ColorTheme[];
}

export const COLOR_THEMES_STORAGE_KEY = 'opendraft:color-themes';
export const THEME_FILE_FORMAT = 'opendraft-themes';
export const THEME_FILE_VERSION = 1;
export const MAX_THEME_NAME = 60;
/** Enough for anyone; stops a bad import from filling localStorage. */
export const MAX_CUSTOM_THEMES = 50;

export const DEFAULT_COLOR_THEME_STATE: ColorThemeState = { active: null, pages: 'theme', custom: [] };

/* ── Ready-made themes ──
   Colours from each project's published palette (all MIT licensed):
   catppuccin.com, draculatheme.com, github.com/morhetz/gruvbox,
   nordtheme.com, ethanschoonover.com/solarized. Where a palette's own
   secondary text is too faint to read as interface text (under 4.5:1), the
   next stronger shade from the same palette is used. */
const preset = (id: string, name: string, base: ThemeBase, colors: ThemeColors): ColorTheme =>
  ({ id, name, base, colors, builtIn: true });

export const PRESET_THEMES: readonly ColorTheme[] = [
  preset('catppuccin-mocha', 'Catppuccin Mocha', 'dark', {
    background: '#11111b', surface: '#181825', toolbar: '#181825', dialog: '#313244', border: '#45475a',
    text: '#cdd6f4', muted: '#a6adc8', accent: '#cba6f7', error: '#f38ba8', paper: '#1e1e2e', ink: '#cdd6f4',
  }),
  preset('catppuccin-latte', 'Catppuccin Latte', 'light', {
    background: '#dce0e8', surface: '#e6e9ef', toolbar: '#e6e9ef', dialog: '#eff1f5', border: '#bcc0cc',
    text: '#4c4f69', muted: '#5c5f77', accent: '#8839ef', error: '#b80d33', paper: '#eff1f5', ink: '#4c4f69',
  }),
  preset('dracula', 'Dracula', 'dark', {
    background: '#191a21', surface: '#21222c', toolbar: '#21222c', dialog: '#343746', border: '#44475a',
    text: '#f8f8f2', muted: '#b9bccf', accent: '#bd93f9', error: '#ff8080', paper: '#282a36', ink: '#f8f8f2',
  }),
  preset('gruvbox-dark', 'Gruvbox Dark', 'dark', {
    background: '#1d2021', surface: '#282828', toolbar: '#282828', dialog: '#3c3836', border: '#504945',
    text: '#ebdbb2', muted: '#bdae93', accent: '#fabd2f', error: '#ff8070', paper: '#32302f', ink: '#ebdbb2',
  }),
  preset('gruvbox-light', 'Gruvbox Light', 'light', {
    background: '#ebdbb2', surface: '#f2e5bc', toolbar: '#f2e5bc', dialog: '#fbf1c7', border: '#d5c4a1',
    text: '#3c3836', muted: '#504945', accent: '#af3a03', error: '#9d0006', paper: '#fbf1c7', ink: '#3c3836',
  }),
  preset('nord', 'Nord', 'dark', {
    background: '#2e3440', surface: '#3b4252', toolbar: '#3b4252', dialog: '#434c5e', border: '#4c566a',
    text: '#eceff4', muted: '#d8dee9', accent: '#88c0d0', error: '#ffacb2', paper: '#3b4252', ink: '#eceff4',
  }),
  preset('solarized-dark', 'Solarized Dark', 'dark', {
    background: '#00212b', surface: '#002b36', toolbar: '#073642', dialog: '#073642', border: '#0e4a59',
    text: '#eee8d5', muted: '#93a1a1', accent: '#2aa198', error: '#ff7b78', paper: '#002b36', ink: '#eee8d5',
  }),
  preset('solarized-light', 'Solarized Light', 'light', {
    background: '#eee8d5', surface: '#f5efdc', toolbar: '#eee8d5', dialog: '#fdf6e3', border: '#d3cbb7',
    text: '#073642', muted: '#4f6268', accent: '#1f6fa8', error: '#b8211e', paper: '#fdf6e3', ink: '#073642',
  }),
];

/* ── Colour arithmetic ── */

const HEX = /^#([0-9a-f]{6})$/i;
const SHORT_HEX = /^#([0-9a-f]{3})$/i;

/** `#rgb` or `#rrggbb` as lower-case `#rrggbb`, or null. */
export function normalizeHex(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (HEX.test(s)) return s.toLowerCase();
  const m = SHORT_HEX.exec(s);
  if (m) return `#${m[1].split('').map((c) => c + c).join('')}`.toLowerCase();
  return null;
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('')}`;
}

/** `a` moved `amount` (0–1) of the way to `b`. */
export function mix(a: string, b: string, amount: number): string {
  const x = rgb(a); const y = rgb(b);
  return toHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * amount) as [number, number, number]);
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = rgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = rgb(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours, 1–21. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a); const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Black or white, whichever reads better on `bg`. */
export function textOn(bg: string): string {
  return contrastRatio(bg, '#000000') >= contrastRatio(bg, '#ffffff') ? '#000000' : '#ffffff';
}

/** `color`, darkened just enough for white text on it to reach 4.5:1. */
function fillUnderWhite(color: string): string {
  let c = color;
  for (let i = 0; i < 20 && contrastRatio(c, '#ffffff') < 4.5; i++) c = mix(c, '#000000', 0.08);
  return c;
}

/* ── Tokens ── */

/** The CSS custom properties a theme sets, with their values. */
export function themeTokens(theme: ColorTheme, pages: ThemePages): Record<string, string> {
  const c = theme.colors;
  const dark = theme.base === 'dark';
  const tokens: Record<string, string> = {
    '--fd-bg': c.background,
    '--fd-toolbar-bg': c.toolbar,
    '--fd-menu-bg': c.toolbar,
    '--fd-menu-hover': mix(c.toolbar, c.text, 0.14),
    '--fd-toolbar-hover': mix(c.toolbar, c.text, 0.14),
    '--fd-navigator-bg': c.surface,
    '--fd-status-bg': c.surface,
    '--fd-dialog-bg': c.dialog,
    '--fd-dropdown-bg': c.dialog,
    '--fd-input-bg': dark ? mix(c.dialog, '#000000', 0.2) : mix(c.dialog, '#ffffff', 0.6),
    '--fd-border': c.border,
    '--fd-chrome-separator': rgba(c.text, 0.08),
    '--fd-chrome-shadow': dark ? '0 1px 3px rgba(0,0,0,0.3)' : '0 1px 3px rgba(0,0,0,0.08)',
    '--fd-text': c.text,
    '--fd-text-muted': c.muted,
    '--fd-overlay-subtle': rgba(c.text, 0.05),
    '--fd-overlay-light': rgba(c.text, 0.09),
    '--fd-overlay-medium': rgba(c.text, 0.16),
    '--fd-shadow': dark ? 'rgba(0,0,0,.4)' : 'rgba(0,0,0,.18)',
    '--fd-accent': c.accent,
    '--fd-accent-fill': c.accent,
    '--fd-accent-fill-edge': 'transparent',
    '--fd-on-accent': textOn(c.accent),
    // Every rule that fills with --fd-action-bg writes white text on it.
    '--fd-action-bg': fillUnderWhite(c.accent),
    '--fd-error-text': c.error,
  };
  if (pages === 'theme') {
    Object.assign(tokens, {
      '--page-paper': c.paper,
      '--page-ink': c.ink,
      '--page-ink-muted': mix(c.ink, c.paper, 0.45),
      '--page-ink-faint': mix(c.ink, c.paper, 0.6),
      '--page-ink-placeholder': mix(c.ink, c.paper, 0.7),
      '--page-grammar-style': c.accent,
    });
  }
  return tokens;
}

/** Whether the theme's paper is dark enough that black text on it vanishes. */
export function hasDarkPaper(theme: ColorTheme, pages: ThemePages): boolean {
  return pages === 'theme' && luminance(theme.colors.paper) < 0.18;
}

const ROOT = 'html:root[data-color-theme]:not([data-contrast="more"])';

/** The surfaces `[data-theme="light"]` rules in screenplay.css hard-code. */
const LIGHT_SURFACES = [
  `${ROOT} :is(.editor-main, .char-profiles-fullscreen.char-fs-list-mode) { background: var(--fd-bg); }`,
  `${ROOT} :is(.scene-navigator, .version-history-panel, .tags-panel, .script-notes-panel, .char-profiles-panel, .tags-pending) { background: var(--fd-navigator-bg); }`,
  `${ROOT} :is(.zoom-panel, .collab-activity-dropdown) { background: var(--fd-dropdown-bg); }`,
  `${ROOT} .page { outline-color: var(--fd-border); }`,
  `${ROOT} .menu-dropdown { border-color: var(--fd-border); }`,
].join('\n') + '\n';

/** The stylesheet for a theme. Screen only: print keeps white paper. */
export function themeStylesheet(theme: ColorTheme, pages: ThemePages): string {
  const decls = Object.entries(themeTokens(theme, pages)).map(([k, v]) => `  ${k}: ${v};`).join('\n');
  let css = `@media screen {\n${ROOT} {\n${decls}\n}\n`;
  // Light's own rules paint a few large surfaces in fixed greys rather than
  // tokens; under a light-based theme they take the theme's colours instead.
  if (theme.base === 'light') css += LIGHT_SURFACES;
  // Same as Dark Pages: explicit near-black text (pasted from Word, the
  // colour picker's default) is ink, not a choice — see InkAwareColor.ts.
  if (hasDarkPaper(theme, pages)) css += `${ROOT} .page [data-ink="dark"] { color: var(--page-ink) !important; }\n`;
  return `${css}}\n`;
}

const STYLE_ID = 'od-color-theme';

/**
 * Put a theme on the page, or take it off (null). Only the colour layer: the
 * caller sets the appearance underneath it (see appearanceFor).
 */
export function applyColorTheme(theme: ColorTheme | null, pages: ThemePages, doc: Document = document): void {
  try {
    const root = doc.documentElement;
    let style = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!theme) {
      root.removeAttribute('data-color-theme');
      style?.remove();
      return;
    }
    if (!style) {
      style = doc.createElement('style');
      style.id = STYLE_ID;
    }
    style.textContent = themeStylesheet(theme, pages);
    // Last in <head>. Source order is only a tie-break: the selector already
    // outranks the token rules, so stylesheets loaded later do not matter.
    doc.head.appendChild(style);
    root.setAttribute('data-color-theme', theme.id);
  } catch (err) {
    console.error('[colorThemes] could not apply the theme', err);
  }
}

/** The built-in appearance a theme sits on. */
export function appearanceFor(theme: ColorTheme, pages: ThemePages): 'light' | 'dark' | 'dark-pages' {
  if (theme.base === 'light') return 'light';
  return pages === 'theme' ? 'dark-pages' : 'dark';
}

/* ── Validation, storage and files ── */

/** A theme from storage or a file, cleaned up, or null if it is not one. */
export function normalizeTheme(raw: unknown): ColorTheme | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, MAX_THEME_NAME) : '';
  if (!name) return null;
  const base: ThemeBase | null = r.base === 'light' || r.base === 'dark' ? r.base : null;
  if (!base) return null;
  const src = r.colors && typeof r.colors === 'object' ? (r.colors as Record<string, unknown>) : null;
  if (!src) return null;
  const fallback = PRESET_THEMES.find((p) => p.base === base)!.colors;
  const colors = {} as ThemeColors;
  for (const key of THEME_COLOR_KEYS) {
    const v = normalizeHex(src[key]);
    // A file from a newer version may lack a colour this one adds; the
    // required ones decide whether it is a theme at all.
    if (!v && REQUIRED.includes(key)) return null;
    colors[key] = v ?? derivedDefault(key, src, fallback);
  }
  const id = typeof r.id === 'string' && /^[a-z0-9-]{1,80}$/i.test(r.id) ? r.id : newThemeId();
  return { id, name, base, colors };
}

const REQUIRED: readonly (keyof ThemeColors)[] = ['background', 'text', 'accent'];

function derivedDefault(key: keyof ThemeColors, src: Record<string, unknown>, fallback: ThemeColors): string {
  const bg = normalizeHex(src.background) ?? fallback.background;
  const text = normalizeHex(src.text) ?? fallback.text;
  switch (key) {
    case 'surface': case 'toolbar': return mix(bg, text, 0.05);
    case 'dialog': return mix(bg, text, 0.1);
    case 'border': return mix(bg, text, 0.2);
    case 'muted': return mix(text, bg, 0.3);
    case 'paper': return normalizeHex(src.surface) ?? mix(bg, text, 0.05);
    case 'ink': return text;
    default: return fallback[key];
  }
}

export function newThemeId(): string {
  const rand = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `custom-${rand}`;
}

export function parseColorThemeState(raw: string | null): ColorThemeState {
  if (!raw) return { ...DEFAULT_COLOR_THEME_STATE, custom: [] };
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const seen = new Set(PRESET_THEMES.map((p) => p.id));
    const custom: ColorTheme[] = [];
    for (const item of Array.isArray(data.custom) ? data.custom : []) {
      const theme = normalizeTheme(item);
      if (!theme || seen.has(theme.id)) continue;
      seen.add(theme.id);
      custom.push(theme);
      if (custom.length >= MAX_CUSTOM_THEMES) break;
    }
    const active = typeof data.active === 'string' && seen.has(data.active) ? data.active : null;
    const pages: ThemePages = data.pages === 'paper' ? 'paper' : 'theme';
    return { active, pages, custom };
  } catch (err) {
    console.warn('[colorThemes] ignoring unreadable saved themes', err);
    return { ...DEFAULT_COLOR_THEME_STATE, custom: [] };
  }
}

export function readColorThemeState(): ColorThemeState {
  try {
    return parseColorThemeState(localStorage.getItem(COLOR_THEMES_STORAGE_KEY));
  } catch (err) {
    console.warn('[colorThemes] could not read the saved themes', err);
    return { ...DEFAULT_COLOR_THEME_STATE, custom: [] };
  }
}

/** Remember the state. A storage failure is logged; the change still shows. */
export function saveColorThemeState(state: ColorThemeState): void {
  try {
    localStorage.setItem(COLOR_THEMES_STORAGE_KEY, JSON.stringify({
      active: state.active,
      pages: state.pages,
      custom: state.custom.map(({ id, name, base, colors }) => ({ id, name, base, colors })),
    }));
  } catch (err) {
    console.warn('[colorThemes] could not save the themes', err);
  }
}

/** A theme by id, among the ready-made ones and the writer's own. */
export function findTheme(id: string | null, custom: readonly ColorTheme[]): ColorTheme | null {
  if (!id) return null;
  return PRESET_THEMES.find((p) => p.id === id) ?? custom.find((c) => c.id === id) ?? null;
}

/** Themes as a file to share. */
export function serializeThemes(themes: readonly ColorTheme[]): string {
  return JSON.stringify({
    format: THEME_FILE_FORMAT,
    version: THEME_FILE_VERSION,
    themes: themes.map(({ name, base, colors }) => ({ name, base, colors })),
  }, null, 2);
}

/**
 * Themes read from a file: our own format, a bare list, or a single theme.
 * Each gets a fresh id. Throws with a message for the writer when the file
 * holds no themes.
 */
export function parseThemesFile(json: string): ColorTheme[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error(t('messages:themes.notJson'));
  }
  const d = data as Record<string, unknown> | null;
  const list = Array.isArray(data)
    ? data
    : d && typeof d === 'object' && d.format === THEME_FILE_FORMAT && Array.isArray(d.themes)
      ? d.themes
      : d && typeof d === 'object' && 'colors' in d
        ? [d]
        : null;
  if (!list) throw new Error(t('messages:themes.notThemes'));
  const themes = list.map(normalizeTheme).filter((x): x is ColorTheme => !!x).map((x) => ({ ...x, id: newThemeId() }));
  if (themes.length === 0) throw new Error(t('messages:themes.notThemes'));
  return themes;
}

/** `name`, or `name 2`, `name 3` … so it differs from every name in `taken`. */
export function uniqueThemeName(name: string, taken: Iterable<string>): string {
  const names = new Set([...taken].map((n) => n.toLowerCase()));
  const base = name.trim().slice(0, MAX_THEME_NAME - 3) || 'Theme';
  if (!names.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) {
    const candidate = `${base} ${i}`;
    if (!names.has(candidate.toLowerCase())) return candidate;
  }
}

/** Pairs a writer should be warned about when they fall under 4.5:1. */
export function contrastWarnings(theme: ColorTheme, pages: ThemePages): { pair: 'text' | 'muted' | 'ink'; ratio: number }[] {
  const c = theme.colors;
  const out: { pair: 'text' | 'muted' | 'ink'; ratio: number }[] = [];
  const worst = (fg: string) => Math.min(...[c.background, c.surface, c.toolbar, c.dialog].map((bg) => contrastRatio(fg, bg)));
  const text = worst(c.text);
  if (text < 4.5) out.push({ pair: 'text', ratio: text });
  const muted = worst(c.muted);
  if (muted < 4.5) out.push({ pair: 'muted', ratio: muted });
  if (pages === 'theme') {
    const ink = contrastRatio(c.ink, c.paper);
    if (ink < 4.5) out.push({ pair: 'ink', ratio: ink });
  }
  return out;
}
