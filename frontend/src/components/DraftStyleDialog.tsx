/**
 * Format › Draft Style — switches a screenplay between a spec draft and a
 * production draft in one step (utils/draftStyle). Bold headings are part of
 * the script's format, so a built-in format becomes this document's own copy,
 * exactly as Line Spacing does; the writer's template library is never touched.
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { useEditorStore, resolveMoresContds } from '../stores/editorStore';
import { useFormattingTemplateStore, applyDocumentTemplate } from '../stores/formattingTemplateStore';
import {
  DRAFT_STYLES, currentDraftSettings, matchDraftStyle, withSceneHeadingBold, type DraftStyle,
} from '../utils/draftStyle';

interface Props {
  onClose: () => void;
}

const STYLES = Object.keys(DRAFT_STYLES) as DraftStyle[];

const DraftStyleDialog: React.FC<Props> = ({ onClose }) => {
  const { t } = useTranslation(['format', 'common']);
  const template = useFormattingTemplateStore((s) => s.getActiveTemplate());
  const pageLayout = useEditorStore((s) => s.pageLayout);
  const sceneNumbersVisible = useEditorStore((s) => s.sceneNumbersVisible);
  const mores = resolveMoresContds(pageLayout);
  const current = matchDraftStyle(currentDraftSettings(template, mores, sceneNumbersVisible));
  const [style, setStyle] = useState<DraftStyle>(current ?? 'spec');

  const handleApply = () => {
    const target = DRAFT_STYLES[style];
    const formatted = withSceneHeadingBold(template, target.boldSceneHeadings);
    try {
      if (formatted !== template && !applyDocumentTemplate(formatted)) {
        showToast(t('draftStyle.failed'), 'error');
        return;
      }
    } catch (err) {
      console.error('[DraftStyle] could not apply the draft style', err);
      showToast(t('draftStyle.failed'), 'error');
      return;
    }
    const store = useEditorStore.getState();
    store.setPageLayout({
      ...store.pageLayout,
      moresContds: { ...mores, characterContd: target.characterContd, dialogueBreakContd: target.dialogueBreakContd },
    });
    store.setSceneNumbersVisible(target.sceneNumbers);
    onClose();
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="tp-editor-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="draft-style-title"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 520, width: '100%' }}
      >
        <div className="dialog-header" id="draft-style-title">{t('draftStyle.title')}</div>
        <div className="tp-editor-body" style={{ display: 'block', padding: 20 }}>
          <p style={{ marginTop: 0, marginBottom: 14 }}>{t('draftStyle.help')}</p>
          {STYLES.map((id) => (
            <label key={id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', marginBottom: 12 }}>
              <input type="radio" name="draft-style" checked={style === id} onChange={() => setStyle(id)} />
              <span>
                <strong>{t(`draftStyle.${id}.label`)}</strong>
                <span style={{ display: 'block', fontSize: 12, opacity: 0.75 }}>{t(`draftStyle.${id}.sets`)}</span>
              </span>
            </label>
          ))}
          {current === null && <p style={{ fontSize: 12, opacity: 0.75 }}>{t('draftStyle.mixed')}</p>}
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:cancel')}</button>
          <button className="dialog-primary" onClick={handleApply} disabled={style === current}>{t('common:apply')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default DraftStyleDialog;
