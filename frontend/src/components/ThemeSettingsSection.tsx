import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useEditorStore } from '../stores/editorStore';
import { applyAppearance, type Appearance } from '../utils/appearance';
import {
  applyColorTheme, appearanceFor, contrastWarnings, findTheme, newThemeId, normalizeHex, parseThemesFile,
  serializeThemes, uniqueThemeName, MAX_CUSTOM_THEMES, MAX_THEME_NAME, PRESET_THEMES, THEME_COLOR_KEYS,
  type ColorTheme, type ThemeColors,
} from '../utils/colorThemes';
import { openTextFile, saveFile } from '../utils/fileOps';
import { confirmAction } from '../utils/confirmAction';
import { sanitizeExportFilename } from '../utils/exportFilename';
import Select from './Select';
import { showToast } from './Toast';

// i18n-ignore: file-dialog filter name written by the OS dialog; a file kind, not UI wording
const JSON_FILTER = [{ name: 'OpenDraft themes', extensions: ['json'] }];

/** What a tile shows: a strip of chrome, the page and a line of ink. */
interface Swatch { background: string; toolbar: string; paper: string; ink: string; accent: string }

/** The built-in appearances, drawn with the colours screenplay.css gives them. */
const BUILT_IN: { id: Appearance; labelKey: 'menu:view.light' | 'menu:view.dark' | 'menu:view.darkPages' | 'menu:view.midnight'; swatch: Swatch }[] = [
  { id: 'light', labelKey: 'menu:view.light', swatch: { background: '#e8e8e8', toolbar: '#f4f4f4', paper: '#ffffff', ink: '#1a1a1a', accent: '#145da9' } },
  { id: 'dark', labelKey: 'menu:view.dark', swatch: { background: '#2b2b2b', toolbar: '#353535', paper: '#ffffff', ink: '#000000', accent: '#4a9eff' } },
  { id: 'dark-pages', labelKey: 'menu:view.darkPages', swatch: { background: '#2b2b2b', toolbar: '#353535', paper: '#1e1e1e', ink: '#d8d8d8', accent: '#4a9eff' } },
  { id: 'midnight', labelKey: 'menu:view.midnight', swatch: { background: '#2b2b2b', toolbar: '#353535', paper: '#2b2d31', ink: '#e3e3e3', accent: '#4a9eff' } },
];

/** Put back what is saved, after a live preview. */
function restoreSaved(): void {
  const s = useEditorStore.getState();
  const saved = findTheme(s.colorThemes.active, s.colorThemes.custom);
  if (saved) s.setColorTheme(saved.id);
  else {
    applyColorTheme(null, s.colorThemes.pages);
    applyAppearance(s.appearance);
  }
}

const ThemeTile: React.FC<{ name: string; swatch: Swatch; selected: boolean; onSelect: () => void }> = ({ name, swatch, selected, onSelect }) => (
  <button
    type="button"
    role="radio"
    aria-checked={selected}
    className={`theme-tile${selected ? ' selected' : ''}`}
    onClick={onSelect}
  >
    <span className="theme-tile-swatch" aria-hidden="true" style={{ background: swatch.background }}>
      <span className="theme-tile-bar" style={{ background: swatch.toolbar }}>
        <span className="theme-tile-dot" style={{ background: swatch.accent }} />
      </span>
      <span className="theme-tile-page" style={{ background: swatch.paper }}>
        <span className="theme-tile-line" style={{ background: swatch.ink }} />
        <span className="theme-tile-line short" style={{ background: swatch.ink }} />
      </span>
    </span>
    <span className="theme-tile-name">{name}</span>
  </button>
);

/**
 * Settings → General → Themes (issue #478): pick Light, Dark, Dark Pages or a
 * colour theme; make, edit, import and export the writer's own themes.
 */
const ThemeSettingsSection: React.FC = () => {
  const { t } = useTranslation(['settings', 'common', 'menu']);
  const appearance = useEditorStore((s) => s.appearance);
  const setAppearance = useEditorStore((s) => s.setAppearance);
  const colorThemes = useEditorStore((s) => s.colorThemes);
  const setColorTheme = useEditorStore((s) => s.setColorTheme);
  const setThemePages = useEditorStore((s) => s.setThemePages);
  const saveCustomTheme = useEditorStore((s) => s.saveCustomTheme);
  const deleteCustomTheme = useEditorStore((s) => s.deleteCustomTheme);
  const sectionRef = useRef<HTMLElement>(null);
  /** The theme being edited, shown live until Save or Cancel. */
  const [draft, setDraft] = useState<ColorTheme | null>(null);
  const draftRef = useRef<ColorTheme | null>(null);
  useEffect(() => { draftRef.current = draft; }, [draft]);

  const { active, pages, custom } = colorThemes;
  const atLimit = custom.length >= MAX_CUSTOM_THEMES;

  // View → Theme → Customize Themes… lands here as /settings#themes.
  useEffect(() => {
    if (window.location.hash === '#themes') sectionRef.current?.scrollIntoView({ block: 'start' });
  }, []);

  // Leaving Settings mid-edit must not leave the unsaved colours on screen.
  useEffect(() => () => { if (draftRef.current) restoreSaved(); }, []);

  const preview = (theme: ColorTheme) => {
    applyAppearance(appearanceFor(theme, pages));
    applyColorTheme(theme, pages);
  };

  const editDraft = (theme: ColorTheme) => {
    setDraft(theme);
    preview(theme);
  };

  const startNew = () => {
    const from = findTheme(active, custom) ?? PRESET_THEMES.find((p) => p.base === (appearance === 'light' ? 'light' : 'dark'))!;
    editDraft({
      id: newThemeId(),
      name: uniqueThemeName(t('themes.copyName', { name: from.name }), custom.map((c) => c.name)),
      base: from.base,
      colors: { ...from.colors },
    });
  };

  const duplicate = (theme: ColorTheme) => {
    if (atLimit) return;
    saveCustomTheme({
      id: newThemeId(),
      name: uniqueThemeName(t('themes.copyName', { name: theme.name }), custom.map((c) => c.name)),
      base: theme.base,
      colors: { ...theme.colors },
    });
  };

  const save = () => {
    if (!draft) return;
    const name = draft.name.trim();
    if (!name) {
      showToast(t('themes.nameRequired'), 'error');
      return;
    }
    const others = custom.filter((c) => c.id !== draft.id).map((c) => c.name);
    const theme = { ...draft, name: uniqueThemeName(name, [...others, ...PRESET_THEMES.map((p) => p.name)]) };
    saveCustomTheme(theme);
    setDraft(null);
    setColorTheme(theme.id);
  };

  const cancel = () => {
    setDraft(null);
    restoreSaved();
  };

  const remove = async (theme: ColorTheme) => {
    if (!(await confirmAction(t('themes.confirmDelete', { name: theme.name })))) return;
    deleteCustomTheme(theme.id);
  };

  const exportThemes = async (themes: ColorTheme[], filename: string) => {
    try {
      await saveFile(serializeThemes(themes), `${sanitizeExportFilename(filename)}.json`, JSON_FILTER);
    } catch (err) {
      showToast(t('themes.exportFailed', { error: err instanceof Error ? err.message : String(err) }), 'error');
    }
  };

  const importThemes = async () => {
    try {
      const file = await openTextFile(JSON_FILTER);
      if (!file) return;
      const incoming = parseThemesFile(file.content);
      const room = MAX_CUSTOM_THEMES - custom.length;
      const names = [...custom.map((c) => c.name), ...PRESET_THEMES.map((p) => p.name)];
      const added = incoming.slice(0, Math.max(0, room)).map((theme) => {
        const named = { ...theme, name: uniqueThemeName(theme.name, names) };
        names.push(named.name);
        return named;
      });
      added.forEach(saveCustomTheme);
      if (added.length < incoming.length) showToast(t('themes.limitReached', { count: MAX_CUSTOM_THEMES }), 'info');
      else showToast(t('themes.imported', { count: added.length }), 'success');
    } catch (err) {
      showToast(t('themes.importFailed', { error: err instanceof Error ? err.message : String(err) }), 'error');
    }
  };

  const setColor = (key: keyof ThemeColors, value: string) => {
    if (!draft) return;
    const hex = normalizeHex(value);
    if (!hex) return;
    editDraft({ ...draft, colors: { ...draft.colors, [key]: hex } });
  };

  const swatchOf = (theme: ColorTheme): Swatch => {
    const themedPages = pages === 'theme';
    return {
      background: theme.colors.background,
      toolbar: theme.colors.toolbar,
      paper: themedPages ? theme.colors.paper : '#ffffff',
      ink: themedPages ? theme.colors.ink : '#000000',
      accent: theme.colors.accent,
    };
  };

  const warnings = draft ? contrastWarnings(draft, pages) : [];

  return (
    <section className="settings-section" id="themes" ref={sectionRef}>
      <h3 className="settings-section-title">{t('themes.title')}</h3>
      <p className="settings-section-desc">{t('themes.description')}</p>

      <div className="settings-row">
        <label id="settings-theme-label">{t('themes.pick')}</label>
      </div>
      <div className="theme-grid" role="radiogroup" aria-labelledby="settings-theme-label">
        {BUILT_IN.map((b) => (
          <ThemeTile
            key={b.id}
            name={t(b.labelKey)}
            swatch={b.swatch}
            selected={!active && appearance === b.id}
            onSelect={() => { if (draft) cancel(); setAppearance(b.id); }}
          />
        ))}
        {[...PRESET_THEMES, ...custom].map((theme) => (
          <ThemeTile
            key={theme.id}
            name={theme.name}
            swatch={swatchOf(theme)}
            selected={active === theme.id}
            onSelect={() => { if (draft) cancel(); setColorTheme(theme.id); }}
          />
        ))}
      </div>

      <div className="settings-row">
        <label>
          <input
            type="checkbox"
            checked={pages === 'theme'}
            onChange={(e) => {
              setThemePages(e.target.checked ? 'theme' : 'paper');
              if (draft) {
                const next = e.target.checked ? 'theme' : 'paper';
                applyAppearance(appearanceFor(draft, next));
                applyColorTheme(draft, next);
              }
            }}
          />{' '}
          {t('themes.colorPages')}
        </label>
        <div className="settings-hint">{t('themes.colorPagesHint')}</div>
      </div>

      <h4 className="theme-subtitle">{t('themes.yourThemes')}</h4>
      {custom.length === 0 && !draft && <p className="settings-hint">{t('themes.empty')}</p>}
      {custom.length > 0 && (
        <ul className="theme-list">
          {custom.map((theme) => (
            <li key={theme.id} className="theme-list-row">
              <span className="theme-list-name">{theme.name}</span>
              <span className="theme-list-base">{theme.base === 'light' ? t('menu:view.light') : t('menu:view.dark')}</span>
              <span className="theme-list-actions">
                <button className="dialog-btn" onClick={() => editDraft({ ...theme, colors: { ...theme.colors } })} disabled={!!draft}>{t('common:edit')}</button>
                <button className="dialog-btn" onClick={() => duplicate(theme)} disabled={!!draft || atLimit}>{t('themes.duplicate')}</button>
                <button className="dialog-btn" onClick={() => void exportThemes([theme], theme.name)}>{t('themes.exportOne')}</button>
                <button className="dialog-btn" onClick={() => void remove(theme)} disabled={draft?.id === theme.id}>{t('common:delete')}</button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {draft && (
        <div className="theme-editor" role="group" aria-label={t('themes.editorLabel')}>
          <div className="theme-editor-head">
            <label className="macro-field">
              <span>{t('common:name')}</span>
              <input
                className="dialog-input"
                value={draft.name}
                maxLength={MAX_THEME_NAME}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            <label className="macro-field">
              <span>{t('themes.base')}</span>
              <Select value={draft.base} onChange={(e) => editDraft({ ...draft, base: e.target.value === 'light' ? 'light' : 'dark' })}>
                <option value="dark">{t('menu:view.dark')}</option>
                <option value="light">{t('menu:view.light')}</option>
              </Select>
            </label>
          </div>
          <div className="theme-color-grid">
            {THEME_COLOR_KEYS.map((key) => (
              <label key={key} className="theme-color-field">
                <input
                  type="color"
                  value={draft.colors[key]}
                  onChange={(e) => setColor(key, e.target.value)}
                />
                <span className="theme-color-text">
                  <span>{t(`themes.colors.${key}`)}</span>
                  <input
                    className="dialog-input theme-color-hex"
                    // A colour code is the same in every language.
                    dir="ltr"
                    defaultValue={draft.colors[key]}
                    key={`${key}-${draft.colors[key]}`}
                    aria-label={t('themes.hexLabel', { name: t(`themes.colors.${key}`) })}
                    onBlur={(e) => {
                      if (normalizeHex(e.target.value)) setColor(key, e.target.value);
                      else e.target.value = draft.colors[key];
                    }}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                  />
                </span>
              </label>
            ))}
          </div>
          {warnings.map((w) => (
            <div key={w.pair} className="settings-hint settings-hint-warning">
              {t(`themes.contrast.${w.pair}`, { ratio: w.ratio.toFixed(1) })}
            </div>
          ))}
          <div className="macro-toolbar">
            <button className="dialog-btn dialog-btn-primary" onClick={save}>{t('common:save')}</button>
            <button className="dialog-btn" onClick={cancel}>{t('common:cancel')}</button>
          </div>
        </div>
      )}

      {!draft && (
        <div className="macro-toolbar">
          <button className="dialog-btn dialog-btn-primary" onClick={startNew} disabled={atLimit}>{t('themes.new')}</button>
          <button className="dialog-btn" onClick={() => void importThemes()} disabled={atLimit}>{t('themes.import')}</button>
          <button className="dialog-btn" onClick={() => void exportThemes(custom, t('themes.exportFileName'))} disabled={custom.length === 0}>{t('themes.exportAll')}</button>
        </div>
      )}
      <div className="settings-hint">{t('themes.footerHint')}</div>
    </section>
  );
};

export default ThemeSettingsSection;
