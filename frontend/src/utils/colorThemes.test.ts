import { describe, expect, it } from 'vitest';
import {
  appearanceFor, applyColorTheme, contrastRatio, contrastWarnings, findTheme, hasDarkPaper, mix, normalizeHex,
  normalizeTheme, parseColorThemeState, parseThemesFile, PRESET_THEMES, serializeThemes, textOn, themeStylesheet,
  themeTokens, uniqueThemeName, MAX_CUSTOM_THEMES, THEME_COLOR_KEYS, type ColorTheme,
} from './colorThemes';

const custom = (over: Partial<ColorTheme> = {}): ColorTheme => ({
  id: 'custom-1', name: 'Mine', base: 'dark', colors: { ...PRESET_THEMES[0].colors }, ...over,
});

describe('ready-made themes', () => {
  it('have unique ids and names and every colour', () => {
    expect(new Set(PRESET_THEMES.map((p) => p.id)).size).toBe(PRESET_THEMES.length);
    expect(new Set(PRESET_THEMES.map((p) => p.name)).size).toBe(PRESET_THEMES.length);
    for (const p of PRESET_THEMES) {
      for (const key of THEME_COLOR_KEYS) expect(normalizeHex(p.colors[key]), `${p.id}.${key}`).toBe(p.colors[key]);
    }
  });

  it.each(PRESET_THEMES.map((p) => [p.id, p] as const))('%s is readable (WCAG AA)', (_id, p) => {
    const c = p.colors;
    for (const bg of [c.background, c.surface, c.toolbar, c.dialog]) {
      expect(contrastRatio(c.text, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.muted, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.error, bg)).toBeGreaterThanOrEqual(4.5);
      // The accent draws focus rings and chosen controls: 3:1 (WCAG 1.4.11).
      expect(contrastRatio(c.accent, bg)).toBeGreaterThanOrEqual(3);
    }
    expect(contrastRatio(c.ink, c.paper)).toBeGreaterThanOrEqual(7);
    expect(contrastWarnings(p, 'theme')).toEqual([]);
  });

  it('come in light and dark', () => {
    expect(PRESET_THEMES.some((p) => p.base === 'light')).toBe(true);
    expect(PRESET_THEMES.some((p) => p.base === 'dark')).toBe(true);
  });
});

describe('colour arithmetic', () => {
  it('normalises hex', () => {
    expect(normalizeHex('#ABC')).toBe('#aabbcc');
    expect(normalizeHex(' #A1B2C3 ')).toBe('#a1b2c3');
    expect(normalizeHex('red')).toBeNull();
    expect(normalizeHex('#12345')).toBeNull();
    expect(normalizeHex(42)).toBeNull();
  });
  it('mixes and measures contrast', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(textOn('#ffff00')).toBe('#000000');
    expect(textOn('#1a237e')).toBe('#ffffff');
  });
});

describe('tokens and stylesheet', () => {
  it('sets chrome tokens, and page tokens only when pages follow the theme', () => {
    const theme = PRESET_THEMES.find((p) => p.id === 'nord')!;
    const withPages = themeTokens(theme, 'theme');
    expect(withPages['--fd-bg']).toBe(theme.colors.background);
    expect(withPages['--page-paper']).toBe(theme.colors.paper);
    expect(withPages['--page-ink']).toBe(theme.colors.ink);
    const paper = themeTokens(theme, 'paper');
    expect(paper['--fd-bg']).toBe(theme.colors.background);
    expect(paper['--page-paper']).toBeUndefined();
  });

  it('keeps white text readable on the action fill', () => {
    for (const p of PRESET_THEMES) {
      expect(contrastRatio(themeTokens(p, 'theme')['--fd-action-bg'], '#ffffff')).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('is screen only and gives way to Increase Contrast', () => {
    const css = themeStylesheet(PRESET_THEMES[0], 'theme');
    expect(css.startsWith('@media screen {')).toBe(true);
    expect(css).toContain(':not([data-contrast="more"])');
  });

  it('turns pasted black text into ink on dark paper only', () => {
    const mocha = PRESET_THEMES.find((p) => p.id === 'catppuccin-mocha')!;
    const latte = PRESET_THEMES.find((p) => p.id === 'catppuccin-latte')!;
    expect(hasDarkPaper(mocha, 'theme')).toBe(true);
    expect(hasDarkPaper(mocha, 'paper')).toBe(false);
    expect(hasDarkPaper(latte, 'theme')).toBe(false);
    expect(themeStylesheet(mocha, 'theme')).toContain('[data-ink="dark"]');
    expect(themeStylesheet(latte, 'theme')).not.toContain('[data-ink="dark"]');
  });

  it('repaints the hard-coded Light surfaces only under a light-based theme', () => {
    const latte = PRESET_THEMES.find((p) => p.id === 'catppuccin-latte')!;
    const nord = PRESET_THEMES.find((p) => p.id === 'nord')!;
    expect(themeStylesheet(latte, 'theme')).toContain('.editor-main');
    expect(themeStylesheet(nord, 'theme')).not.toContain('.editor-main');
  });

  it('sits on the matching appearance', () => {
    expect(appearanceFor(custom({ base: 'light' }), 'theme')).toBe('light');
    expect(appearanceFor(custom({ base: 'dark' }), 'theme')).toBe('dark-pages');
    expect(appearanceFor(custom({ base: 'dark' }), 'paper')).toBe('dark');
  });
});

describe('applyColorTheme', () => {
  /** Just enough of a document for one <style> and the root's attributes. */
  function fakeDocument() {
    const attrs = new Map<string, string>();
    const byId = new Map<string, { id: string; textContent: string; remove: () => void }>();
    const doc = {
      documentElement: {
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        removeAttribute: (k: string) => attrs.delete(k),
      },
      getElementById: (id: string) => byId.get(id) ?? null,
      createElement: () => {
        const el = { id: '', textContent: '', remove: () => byId.delete(el.id) };
        return el;
      },
      head: { appendChild: (el: { id: string; textContent: string; remove: () => void }) => byId.set(el.id, el) },
    };
    return { doc: doc as unknown as Document, attrs, byId };
  }

  it('adds one style element and the attribute, and takes them off again', () => {
    const { doc, attrs, byId } = fakeDocument();
    applyColorTheme(PRESET_THEMES[0], 'theme', doc);
    applyColorTheme(PRESET_THEMES[1], 'theme', doc);
    expect(byId.size).toBe(1);
    expect(byId.get('od-color-theme')?.textContent).toContain(PRESET_THEMES[1].colors.background);
    expect(attrs.get('data-color-theme')).toBe(PRESET_THEMES[1].id);
    applyColorTheme(null, 'theme', doc);
    expect(byId.size).toBe(0);
    expect(attrs.has('data-color-theme')).toBe(false);
  });
});

describe('storage', () => {
  it('reads nothing or junk as no theme', () => {
    expect(parseColorThemeState(null)).toEqual({ active: null, pages: 'theme', custom: [] });
    expect(parseColorThemeState('{nope')).toEqual({ active: null, pages: 'theme', custom: [] });
  });

  it('keeps valid themes, drops bad ones and an unknown active id', () => {
    const raw = JSON.stringify({
      active: 'gone', pages: 'paper',
      custom: [custom(), { name: 'no colours', base: 'dark' }, custom({ id: 'nord', name: 'Clash' })],
    });
    const state = parseColorThemeState(raw);
    expect(state.active).toBeNull();
    expect(state.pages).toBe('paper');
    expect(state.custom.map((c) => c.id)).toEqual(['custom-1']);
  });

  it('remembers a ready-made or custom active theme', () => {
    expect(parseColorThemeState(JSON.stringify({ active: 'dracula' })).active).toBe('dracula');
    expect(parseColorThemeState(JSON.stringify({ active: 'custom-1', custom: [custom()] })).active).toBe('custom-1');
  });

  it('caps the number of custom themes', () => {
    const many = Array.from({ length: MAX_CUSTOM_THEMES + 5 }, (_, i) => custom({ id: `custom-${i}`, name: `T${i}` }));
    expect(parseColorThemeState(JSON.stringify({ custom: many })).custom).toHaveLength(MAX_CUSTOM_THEMES);
  });

  it('finds themes among both lists', () => {
    expect(findTheme('nord', [])?.name).toBe('Nord');
    expect(findTheme('custom-1', [custom()])?.name).toBe('Mine');
    expect(findTheme(null, [])).toBeNull();
  });
});

describe('theme files', () => {
  it('round-trips, with fresh ids', () => {
    const themes = parseThemesFile(serializeThemes([custom(), custom({ id: 'custom-2', name: 'Light one', base: 'light' })]));
    expect(themes.map((x) => x.name)).toEqual(['Mine', 'Light one']);
    expect(themes[1].base).toBe('light');
    expect(themes[0].colors).toEqual(PRESET_THEMES[0].colors);
    expect(themes[0].id).not.toBe('custom-1');
  });

  it('takes a single theme or a bare list', () => {
    const one = { name: 'Solo', base: 'light', colors: PRESET_THEMES[1].colors };
    expect(parseThemesFile(JSON.stringify(one))).toHaveLength(1);
    expect(parseThemesFile(JSON.stringify([one, one]))).toHaveLength(2);
  });

  it('fills colours a file leaves out from the ones it has', () => {
    const theme = normalizeTheme({ name: 'Sparse', base: 'dark', colors: { background: '#101010', text: '#f0f0f0', accent: '#ff8800' } })!;
    expect(theme.colors.ink).toBe('#f0f0f0');
    for (const key of THEME_COLOR_KEYS) expect(normalizeHex(theme.colors[key])).not.toBeNull();
  });

  it('refuses what is not a theme', () => {
    expect(() => parseThemesFile('not json')).toThrow();
    expect(() => parseThemesFile(JSON.stringify({ format: 'something-else' }))).toThrow();
    expect(() => parseThemesFile(JSON.stringify([{ name: 'x', base: 'dark', colors: { background: 'blue' } }]))).toThrow();
    expect(normalizeTheme({ name: '', base: 'dark', colors: PRESET_THEMES[0].colors })).toBeNull();
    expect(normalizeTheme({ name: 'x', base: 'sepia', colors: PRESET_THEMES[0].colors })).toBeNull();
  });
});

describe('names and warnings', () => {
  it('makes a name unique, ignoring case', () => {
    expect(uniqueThemeName('Nord', ['nord'])).toBe('Nord 2');
    expect(uniqueThemeName('Nord', ['Nord', 'Nord 2'])).toBe('Nord 3');
    expect(uniqueThemeName('Fresh', ['Nord'])).toBe('Fresh');
  });

  it('warns about unreadable colours', () => {
    const bad = custom({ colors: { ...PRESET_THEMES[0].colors, text: '#222233', ink: '#1f1f2f' } });
    expect(contrastWarnings(bad, 'theme').map((w) => w.pair)).toEqual(['text', 'ink']);
    expect(contrastWarnings(bad, 'paper').map((w) => w.pair)).toEqual(['text']);
  });
});
