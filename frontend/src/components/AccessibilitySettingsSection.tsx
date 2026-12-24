/**
 * Settings › Accessibility: contrast, a screen-only reading font, interface text spacing, spoken caret
 * announcements and single-key shortcuts (stores/accessibilityStore.ts), with
 * links to the accessibility statement and the manual page.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import Select from './Select';
import { useAccessibilityStore, type ContrastPreference, type ReadingFont } from '../stores/accessibilityStore';
import { formatShortcut } from '../utils/shortcuts';
import { WHERE_AM_I_SHORTCUT } from '../hooks/useCaretAnnouncements';

const AccessibilitySettingsSection: React.FC<{ onOpenManual?: () => void }> = ({ onOpenManual }) => {
  const { t } = useTranslation('a11y');
  const { contrast, textSpacing, announceNavigation, singleKeyShortcuts, readingFont, tagPdfs, caretColor, setPrefs } = useAccessibilityStore();

  const largeToolbarIcons = useAccessibilityStore((s) => s.largeToolbarIcons);
  const check = (id: string, checked: boolean, label: string, hint: string, onChange: (v: boolean) => void) => (
    <div className="settings-row settings-row-check">
      <label htmlFor={id}>
        <input id={id} type="checkbox" checked={checked} aria-describedby={`${id}-hint`}
          onChange={(e) => onChange(e.target.checked)} />
        {label}
      </label>
      <div className="settings-hint" id={`${id}-hint`}>{hint}</div>
    </div>
  );

  return (
    <>
      <section className="settings-section">
        <h3 className="settings-section-title">{t('settings.seeing')}</h3>
        <div className="settings-row">
          <label htmlFor="a11y-contrast">{t('settings.contrast')}</label>
          <Select id="a11y-contrast" value={contrast} aria-describedby="a11y-contrast-hint"
            onChange={(e) => setPrefs({ contrast: e.target.value as ContrastPreference })}>
            <option value="system">{t('settings.contrastSystem')}</option>
            <option value="more">{t('settings.contrastMore')}</option>
            <option value="standard">{t('settings.contrastStandard')}</option>
          </Select>
          <div className="settings-hint" id="a11y-contrast-hint">{t('settings.contrastHint')}</div>
        </div>
        <div className="settings-row">
          <label htmlFor="a11y-reading-font">{t('settings.readingFont')}</label>
          <Select id="a11y-reading-font" value={readingFont} aria-describedby="a11y-reading-font-hint"
            onChange={(e) => setPrefs({ readingFont: e.target.value as ReadingFont })}>
            <option value="script">{t('settings.readingFontScript')}</option>
            <option value="atkinson">Atkinson Hyperlegible Mono{/* i18n-ignore: font name */}</option>
            <option value="opendyslexic">OpenDyslexic Mono{/* i18n-ignore: font name */}</option>
          </Select>
          <div className="settings-hint" id="a11y-reading-font-hint">{t('settings.readingFontHint')}</div>
        </div>
        {check('a11y-large-icons', largeToolbarIcons, t('settings.largeToolbarIcons'), t('settings.largeToolbarIconsHint'),
          (v) => setPrefs({ largeToolbarIcons: v }))}
        {check('a11y-text-spacing', textSpacing, t('menu.textSpacing'), t('settings.textSpacingHint'),
          (v) => setPrefs({ textSpacing: v }))}
        <div className="settings-row">
          <label htmlFor="a11y-caret-color">{t('settings.caretColor')}</label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input id="a11y-caret-color" type="color" value={caretColor || '#000000'} aria-describedby="a11y-caret-color-hint"
              onChange={(e) => setPrefs({ caretColor: e.target.value })} />
            <button type="button" className="dialog-btn" disabled={!caretColor} onClick={() => setPrefs({ caretColor: '' })}>
              {t('settings.caretColorAuto')}
            </button>
          </div>
          <div className="settings-hint" id="a11y-caret-color-hint">{t('settings.caretColorHint')}</div>
        </div>
      </section>

      <section className="settings-section">
        <h3 className="settings-section-title">{t('settings.screenReaders')}</h3>
        {check('a11y-announce', announceNavigation, t('menu.announceNavigation'),
          t('settings.announceHint', { shortcut: formatShortcut(WHERE_AM_I_SHORTCUT) }),
          (v) => setPrefs({ announceNavigation: v }))}
        {check('a11y-tag-pdfs', tagPdfs, t('settings.tagPdfs'), t('settings.tagPdfsHint'),
          (v) => setPrefs({ tagPdfs: v }))}
      </section>

      <section className="settings-section">
        <h3 className="settings-section-title">{t('settings.keyboard')}</h3>
        {check('a11y-single-keys', singleKeyShortcuts, t('menu.singleKeyShortcuts'), t('settings.singleKeysHint'),
          (v) => setPrefs({ singleKeyShortcuts: v }))}
        <p className="settings-section-desc">{t('settings.moveHint')}</p>
      </section>

      {onOpenManual && (
        <section className="settings-section">
          <h3 className="settings-section-title">{t('settings.more')}</h3>
          <p className="settings-section-desc">{t('settings.moreDesc')}</p>
          <button type="button" className="dialog-btn" onClick={onOpenManual}>{t('menu.accessibilityHelp')}</button>
        </section>
      )}
    </>
  );
};

export default AccessibilitySettingsSection;
