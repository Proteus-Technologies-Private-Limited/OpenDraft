/**
 * KDP AI Questions (File → Export → Book): the answers Amazon KDP wants about
 * AI at every upload, worked out beside what this device logged for the script
 * and kept in it (utils/kdpAiUse). Like Book Details, it keeps what was chosen
 * however it is closed.
 */
import React, { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { showToast } from './Toast';
import { formatNumber } from '../i18n/format';
import { openExternal } from '../services/platform';
import { pluginRegistry } from '../plugins/registry';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { useProjectStore } from '../stores/projectStore';
import { useWritingGoalsStore } from '../stores/writingGoalsStore';
import { copyText } from '../utils/copyText';
import {
  KDP_AI_AMOUNTS, KDP_AI_KEY, KDP_AI_KINDS, KDP_AI_RULES_URL, MAX_TOOLS_LENGTH, aiWordsIn, kdpAiText, kdpAiUsed,
  normalizeKdpAiUse, type KdpAiAmount, type KdpAiUse,
} from '../utils/kdpAiUse';

const KdpAiDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const id = useId();
  // Only what was changed here is written, over whatever the script holds by
  // then: a collaborator may have answered while this was open.
  const saved = usePluginDataStore((s) => s.data[KDP_AI_KEY]);
  const [changes, setChanges] = useState<Partial<KdpAiUse>>({});
  const use: KdpAiUse = { ...normalizeKdpAiUse(saved), ...changes };
  const scriptId = useProjectStore((s) => s.currentScriptId);
  const sessions = useWritingGoalsStore((s) => s.sessions).filter((s) => s.script === scriptId);
  const aiWords = scriptId ? aiWordsIn(scriptId) : 0;
  const used = kdpAiUsed(use);

  const close = () => {
    if (JSON.stringify(use) !== JSON.stringify(normalizeKdpAiUse(saved))) pluginRegistry.setDocumentData(KDP_AI_KEY, use);
    onClose();
  };
  const copy = async () => {
    try {
      await copyText(kdpAiText(use));
      showToast(t('kdpAi.copied'), 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={close}>
      <div
        className="dialog-box pdf-export-dialog book-details-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
      >
        <div className="dialog-header" id={`${id}-title`}>{t('kdpAi.title')}</div>
        <div className="dialog-body pdf-export-body">
          <p className="pdf-export-hint">{t('kdpAi.intro')}</p>
          <p className="pdf-export-hint">{t('kdpAi.rule')}</p>
          <div className="book-details-links">
            <a
              href={KDP_AI_RULES_URL}
              onClick={(e) => {
                e.preventDefault();
                openExternal(KDP_AI_RULES_URL).catch((err) => console.error('[kdp ai] link failed:', err));
              }}
            >{t('kdpAi.rulesLink')}</a>
          </div>

          <div className="book-details-group" role="group" aria-labelledby={`${id}-log`}>
            <span className="book-details-label" id={`${id}-log`}>{t('kdpAi.logTitle')}</span>
            {scriptId ? (
              <dl className="kdp-ai-log">
                <dt>{t('authorship.row.sessions')}</dt>
                <dd>{formatNumber(sessions.length)}</dd>
                <dt>{t('authorship.row.wordsWritten')}</dt>
                <dd>{formatNumber(sessions.reduce((n, s) => n + s.words, 0))}</dd>
                <dt>{t('kdpAi.inserted')}</dt>
                <dd>{aiWords ? formatNumber(aiWords) : t('kdpAi.noneLogged')}</dd>
              </dl>
            ) : <p className="pdf-export-hint">{t('kdpAi.unsaved')}</p>}
            <p className="pdf-export-hint">{t('kdpAi.earlier')}</p>
            <p className="pdf-export-hint">{t('kdpAi.limits')}</p>
          </div>

          <div className="book-details-group" role="group" aria-labelledby={`${id}-question`}>
            <span className="book-details-label" id={`${id}-question`}>{t('kdpAi.question')}</span>
            {KDP_AI_KINDS.map((kind) => (
              <label className="pdf-export-field" key={kind}>
                <span>{t(`kdpAi.${kind}`)}</span>
                <Select
                  aria-label={t(`kdpAi.${kind}`)}
                  value={use[kind]}
                  onChange={(e) => setChanges((c) => ({ ...c, [kind]: e.target.value as KdpAiAmount | '' }))}
                >
                  <option value="">{t('kdpAi.options.unanswered')}</option>
                  {KDP_AI_AMOUNTS[kind].map((amount) => <option key={amount} value={amount}>{t(`kdpAi.options.${amount}`)}</option>)}
                </Select>
              </label>
            ))}
            {aiWords > 0 && use.texts === 'none' && <p className="dialog-error" role="status">{t('kdpAi.check')}</p>}
            <label className="pdf-export-field">
              <span>{t('kdpAi.tools')}</span>
              <input
                type="text" autoComplete="off" maxLength={MAX_TOOLS_LENGTH} placeholder={t('kdpAi.toolsPlaceholder')}
                value={use.tools} onChange={(e) => setChanges((c) => ({ ...c, tools: e.target.value }))}
              />
            </label>
          </div>
          <p className="kdp-ai-answer" role="status">
            {used === null ? t('kdpAi.incomplete') : t('kdpAi.answer', { answer: used ? t('common:yes') : t('common:no') })}
          </p>
        </div>
        <div className="dialog-actions book-details-actions">
          <button onClick={() => { void copy(); }} disabled={used === null}>{t('kdpAi.copy')}</button>
          <button className="dialog-primary" onClick={close}>{t('common:done')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default KdpAiDialog;
