import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSettingsStore } from '../stores/settingsStore';
import ShortcutField from './ShortcutField';
import { elementLabel } from '../editor/elementLabels';
import { macroLabel } from '../utils/macros';
import { formatShortcut, isMacPlatform } from '../utils/shortcuts';
import {
  SHORTCUT_COMMANDS, commandClashes, parseShortcutsFile, resolvedShortcuts, serializeShortcuts, suggestedSwap,
  type ShortcutClash, type ShortcutCommand, type ShortcutCommandId, type ShortcutGroup,
} from '../utils/keyboardShortcuts';
import { openTextFile, saveFile } from '../utils/fileOps';
import { confirmAction } from '../utils/confirmAction';
import { showToast } from './Toast';

// i18n-ignore: file-dialog filter name written by the OS dialog; a file kind, not UI wording
const JSON_FILTER = [{ name: 'OpenDraft shortcuts', extensions: ['json'] }];

const GROUPS: ShortcutGroup[] = ['file', 'edit', 'format', 'view'];

/** Settings → Writing Tools → Keyboard Shortcuts: remap, turn off or reset the app's shortcuts. */
const KeyboardShortcutsSection: React.FC = () => {
  const { t } = useTranslation(['settings', 'common', 'menu', 'editor']);
  const overrides = useSettingsStore((s) => s.shortcutOverrides);
  const setCommandShortcut = useSettingsStore((s) => s.setCommandShortcut);
  const resetShortcuts = useSettingsStore((s) => s.resetShortcuts);
  const setShortcutOverrides = useSettingsStore((s) => s.setShortcutOverrides);
  const elementMenuShortcut = useSettingsStore((s) => s.elementMenuShortcut);
  const macros = useSettingsStore((s) => s.macros);

  const bindings = useMemo(() => resolvedShortcuts(overrides), [overrides]);
  /** The last command given new keys, and the keys it had, so a clash can offer a swap. */
  const [lastChange, setLastChange] = useState<{ id: ShortcutCommandId; previous: string } | null>(null);

  const change = (id: ShortcutCommandId, spec: string) => {
    setLastChange({ id, previous: bindings[id] });
    setCommandShortcut(id, spec);
  };

  const handleExport = async () => {
    try {
      await saveFile(serializeShortcuts(overrides), 'OpenDraft Shortcuts.json', JSON_FILTER);
    } catch (err) {
      showToast(t('shortcuts.exportFailed', { error: err instanceof Error ? err.message : String(err) }), 'error');
    }
  };

  const handleImport = async () => {
    try {
      const file = await openTextFile(JSON_FILTER);
      if (!file) return;
      const incoming = parseShortcutsFile(file.content);
      if (Object.keys(overrides).length && !(await confirmAction(t('shortcuts.confirmImport')))) return;
      setShortcutOverrides(incoming);
      setLastChange(null);
      const count = Object.keys(incoming).length;
      showToast(count ? t('shortcuts.imported', { count }) : t('shortcuts.importedDefaults'), 'success');
    } catch (err) {
      showToast(t('shortcuts.importFailed', { error: err instanceof Error ? err.message : String(err) }), 'error');
    }
  };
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

  const swap = lastChange ? suggestedSwap(lastChange.id, lastChange.previous, bindings) : null;
  const swapFor = lastChange?.id;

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
                  <ShortcutField id={`shortcut-${c.id}`} value={bindings[c.id]} onChange={(spec) => change(c.id, spec)} />
                  <button
                    type="button"
                    className="shortcut-clear"
                    disabled={!changed}
                    aria-label={t('shortcuts.resetOne', { name })}
                    onClick={() => change(c.id, c.defaultSpec)}
                  >
                    {t('shortcuts.reset')}
                  </button>
                  {clash && (
                    <div className="settings-hint settings-hint-warning shortcut-row-clash">
                      {clashText(clash)}
                      {swap && swapFor === c.id && (
                        <>
                          {' '}
                          <button type="button" className="shortcut-swap" onClick={() => { change(swap.id, swap.spec); setLastChange(null); }}>
                            {swap.spec
                              ? t('shortcuts.swap', { name: nameOf(SHORTCUT_COMMANDS.find((o) => o.id === swap.id)!), keys: formatShortcut(swap.spec) })
                              : t('shortcuts.takeFrom', { name: nameOf(SHORTCUT_COMMANDS.find((o) => o.id === swap.id)!) })}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      <div className="macro-toolbar">
        <button type="button" className="dialog-btn" disabled={!Object.keys(overrides).length} onClick={() => { resetShortcuts(); setLastChange(null); }}>
          {t('shortcuts.resetAll')}
        </button>
        <button type="button" className="dialog-btn" onClick={() => void handleImport()}>{t('shortcuts.import')}</button>
        <button type="button" className="dialog-btn" disabled={!Object.keys(overrides).length} onClick={() => void handleExport()}>{t('shortcuts.export')}</button>
      </div>
      <p className="settings-hint">{isMacPlatform() ? t('shortcuts.hintMac') : t('shortcuts.hintOther')}</p>
    </section>
  );
};

export default KeyboardShortcutsSection;
