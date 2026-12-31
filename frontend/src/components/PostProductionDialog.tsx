/**
 * File → Export → Post-Production Script…
 *
 * Which programme it is, and what is known of the finished cut's times; see
 * utils/postProductionScript for the document. Whatever was typed is kept in
 * the script however the dialog is closed.
 */
import React, { useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { pluginRegistry } from '../plugins/registry';
import { useEditorStore } from '../stores/editorStore';
import { documentLanguage } from '../utils/documentLanguage';
import {
  DEFAULT_START, POST_SCRIPT_FIELDS, POST_SCRIPT_KEY, formatClock, postProductionEvents, postProductionOutline, postProductionTiming,
  readPostScriptSettings, savePostProductionScript, savedPostScript, type PostScriptField,
} from '../utils/postProductionScript';
import type { PodcastSettings, TimeProblem } from '../utils/podcastExport';
import { activeTimingOptions } from '../utils/scriptTiming';

interface Props {
  /** The script as it exports, suggestions left out. */
  doc: JSONContent;
  onClose: () => void;
}

const PostProductionDialog: React.FC<Props> = ({ doc, onClose }) => {
  const { t, i18n } = useTranslation(['dialogs', 'common', 'projects', 'toolbar']);
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const pageLayout = useEditorStore((s) => s.pageLayout);
  const timing = useMemo(() => activeTimingOptions(pageLayout), [pageLayout]);
  const outline = useMemo(() => postProductionOutline(doc, timing), [doc, timing]);
  const events = useMemo(() => postProductionEvents(doc, timing, false), [doc, timing]);
  const [opened] = useState(() => readPostScriptSettings(pluginRegistry.getDocumentData(POST_SCRIPT_KEY), outline, documentTitle));
  const [settings, setSettings] = useState(opened);
  const [headings, setHeadings] = useState(true);
  const [busy, setBusy] = useState(false);

  const { fields, clock } = settings;
  const fitted = useMemo(() => postProductionTiming(outline, clock), [outline, clock]);
  const untimed = events.filter((e) => e.start === null).length;
  const hasHeadings = (doc.content ?? []).some((n) => ['sceneHeading', 'newAct', 'endOfAct'].includes(n.type ?? ''));
  const labels: Record<PostScriptField, string> = {
    programme: t('postScript.programme'), episode: t('postScript.episode'),
    productionId: t('postScript.productionId'), company: t('projects:properties.field.productionCompany'),
  };

  const setClock = (change: Partial<PodcastSettings>) => setSettings((prev) => ({ ...prev, clock: { ...prev.clock, ...change } }));
  /** A scene's typed start; undefined follows the estimate again. */
  const setScene = (at: number, time?: string) => setSettings((prev) => ({
    ...prev, clock: { ...prev.clock, edits: prev.clock.edits.map((e, i) => (i === at ? (time === undefined ? {} : { time }) : e)) },
  }));

  const failed = (err: unknown) => {
    console.error('[postScript] could not save the post-production script', err);
    showToast(t('postScript.failed', { message: err instanceof Error ? err.message : String(err) }), 'error');
  };
  /** Keep what was typed in the script, which is only touched when it changed here. */
  const keep = () => {
    if (settings !== opened) pluginRegistry.setDocumentData(POST_SCRIPT_KEY, savedPostScript(settings, outline, documentTitle));
  };
  const close = () => {
    if (busy) return;
    try { keep(); } catch (err) { failed(err); return; }
    onClose();
  };
  const save = async () => {
    setBusy(true);
    try {
      keep();
      const name = await savePostProductionScript(doc, timing, {
        title: fields.programme.trim() || documentTitle || 'Untitled',
        episode: fields.episode.trim(), productionId: fields.productionId.trim(), company: fields.company.trim(),
        language: documentLanguage(doc), at: fitted.at, total: outline.total, headings,
      }, { width: pageLayout.pageWidth, height: pageLayout.pageHeight, rtl: i18n.dir() === 'rtl' });
      if (name) showToast(t('pitch.saved', { name }), 'success');
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  };

  const problemText = (problem: TimeProblem) => t(problem === 'format' ? 'postScript.timeInvalid' : 'podcast.badOrder');
  const clockField = (key: 'start' | 'length', label: string, hint: string, placeholder: string) => {
    const problem = fitted.problems[key];
    return (
      <div className="props-field">
        <label className="props-label" htmlFor={`post-script-${key}`}>{label}</label>
        <input id={`post-script-${key}`} className="props-input" dir="ltr" value={clock[key]} placeholder={placeholder}
          onChange={(e) => setClock({ [key]: e.target.value })} aria-invalid={!!problem} aria-describedby={`post-script-${key}-hint`} />
        <span className={problem ? 'dialog-error' : 'dubbing-hint'} id={`post-script-${key}-hint`}>{problem ? problemText(problem) : hint}</span>
      </div>
    );
  };

  // The first scene starts with the programme, so it has no time to type.
  const scenes = outline.chapters.map((scene, i) => ({ scene, i })).slice(1);
  return (
    <ModalOverlay className="dialog-overlay" onClick={close}>
      <div className="dialog-box submission-dialog dubbing-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="post-script-title">
        <div className="dialog-header" id="post-script-title">{t('postScript.title')}</div>
        <div className="dialog-body submission-body">
          <p className="submission-intro">{t('postScript.intro')}</p>
          <div className="props-grid">
            {POST_SCRIPT_FIELDS.map((field) => (
              <div className="props-field" key={field}>
                <label className="props-label" htmlFor={`post-script-${field}`}>{labels[field]}</label>
                <input id={`post-script-${field}`} className="props-input" dir="auto" value={fields[field]}
                  placeholder={field === 'episode' ? t('postScript.episodeExample') : undefined}
                  onChange={(e) => { const { value } = e.target; setSettings((prev) => ({ ...prev, fields: { ...prev.fields, [field]: value } })); }} />
              </div>
            ))}
            {clockField('start', t('dubbing.start'), t('postScript.startHint'), DEFAULT_START)}
            {clockField('length', t('toolbar:layout.items.statusRuntime.label'), t('postScript.runningTimeHint'), formatClock(outline.total))}
          </div>
          {scenes.length > 0 && (
            <>
              <h3 className="podcast-heading" id="post-script-scenes">{t('postScript.sceneTimes')}</h3>
              <p className="dubbing-hint">{t('postScript.sceneTimesHint')}</p>
              <ol className="podcast-chapters post-script-scenes" aria-labelledby="post-script-scenes">
                {scenes.map(({ scene, i }) => {
                  const typed = clock.edits[i]?.time;
                  const problem = fitted.problems.chapters[i];
                  return (
                    <li key={i} className="podcast-chapter">
                      <input className="podcast-chapter-time" dir="ltr" aria-label={t('podcast.timeOf', { title: scene.heading })}
                        value={typed ?? formatClock(fitted.at(scene.estimate))} onChange={(e) => setScene(i, e.target.value)}
                        onBlur={() => { if (typed !== undefined && !typed.trim()) setScene(i); }}
                        aria-invalid={!!problem} aria-describedby={problem ? `post-script-scene-${i}` : undefined} />
                      <span dir="auto">{scene.heading}</span>
                      {problem && <p className="dialog-error" id={`post-script-scene-${i}`}>{problemText(problem)}</p>}
                    </li>
                  );
                })}
              </ol>
            </>
          )}
          {hasHeadings && (
            <label className="submission-check">
              <input type="checkbox" checked={headings} onChange={(e) => setHeadings(e.target.checked)} />
              <span>{t('postScript.headings')}</span>
            </label>
          )}
          {events.length === 0 && <p className="submission-note">{t('dubbing.empty')}</p>}
          {untimed > 0 && <p className="submission-note">{t('dubbing.untimed', { number: untimed })}</p>}
        </div>
        <div className="dialog-actions">
          <button onClick={close} disabled={busy}>{t('common:close')}</button>
          <button className="dialog-primary" onClick={() => { void save(); }} disabled={busy || events.length === 0 || !fitted.ok}>{t('postScript.save')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default PostProductionDialog;
