/**
 * Shown once to somebody who used OpenDraft before 3.0: where things went, and
 * the way back to the bars and panels they had. Not a dialog: the script can
 * be written with it open.
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePhoneBars } from '../hooks/usePhoneBars';
import { useEditorFields } from '../stores/editorStore';

const SHOWN_KEY = 'opendraft:whatMoved3Shown';

/** Read before anything else is saved, so a first run is not taken for an old one. */
const usedBefore = (() => {
  try {
    if (localStorage.getItem(SHOWN_KEY) !== null) return false;
    if (localStorage.getItem('opendraft:viewState') !== null || localStorage.getItem('opendraft:welcomed') !== null) return true;
    localStorage.setItem(SHOWN_KEY, '1'); // new here: nothing has moved
  } catch (err) { console.warn('[what moved] could not read whether the card was shown', err); }
  return false;
})();

const WhatMovedCard: React.FC = () => {
  const { t } = useTranslation(['menu', 'toolbar']);
  const phone = usePhoneBars();
  const [open, setOpen] = useState(usedBefore);
  const { applyToolbarPreset, applyWorkspacePreset, toolbarPreset } = useEditorFields('applyToolbarPreset', 'applyWorkspacePreset', 'toolbarPreset');
  const done = () => {
    setOpen(false);
    try { localStorage.setItem(SHOWN_KEY, '1'); } catch (err) { console.warn('[what moved] could not remember the card was read', err); }
  };
  if (!open) return null;
  return (
    <section className="what-moved" aria-label={t('whatMoved.title')}>
      <strong>{t('whatMoved.title')}</strong>
      <p>{t('whatMoved.menus', { story: t('story.story'), production: t('tools.production') })}</p>
      <p>{phone ? t('whatMoved.phone') : t('whatMoved.bars', { command: t('help.commandPalette').replace(/(…|\.\.\.)$/, '') })}</p>
      <div className="what-moved-actions">
        {toolbarPreset === 'default' && (
          <button type="button" className="dialog-btn" onClick={() => { applyToolbarPreset('classic'); applyWorkspacePreset('classic'); done(); }}>{t('whatMoved.classic')}</button>
        )}
        <button type="button" className="dialog-btn dialog-btn-primary" onClick={done}>{t('hiddenModeIntro.gotIt')}</button>
      </div>
    </section>
  );
};

export default WhatMovedCard;
