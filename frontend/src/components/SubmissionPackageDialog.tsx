/**
 * File → Export → Submission Package…
 *
 * The details a query is built from (filled in from the project and the title
 * page, and kept on the project when the writer asks), what to include, who it
 * is for, and the query letter to edit before saving. Everything chosen is
 * saved as one ZIP; see utils/submissionPackage.
 */
import React, { useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import SubmissionDetailField from './SubmissionDetailField';
import { useSubmissionDetails } from '../hooks/useSubmissionDetails';
import { showToast } from './Toast';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { projectApi } from '../services/projectApi';
import type { FontProgress } from '../utils/pdfUnicodeFont';
import { uuid } from '../utils/uuid';
import {
  anonymousLayout, layoutHasOwnText, onePagerDocument, summaryLayout, titlePageOwnLines, writerNames, packageFileNames, packageProjectProperties, packageZip, queryLetter, readingCopyOptions,
  submissionLogEntry, submissionScript, wordCount,
  type SubmissionChoices, type SubmissionDetails,
} from '../utils/submissionPackage';

interface Props {
  /** The script as it exports, suggestions left out. */
  doc: JSONContent;
  /** The reading copy's length: the script's pages without endnotes, which it leaves out. */
  pages: number;
  onClose: () => void;
}

const LONG_LETTER = 250;


const SubmissionPackageDialog: React.FC<Props> = ({ doc, pages, onClose }) => {
  const { t } = useTranslation(['dialogs', 'common']);
  const { project, setProject, details, setDetail } = useSubmissionDetails(doc);

  const [choices, setChoices] = useState<SubmissionChoices>({
    script: true, onePager: true, letter: true, anonymous: false, repContact: false, watermark: false, recipient: '',
  });
  const [saveToProject, setSaveToProject] = useState(true);
  const [logIt, setLogIt] = useState(true);
  const [letterEdited, setLetterEdited] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fontProgress, setFontProgress] = useState<FontProgress | null>(null);

  const generated = useMemo(
    () => (details ? queryLetter(details, choices.recipient, pages) : ''),
    [details, choices.recipient, pages],
  );
  const letter = letterEdited ?? generated;
  const words = wordCount(letter);

  const choose = <K extends keyof SubmissionChoices>(key: K, value: SubmissionChoices[K]) =>
    setChoices((prev) => ({ ...prev, [key]: value }));

  const hasRep = !!details?.representation.trim();
  const hasRecipient = !!choices.recipient.trim();
  // Anonymous applies to the script and the summary; with neither, nothing is.
  const anonymous = choices.anonymous && (choices.script || choices.onePager);
  const letterOn = choices.letter && !anonymous;
  const pageLayout = useEditorStore((s) => s.pageLayout);
  const layout = useMemo(
    () => (details && anonymous ? anonymousLayout(pageLayout, details) : pageLayout),
    [details, anonymous, pageLayout],
  );
  const nothing = !choices.script && !choices.onePager && !letterOn;
  // What is left on a blind read's title page that may still name the writer some other way.
  const anonymousOwnLines = useMemo(
    () => (details && anonymous && choices.script
      ? titlePageOwnLines(submissionScript(doc, { anonymous: true, contact: null, writerNames: writerNames(details) }, pageLayout))
      : 0),
    [details, anonymous, choices.script, doc, pageLayout],
  );

  const save = async () => {
    if (!details || nothing) return;
    setBusy(true);
    try {
      const store = useEditorStore.getState();
      const names = packageFileNames(details, { anonymous, recipient: choices.recipient });
      const { renderPDF } = await import('../utils/pdfExporter');
      const files: { name: string; data: Uint8Array | string }[] = [];
      const warnings: string[] = [];
      if (choices.script) {
        const script = submissionScript(
          doc,
          { anonymous, contact: !anonymous && choices.repContact && hasRep ? details.representation : null, writerNames: writerNames(details) },
          layout,
        );
        const options = readingCopyOptions(
          { documentFont: store.fontFamily, documentTitle: details.title, onFontProgress: setFontProgress },
          choices.watermark && hasRecipient ? choices.recipient.trim() : null,
        );
        const { bytes, warning } = await renderPDF(script, details.title, layout, options);
        files.push({ name: names.script, data: bytes });
        if (warning) warnings.push(warning);
      }
      if (choices.onePager) {
        const { bytes, warning } = await renderPDF(onePagerDocument(details, anonymous, pages), details.title, summaryLayout(store.pageLayout), {
          documentFont: store.fontFamily, documentTitle: details.title, includeTitlePage: false, showRevisionMarks: false, textColors: false,
          onFontProgress: setFontProgress,
        });
        files.push({ name: names.onePager, data: bytes });
        if (warning) warnings.push(warning);
      }
      if (letterOn) files.push({ name: names.letter, data: letter });

      const { saveFile } = await import('../utils/fileOps');
      const saved = await saveFile(await packageZip(files), names.zip, [{ name: 'ZIP', extensions: ['zip'] }]);
      if (!saved) return;
      showToast(t('submission.saved', { name: names.zip }), 'success');
      for (const warning of warnings) showToast(warning, 'error');

      if (project && (saveToProject || logIt)) {
        try {
          const properties = packageProjectProperties(
            project.properties,
            details,
            saveToProject,
            logIt ? submissionLogEntry(choices.recipient, files.map((f) => f.name), new Date(), uuid()) : null,
          );
          const updated = await projectApi.updateProject(project.id, { properties });
          setProject(updated);
          if (useProjectStore.getState().currentProject?.id === updated.id) useProjectStore.getState().setCurrentProject(updated);
        } catch (err) {
          console.error('[submission] could not update the project', err);
          showToast(t('submission.logFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
        }
      }
    } catch (err) {
      console.error('[submission] could not make the package', err);
      showToast(t('submission.failed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
      setFontProgress(null);
    }
  };

  const field = (key: keyof SubmissionDetails, hint?: string) =>
    details && <SubmissionDetailField key={key} name={key} details={details} onChange={setDetail} hint={hint} idPrefix="submission" />;

  const check = (checked: boolean, onChange: (value: boolean) => void, label: string, disabled = false, title?: string) => (
    <label className={`submission-check${disabled ? ' disabled' : ''}`} title={title}>
      <input type="checkbox" checked={checked && !disabled} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog-box submission-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="submission-title"
      >
        <div className="dialog-header" id="submission-title">{t('submission.title')}</div>
        <div className="dialog-body submission-body">
          <p className="submission-intro">{t('submission.intro')}</p>
          {details && (
            <div className="submission-columns">
              <section className="submission-details" aria-labelledby="submission-about">
                <h3 id="submission-about">{t('submission.about')}</h3>
                <div className="props-grid">
                  {field('title')}
                  {field('author')}
                  {field('genre')}
                  {field('logline')}
                  {field('comparables', t('submission.field.comparablesHint'))}
                  {field('synopsis')}
                  {field('bio')}
                  {field('contact')}
                  {field('representation', t('submission.field.representationHint'))}
                </div>
                {!details.logline.trim() && <p className="submission-note">{t('submission.needsLogline')}</p>}
                {project && check(saveToProject, setSaveToProject, t('submission.saveToProject'))}
              </section>
              <section className="submission-package" aria-labelledby="submission-include">
                <h3 id="submission-include">{t('submission.include')}</h3>
                {check(choices.script, (v) => choose('script', v), t('submission.script'))}
                <div className="submission-sub">
                  {check(choices.anonymous, (v) => choose('anonymous', v), t('submission.anonymous'), !choices.script && !choices.onePager, t('submission.anonymousTip'))}
                  {check(choices.repContact, (v) => choose('repContact', v), t('submission.repContact'), !choices.script || anonymous || !hasRep)}
                  {check(choices.watermark, (v) => choose('watermark', v), t('submission.watermark'), !choices.script || !hasRecipient)}
                </div>
                {check(choices.onePager, (v) => choose('onePager', v), t('submission.onePager'))}
                {check(choices.letter, (v) => choose('letter', v), t('submission.query'), anonymous)}
                <div className="props-field">
                  <label className="props-label" htmlFor="submission-recipient">{t('submission.recipient')}</label>
                  <input id="submission-recipient" className="props-input" value={choices.recipient}
                    placeholder={t('submission.recipientHint')} onChange={(e) => choose('recipient', e.target.value)} />
                </div>
                {project && check(logIt, setLogIt, t('submission.logSubmission'))}
                {letterOn && (
                  <div className="props-field submission-letter">
                    <label className="props-label" htmlFor="submission-letter">{t('submission.letter')}</label>
                    <textarea id="submission-letter" className="props-textarea" rows={12} value={letter}
                      onChange={(e) => setLetterEdited(e.target.value)} />
                    <div className="submission-letter-foot">
                      <span className={words > LONG_LETTER ? 'submission-note' : ''}>
                        {t('submission.letterWords', { count: words })}
                        {words > LONG_LETTER ? ` · ${t('submission.letterLong')}` : ''}
                      </span>
                      {letterEdited !== null && (
                        <button type="button" onClick={() => setLetterEdited(null)}>{t('submission.rewrite')}</button>
                      )}
                    </div>
                  </div>
                )}
                {anonymous && choices.script && layoutHasOwnText(layout) && (
                  <p className="submission-note">{t('submission.headerNote')}</p>
                )}
                {anonymousOwnLines > 0 && <p className="submission-note">{t('submission.titlePageNote')}</p>}
                {nothing && <p className="submission-note">{t('submission.nothingChosen')}</p>}
              </section>
            </div>
          )}
        </div>
        <div className="dialog-actions">
          {fontProgress && (
            <span className="submission-progress" role="status">
              {fontProgress.total
                ? t('submission.fontProgress', { label: fontProgress.label, percent: Math.round((fontProgress.loaded / fontProgress.total) * 100) })
                : t('submission.fontProgressUnknown', { label: fontProgress.label })}
            </span>
          )}
          <button onClick={onClose}>{t('common:close')}</button>
          <button className="dialog-primary" onClick={() => { void save(); }} disabled={!details || nothing || busy}>
            {t('submission.save')}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default SubmissionPackageDialog;
