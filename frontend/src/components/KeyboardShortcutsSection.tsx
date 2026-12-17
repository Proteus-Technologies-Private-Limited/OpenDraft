import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useSettingsStore } from '../stores/settingsStore';
import ShortcutField from './ShortcutField';
import { elementLabel } from '../editor/elementLabels';
import { macroLabel } from '../utils/macros';
import { isMacPlatform } from '../utils/shortcuts';
import {
  SHORTCUT_COMMANDS, commandClashes, resolvedShortcuts,
  type ShortcutClash, type ShortcutCommand, type ShortcutGroup,
} from '../utils/keyboardShortcuts';

const GROUPS: ShortcutGroup[] = ['file', 'edit', 'format', 'view'];

/** Settings → Writing Tools → Keyboard Shortcuts: remap, turn off or reset the app's shortcuts. */
const KeyboardShortcutsSection: React.FC = () => {
  const { t } = useTranslation(['settings', 'common', 'menu', 'editor']);
  const overrides = useSettingsStore((s) => s.shortcutOverrides);
  const setCommandShortcut = useSettingsStore((s) => s.setCommandShortcut);
  const resetShortcuts = useSettingsStore((s) => s.resetShortcuts);
  const elementMenuShortcut = useSettingsStore((s) => s.elementMenuShortcut);
  const macros = useSettingsStore((s) => s.macros);

  const bindings = useMemo(() => resolvedShortcuts(overrides), [overrides]);
  const clashes = useMemo(() => commandClashes(bindings, [
    { spec: elementMenuShortcut, label: t('editing.shortcut') },
    ...macros.map((m) => ({ spec: m.shortcut, label: macroLabel(m) })),
  ]), [bindings, elementMenuShortcut, macros, t]);

  // Menu labels end in "…" where they open a dialog; a list of commands reads better without it.
  const nameOf = (c: ShortcutCommand): string =>
    c.element ? elementLabel(c.element) : String(t(c.labelKey as never)).replace(/(…|\.\.\.)$/, '');
  const clashText = (clash: ShortcutClash): string => {
    if (clash.kind === 'command') return t('shortcuts.clash', { name: nameOf(SHORTCUT_COMMANDS.find((c) => c.id === clash.id)!) });
    if (clash.kind === 'reserved') return t('shortcuts.clashReserved', { name: t(clash.labelKey as never) });
    return t('shortcuts.clash', { name: clash.label });
  };
  const groupTitle: Record<ShortcutGroup, string> = {
    file: t('menu:file.file'),
    edit: t('menu:edit.edit'),
    format: t('menu:format.format'),
    view: t('menu:view.view'),
  };

  return (
    <section className="settings-section" id="shortcuts">
      <h3 className="settings-section-title">{t('shortcuts.title')}</h3>
      <p className="settings-section-desc">{t('shortcuts.description')}</p>

      {GROUPS.map((group) => (
        <div key={group} className="shortcut-group" role="group" aria-labelledby={`shortcut-group-${group}`}>
          <h4 className="shortcut-group-title" id={`shortcut-group-${group}`}>{groupTitle[group]}</h4>
          <ul className="shortcut-list">
            {SHORTCUT_COMMANDS.filter((c) => c.group === group).map((c) => {
              const clash = clashes.get(c.id);
              const changed = overrides[c.id] !== undefined;
              const name = nameOf(c);
              return (
                <li key={c.id} className="shortcut-row">
                  <label className="shortcut-row-name" htmlFor={`shortcut-${c.id}`}>{name}</label>
                  <ShortcutField id={`shortcut-${c.id}`} value={bindings[c.id]} onChange={(spec) => setCommandShortcut(c.id, spec)} />
                  <button
                    type="button"
                    className="shortcut-clear"
                    disabled={!changed}
                    aria-label={t('shortcuts.resetOne', { name })}
                    onClick={() => setCommandShortcut(c.id, c.defaultSpec)}
                  >
                    {t('shortcuts.reset')}
                  </button>
                  {clash && <div className="settings-hint settings-hint-warning shortcut-row-clash">{clashText(clash)}</div>}
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      <div className="settings-row">
        <button type="button" className="dialog-btn" disabled={!Object.keys(overrides).length} onClick={resetShortcuts}>
          {t('shortcuts.resetAll')}
        </button>
      </div>
      <p className="settings-hint">{isMacPlatform() ? t('shortcuts.hintMac') : t('shortcuts.hintOther')}</p>
    </section>
  );
};

export default KeyboardShortcutsSection;
