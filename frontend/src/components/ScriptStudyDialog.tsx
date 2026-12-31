/**
 * Tools → Study & Practice → Script Study…
 *
 * A script taken apart scene by scene, its words on one side and what a reader
 * works out about them on the other, then the script as a whole. The study is
 * kept in the script (utils/scriptStudy) and can be saved as a PDF or a Word
 * document. The script's words can be locked while it is studied.
 */
import React, { useId, useMemo, useState } from 'react';
import type { Editor, JSONContent } from '@tiptap/react';
import type { Transaction } from '@tiptap/pm/state';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { DraftText, StoryPanelTabs } from './StoryPanelParts';
import { showToast } from './Toast';
import { currentNoteAuthor, useEditorStore } from '../stores/editorStore';
import { tagPdfsOn } from '../stores/accessibilityStore';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { useSuggestModeStore } from '../stores/suggestModeStore';
import { pluginRegistry } from '../plugins/registry';
import { activeTemplateHints, computeBreaks } from '../editor/pagination';
import { docJSON, useEditorDoc, useEditorSelector } from '../hooks/useEditorTransactions';
import { findSceneByUid, linkableScenes } from '../utils/beatScenes';
import { singleLine, topLevelPos } from '../utils/nodeText';
import { scriptLanguage } from '../utils/pdfDocumentInfo';
import { printedPages } from '../utils/printedPages';
import { setWordsLocked, useWordsLocked, useWordsLockStore } from '../utils/wordsLock';
import { withArc, withStudyNote, type SceneDetails } from '../utils/sceneDetails';
import { newSequence, sceneSequenceTransaction, type SequenceInfo } from '../utils/sceneSequences';
import { formatEighths } from '../utils/scriptReports';
import { activeTimingOptions, computeSceneTiming, formatRuntime } from '../utils/scriptTiming';
import { canEditScript } from '../utils/storyboardUpload';
import { holdScene, writeSceneDetails } from '../utils/storyPanels';
import { toggleScenePlotlineTransaction } from '../utils/storyTimeline';
import {
  readStudy, STUDY_KEY, STUDY_TEXTS, studyLines, studyReport, studyScenes, studySequences, studyToKeep,
  type ScriptStudy, type StudyLabels, type StudyScene,
} from '../utils/scriptStudy';
import '../styles/scriptStudy.css';

interface Props {
  editor: Editor;
  /** The script as it exports, suggestions left out. */
  exportDoc: () => JSONContent;
  onClose: () => void;
}

const TURNS = ['opening', 'start', 'commit', 'middle', 'lowest', 'showdown', 'ending'] as const;

const clean = (name: string) => singleLine(name).replace(/\s+/g, ' ').trim();

const ScriptStudyDialog: React.FC<Props> = ({ editor, exportDoc, onClose }) => {
  const { t, i18n } = useTranslation(['story', 'common', 'dialogs', 'editor']);
  const id = useId();
  const pageLayout = useEditorStore((s) => s.pageLayout);
  const plotlines = useEditorStore((s) => s.plotlines);
  const addPlotline = useEditorStore((s) => s.addPlotline);
  const suggesting = useSuggestModeStore((s) => s.suggesting);
  const editable = useEditorSelector(editor, (ed) => ed.isEditable, false, 'editability', Object.is);
  const canEdit = editable && !suggesting;
  const locked = useWordsLocked();
  const guest = useWordsLockStore((s) => s.guest);
  const saved = usePluginDataStore((s) => s.data[STUDY_KEY]);
  const study = useMemo(() => readStudy(saved), [saved]);

  const pmDoc = useEditorDoc(editor);
  const doc = useMemo<JSONContent>(() => (pmDoc ? docJSON(pmDoc) : { type: 'doc', content: [] }), [pmDoc]);
  const scenes = useMemo(() => studyScenes(doc, activeTimingOptions(pageLayout)), [doc, pageLayout]);
  const sequences = useMemo(() => studySequences(scenes), [scenes]);

  const [tab, setTab] = useState<'scenes' | 'whole'>('scenes');
  const [busy, setBusy] = useState(false);
  // `uid` once something is being written about the scene, so it stays the
  // chosen one when a collaborator moves scenes; its place until then.
  const [chosen, setChosen] = useState<{ index: number; uid: string | null; times: number }>(() => {
    const at = editor.state.selection.from;
    const heading = linkableScenes(editor.state.doc).filter((s) => s.pos <= at).at(-1);
    return { index: Math.max(0, scenes.findIndex((s) => s.scene.index === heading?.index)), uid: null, times: 0 };
  });
  const held = chosen.uid ? scenes.findIndex((s) => s.scene.uid === chosen.uid) : -1;
  const index = held >= 0 ? held : Math.min(chosen.index, scenes.length - 1);
  const current: StudyScene | undefined = scenes[index];
  const lines = useMemo(() => (current ? studyLines(doc, current.scene.nodeIndex) : []), [doc, current]);
  const before = index > 0 ? scenes[index - 1].sequence : null;

  const choose = (next: number) => setChosen((was) => ({ index: next, uid: null, times: was.times + 1 }));

  const failed = (err: unknown) => {
    console.error('[script study] could not save the note', err);
    showToast(t('characterArcs.saveFailed'), 'error');
    return false;
  };
  /** The chosen scene's id, giving it one the first time something is written about it. */
  const hold = (): string | null => {
    if (chosen.uid) return chosen.uid;
    if (!canEditScript(editor) || !current) return null;
    const pos = topLevelPos(editor.state.doc, current.scene.nodeIndex);
    const uid = pos === null ? null : holdScene(editor, pos);
    if (uid) setChosen((was) => ({ ...was, index, uid }));
    return uid;
  };
  const writeDetails = (change: (d: SceneDetails) => SceneDetails): boolean => {
    const uid = hold();
    const pos = uid ? findSceneByUid(editor.state.doc, uid)?.pos : undefined;
    try {
      if (pos === undefined || !canEditScript(editor)) throw new Error('The scene is no longer in the script.');
      writeSceneDetails(editor, pos, change);
      return true;
    } catch (err) {
      return failed(err);
    }
  };
  const writeHeading = (make: (pos: number) => Transaction | null): boolean => {
    const uid = hold();
    const pos = uid ? findSceneByUid(editor.state.doc, uid)?.pos : undefined;
    try {
      if (pos === undefined || !canEditScript(editor)) throw new Error('The scene is no longer in the script.');
      const tr = make(pos);
      if (tr) editor.view.dispatch(tr);
      return true;
    } catch (err) {
      return failed(err);
    }
  };
  const setSequence = (sequence: SequenceInfo | null) => writeHeading((pos) => sceneSequenceTransaction(editor.state, pos, sequence));
  const nameSequence = (value: string): boolean => {
    const name = clean(value);
    const known = sequences.find((s) => s.name.trim().toLowerCase() === name.toLowerCase());
    return setSequence(name ? known ?? newSequence(name) : null);
  };
  const keep = (patch: Partial<ScriptStudy>): boolean => {
    if (!canEditScript(editor)) return false;
    try {
      pluginRegistry.setDocumentData(STUDY_KEY, studyToKeep({ ...readStudy(pluginRegistry.getDocumentData(STUDY_KEY)), ...patch }));
      return true;
    } catch (err) {
      return failed(err);
    }
  };

  const labels: StudyLabels = {
    title: t('scriptStudy.title'),
    scriptTitle: t('dialogs:submission.field.title'),
    reader: t('dialogs:coverage.reader'),
    length: t('dialogs:pitch.length'),
    whole: t('scriptStudy.whole'),
    text: {
      firstRead: t('scriptStudy.firstRead'), change: t('scriptStudy.change'),
      themes: t('scriptStudy.themes'), style: t('scriptStudy.style'),
    },
    sequences: t('scriptStudy.sequences'),
    plotPoints: t('scriptStudy.plotPoints'),
    plotlines: t('scriptStudy.plotlines'),
    changes: t('scriptStudy.changes'),
    themeInScenes: t('scriptStudy.themeInScenes'),
    sceneByScene: t('scriptStudy.sceneByScene'),
    unnamed: t('sceneStatus.unnamed'),
    place: (scene, page) => (page ? t('scriptStudy.place', { scene, page }) : t('scriptStudy.placeNoPage', { scene })),
    span: (list, pages) => t('scriptStudy.span', { scenes: list, pages }),
  };
  const hints: typeof labels.text = {
    firstRead: t('scriptStudy.firstReadHint'), change: t('scriptStudy.changeHint'),
    themes: t('scriptStudy.themesHint'), style: t('scriptStudy.styleHint'),
  };

  const save = async (kind: 'pdf' | 'docx') => {
    setBusy(true);
    try {
      const printed = exportDoc();
      const { documentTitle, characterProfiles } = useEditorStore.getState();
      const read = studyScenes(printed, activeTimingOptions(pageLayout));
      const node = editor.schema.nodeFromJSON(printed);
      const pages = printedPages(node, pageLayout);
      const pageCount = computeBreaks(node, pageLayout, activeTemplateHints()).pageCount;
      const runtime = formatRuntime(computeSceneTiming(printed, activeTimingOptions(pageLayout)).totalSeconds);
      const report = studyReport({
        title: documentTitle, reader: currentNoteAuthor(), study, scenes: read, plotlines, profiles: characterProfiles, pages,
        length: t('dialogs:pitch.lengthValue', { pages: t('dialogs:submission.pages', { count: pageCount }), runtime }),
      }, labels);
      const written = [...STUDY_TEXTS.map((field) => study[field] ?? ''), ...read.map((s) => s.synopsis)].join('\n');
      const options = {
        page: { width: pageLayout.pageWidth, height: pageLayout.pageHeight },
        language: scriptLanguage(written) ?? i18n.language,
        rtl: i18n.dir() === 'rtl',
      };
      const [{ coveragePdf, coverageDocx }, { sanitizeExportFilename }, { saveFile }] = await Promise.all([
        import('../utils/scriptCoverageExport'), import('../utils/exportFilename'), import('../utils/fileOps'),
      ]);
      const data = kind === 'pdf'
        ? await coveragePdf(report, { ...options, tagged: tagPdfsOn(), pageLabel: (number, total) => t('dialogs:pitch.page', { number, total }) })
        : new Uint8Array(await (await coverageDocx(report, options)).arrayBuffer());
      const name = `${sanitizeExportFilename(documentTitle)} - ${labels.title}.${kind}`;
      // i18n-ignore: format / brand name
      const filter = kind === 'pdf' ? { name: 'PDF', extensions: ['pdf'] } : { name: 'Microsoft Word', extensions: ['docx'] };
      if (await saveFile(data, name, [filter])) showToast(t('dialogs:pitch.saved', { name }), 'success');
    } catch (err) {
      console.error('[script study] could not make the document', err);
      showToast(t('scriptStudy.failed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const sceneList = (
    <ol className="study-scenes">
      {scenes.map((s, i) => (
        <li key={s.scene.nodeIndex} className={s.sequence ? 'in-sequence' : undefined}>
          {s.sequence && s.sequence.id !== scenes[i - 1]?.sequence?.id && (
            <span className="study-sequence" dir="auto">{s.sequence.name.trim() || t('sceneStatus.unnamed')}</span>
          )}
          <button type="button" className={`study-scene${i === index ? ' active' : ''}`} aria-current={i === index ? 'true' : undefined}
            ref={i === index ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined} onClick={() => choose(i)}>
            <span className="study-scene-number">{s.scene.number}</span>
            <span className="study-scene-heading" title={s.scene.heading}>{s.scene.heading}</span>
            <span className="study-scene-dots" aria-hidden="true">
              {plotlines.filter((p) => s.plotlineIds.includes(p.id)).map((p) => <i key={p.id} style={{ background: p.color }} />)}
            </span>
            {s.plotPoint && <span className="study-scene-point" dir="auto">{s.plotPoint}</span>}
            {!s.synopsis && <span className="study-scene-todo" title={t('scriptStudy.notDescribed')} aria-label={t('scriptStudy.notDescribed')} role="img" />}
          </button>
        </li>
      ))}
    </ol>
  );

  const field = (name: string, label: string, control: React.ReactNode) => (
    <div className="sp-field">
      <label className="sp-label" htmlFor={`${id}-${name}`}>{label}</label>
      {control}
    </div>
  );

  const sceneFields = current && (
    <div className="study-fields" key={`${chosen.times}-${chosen.uid !== null && held < 0}`} onInput={() => { if (canEdit) hold(); }}>
      {field('happens', t('scriptStudy.happens'), (
        <DraftText id={`${id}-happens`} multiline rows={3} value={current.synopsis} disabled={!canEdit} placeholder={t('scriptStudy.happensHint')}
          onCommit={(v) => writeHeading((pos) => editor.state.tr.setNodeAttribute(pos, 'synopsis', v.trim()).setMeta('addToHistory', false))} />
      ))}
      {field('sequence', t('scriptStudy.sequence'), (
        <>
          <DraftText id={`${id}-sequence`} value={current.sequence?.name ?? ''} disabled={!canEdit} list={`${id}-sequences`}
            placeholder={t('scriptStudy.sequenceHint')} onCommit={nameSequence} />
          <datalist id={`${id}-sequences`}>{sequences.map((s) => <option key={s.id} value={s.name} />)}</datalist>
          {canEdit && before && !current.sequence && (
            <button type="button" className="sp-link study-same" onClick={() => setSequence(before)}>
              {t('scriptStudy.sameSequence', { name: before.name.trim() || t('sceneStatus.unnamed') })}
            </button>
          )}
        </>
      ))}
      {field('point', t('scriptStudy.plotPoint'), (
        <>
          <DraftText id={`${id}-point`} value={current.plotPoint} disabled={!canEdit} list={`${id}-turns`}
            placeholder={t('scriptStudy.plotPointHint')} onCommit={(v) => writeDetails((d) => withStudyNote(d, 'plotPoint', v))} />
          <datalist id={`${id}-turns`}>{TURNS.map((turn) => <option key={turn} value={t(`scriptStudy.turn.${turn}`)} />)}</datalist>
        </>
      ))}
      <fieldset className="study-group">
        <legend className="sp-label">{t('scriptStudy.plotlines')}</legend>
        {plotlines.map((p) => (
          <label key={p.id} className="study-check">
            <input type="checkbox" checked={current.plotlineIds.includes(p.id)} disabled={!canEdit}
              onChange={() => writeHeading((pos) => toggleScenePlotlineTransaction(editor.state, pos, p.id))} />
            <i style={{ background: p.color }} aria-hidden="true" />
            <span dir="auto">{p.name.trim() || t('sceneStatus.unnamed')}</span>
          </label>
        ))}
        {canEdit && <button type="button" className="sp-link" onClick={() => addPlotline()}>{t('timeline.addPlotline')}</button>}
      </fieldset>
      <fieldset className="study-group study-changes">
        <legend className="sp-label">{t('scriptStudy.changes')}</legend>
        {current.characters.length === 0 && <p className="sp-note">{t('scriptStudy.noCharacters')}</p>}
        {current.characters.map((name) => (
          <label key={name} className="study-change">
            <span dir="auto">{name}</span>
            <DraftText value={current.arcs[name] ?? ''} disabled={!canEdit} aria-label={t('characterArcs.cell', { character: name, scene: current.scene.number })}
              onCommit={(v) => writeDetails((d) => withArc(d, name, v.trim()))} />
          </label>
        ))}
      </fieldset>
      {field('theme', t('scriptStudy.theme'), (
        <DraftText id={`${id}-theme`} multiline rows={2} value={current.theme} disabled={!canEdit} placeholder={t('scriptStudy.themeHint')}
          onCommit={(v) => writeDetails((d) => withStudyNote(d, 'theme', v))} />
      ))}
    </div>
  );

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box study-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} onClick={(e) => e.stopPropagation()}>
        <div className="dialog-header" id={`${id}-title`}>{t('scriptStudy.title')}</div>
        <div className="dialog-body study-body">
          <p className="character-arcs-intro">{t('scriptStudy.intro')}</p>
          {!editable && <p className="story-tool-note">{t('storyTools.readOnly')}</p>}
          {editable && suggesting && <p className="story-tool-note">{t('storyTools.suggesting')}</p>}
          <label className="study-check">
            <input type="checkbox" checked={locked} disabled={!editable || guest} aria-describedby={`${id}-lock`}
              onChange={(e) => setWordsLocked(e.target.checked)} />
            <span>{t('scriptStudy.lock')}</span>
            <span className="study-lock-hint" id={`${id}-lock`}>{guest ? t('editor:wordsLock.hostOnly') : t('scriptStudy.lockHint')}</span>
          </label>
          <StoryPanelTabs value={tab} onChange={setTab} label={t('scriptStudy.title')}
            tabs={[{ id: 'scenes', label: t('scriptStudy.sceneByScene') }, { id: 'whole', label: t('scriptStudy.whole') }]} />
          {tab === 'whole' ? (
            <div className="study-whole">
              {STUDY_TEXTS.map((name) => (
                <React.Fragment key={name}>
                  {field(name, labels.text[name], (
                    <DraftText id={`${id}-${name}`} multiline rows={4} value={study[name] ?? ''} disabled={!canEdit} placeholder={hints[name]}
                      onCommit={(v) => keep({ [name]: v })} />
                  ))}
                </React.Fragment>
              ))}
            </div>
          ) : !current ? <p className="reports-empty">{t('characterArcs.noScenes')}</p> : (
            <div className="study-columns">
              <div className="study-side">
                <span className="study-progress" role="status">
                  {t('scriptStudy.progress', { done: scenes.filter((s) => s.synopsis).length, total: scenes.length })}
                </span>
                {sceneList}
              </div>
              <div className="study-page-side">
                <div className="study-nav">
                  <button type="button" className="sp-btn" disabled={index <= 0} onClick={() => choose(index - 1)}>{t('scriptStudy.previous')}</button>
                  <span>{labels.place(current.scene.number, undefined)} · {formatEighths(current.scene.eighths)}</span>
                  <button type="button" className="sp-btn" disabled={index >= scenes.length - 1} onClick={() => choose(index + 1)}>{t('scriptStudy.next')}</button>
                </div>
                <div className="study-text" key={chosen.times} tabIndex={0} role="region" aria-label={t('scriptStudy.sceneText')}>
                  {lines.map((line, i) => <p key={i} className={`study-line study-line-${line.type}`} dir="auto">{line.text}</p>)}
                </div>
              </div>
              {sceneFields}
            </div>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" onClick={onClose} disabled={busy}>{t('common:close')}</button>
          <button type="button" onClick={() => { void save('docx'); }} disabled={busy || !scenes.length}>{t('dialogs:coverage.saveWord')}</button>
          <button type="button" className="dialog-primary" onClick={() => { void save('pdf'); }} disabled={busy || !scenes.length}>{t('dialogs:pitch.save')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default ScriptStudyDialog;
