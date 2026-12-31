/**
 * Tools → Study & Practice → Rewrite Practice…: note hints for a scene, hide it, rewrite it from
 * the hints and compare (utils/rewritePractice). The scene is a copy; nothing
 * here writes to the script's text.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { FaArrowDown, FaArrowUp } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import PracticeEditor from './PracticeEditor';
import ScriptDiffView from './ScriptDiffView';
import Select from './Select';
import { formatDate } from '../i18n/format';
import { pluginRegistry } from '../plugins/registry';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { useSuggestModeStore } from '../stores/suggestModeStore';
import { linkableScenes } from '../utils/beatScenes';
import { confirmAction } from '../utils/confirmAction';
import {
  PRACTICE_KEY, blankRewrite, canPractise, comparisonDoc, copyScene, hasRewrite, hintLines, holdsPractice, moveHint, newPractice, readPractices,
  shuffledOrder, withHints, withPractice, withoutPractice, type RewritePractice,
} from '../utils/rewritePractice';
import { canEditScript } from '../utils/storyboardUpload';
import { uuid } from '../utils/uuid';
import '../styles/rewritePractice.css';

/** How long typing rests before it is kept in the script. Leaving a field keeps it at once. */
const SAVE_AFTER_MS = 5000;

interface Props {
  editor: Editor;
  onClose: () => void;
}

const sceneName = (scene: { number: string; heading: string }) => `${scene.number}. ${scene.heading}`;
const saved = () => pluginRegistry.getDocumentData(PRACTICE_KEY);

const RewritePracticeDialog: React.FC<Props> = ({ editor, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const [practice, setPractice] = useState<RewritePractice | null>(null);
  const [comparing, setComparing] = useState(false);
  const [error, setError] = useState<string | null>(null); // '' when there is no more to say than that it wasn't kept

  // What is waiting to be kept in the script, and the timer it waits on.
  const pending = useRef<RewritePractice | null>(null);
  // The practice as the script last had it.
  const kept = useRef<RewritePractice | null>(null);
  // The script this window works on: which editor, and which load of the document data.
  const script = useRef({ editor, loads: usePluginDataStore.getState().loads });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const save = useCallback(() => {
    clearTimeout(timer.current);
    // Another script is open: this one's scene and rewrite don't belong in it.
    if (usePluginDataStore.getState().loads !== script.current.loads) pending.current = null;
    if (!pending.current) return true;
    // Someone who may only read or suggest doesn't write into the script's data either.
    if (!canEditScript(script.current.editor)) {
      setError('');
      return false;
    }
    try {
      pluginRegistry.setDocumentData(PRACTICE_KEY, withPractice(saved(), pending.current));
      kept.current = pending.current;
      pending.current = null;
      setError(null);
      return true;
    } catch (err) {
      console.error('[practice] could not keep the practice in the script', err);
      setError(err instanceof Error ? err.message : String(err));
      return false;
    }
  }, []);
  useEffect(() => () => { save(); }, [save]);

  // Closes when the script is replaced, by a file opened from outside the app
  // or a host moving to another script. Saving a new script for the first time
  // loads it again too, with this practice in it, and that leaves the window open.
  const closeNow = useRef(onClose);
  useEffect(() => { closeNow.current = onClose; }, [onClose]);
  useEffect(() => {
    if (editor === script.current.editor) return;
    pending.current = null;
    closeNow.current();
  }, [editor]);
  useEffect(() => usePluginDataStore.subscribe(({ data, loads }) => {
    if (loads === script.current.loads) return;
    if (kept.current && holdsPractice(data[PRACTICE_KEY], kept.current)) {
      script.current.loads = loads;
      return;
    }
    pending.current = null;
    closeNow.current();
  }), []);

  const change = useCallback((update: (current: RewritePractice) => RewritePractice) => {
    setPractice((current) => current && update(current));
  }, []);
  // Kept from an effect, so an update React runs twice is still kept once.
  const lastKept = useRef<RewritePractice | null>(null);
  useEffect(() => {
    if (!practice || practice === lastKept.current) return;
    lastKept.current = practice;
    pending.current = practice;
    clearTimeout(timer.current);
    timer.current = setTimeout(save, SAVE_AFTER_MS);
  }, [practice, save]);

  const open = (next: RewritePractice) => {
    // Nothing to keep until something changes, so a new one opened by mistake leaves no trace.
    lastKept.current = next;
    kept.current = readPractices(saved()).some((p) => p.id === next.id) ? next : null;
    setComparing(false);
    setPractice(next);
  };
  const backToList = () => {
    if (!save()) return;
    kept.current = null;
    setPractice(null);
    setComparing(false);
  };
  const close = async () => {
    if (!save() && !(await confirmAction(t('practice.closeUnsaved')))) return;
    pending.current = null;
    onClose();
  };
  const startAgain = async () => {
    if (!practice || !(await confirmAction(t('practice.againConfirm')))) return;
    change((p) => ({ ...p, rewrite: blankRewrite(p.scene) }));
    setComparing(false);
  };

  const hints = practice ? hintLines(practice.hints) : [];
  return (
    <ModalOverlay className="dialog-overlay practice-overlay" onClick={() => { void close(); }}>
      <div className={`dialog-box practice-dialog${practice ? ' practice-open' : ''}`} role="dialog" aria-modal="true" aria-labelledby="practice-title"
        onClick={(e) => e.stopPropagation()} onBlur={save}>
        <div className="dialog-header" id="practice-title">
          {practice ? t('practice.titleScene', { scene: sceneName(practice) }) : t('practice.title')}
        </div>
        {error !== null && <p className="dialog-error practice-error" role="alert">{t('practice.notSaved', { message: error })}</p>}
        {!practice ? <PracticeList editor={editor} onOpen={open} />
          : !practice.hidden ? <Hints practice={practice} onHints={(value) => change((p) => withHints(p, value))} />
            : comparing ? <Comparison practice={practice} />
              : <Rewrite practice={practice} change={change} />}
        <div className="dialog-actions">
          {practice && <button className="practice-back" onClick={backToList}>{t('practice.all')}</button>}
          {practice?.hidden && !comparing && (
            <button onClick={() => change((p) => ({ ...p, hidden: false }))}>{t('practice.showScene')}</button>
          )}
          {practice?.hidden && comparing && <button onClick={() => { void startAgain(); }}>{t('practice.again')}</button>}
          <button onClick={() => { void close(); }}>{t('common:close')}</button>
          {practice && !practice.hidden && (
            <button className="dialog-primary" disabled={!hints.length} onClick={() => change((p) => ({ ...p, hidden: true }))}>
              {t('practice.hide')}
            </button>
          )}
          {practice?.hidden && !comparing && (
            <button className="dialog-primary" disabled={!hasRewrite(practice)} onClick={() => setComparing(true)}>{t('practice.compare')}</button>
          )}
          {practice?.hidden && comparing && (
            <button className="dialog-primary" onClick={() => setComparing(false)}>{t('practice.keepRewriting')}</button>
          )}
        </div>
      </div>
    </ModalOverlay>
  );
};

const PracticeList: React.FC<{ editor: Editor; onOpen: (practice: RewritePractice) => void }> = ({ editor, onOpen }) => {
  const { t } = useTranslation(['tools', 'common']);
  const raw = usePluginDataStore((s) => s.data[PRACTICE_KEY]);
  const practices = useMemo(() => readPractices(raw), [raw]);
  // The scenes as the window opened: the script can't be edited behind it, except by a collaborator.
  const [doc] = useState(() => editor.state.doc);
  const scenes = useMemo(() => linkableScenes(doc), [doc]);
  const [picked, setPicked] = useState(() => {
    const at = editor.state.selection.from;
    return Math.max(0, scenes.filter((scene) => scene.pos <= at).length - 1);
  });
  const scene = scenes[picked];
  const blocks = useMemo(() => (scene ? copyScene(doc, scene) : []), [doc, scene]);
  const ready = canPractise(blocks);
  const suggesting = useSuggestModeStore((s) => s.suggesting);

  const remove = async (practice: RewritePractice) => {
    const { loads } = usePluginDataStore.getState();
    if (!(await confirmAction(t('practice.deleteConfirm', { scene: sceneName(practice) })))) return;
    if (!canEditScript(editor) || usePluginDataStore.getState().loads !== loads) return;
    pluginRegistry.setDocumentData(PRACTICE_KEY, withoutPractice(saved(), practice.id));
  };
  const state = (practice: RewritePractice) => (hasRewrite(practice) ? t('practice.state.rewrite')
    : practice.hidden ? t('practice.state.hidden') : t('practice.state.hints'));

  return (
    <div className="dialog-body practice-list">
      <p className="practice-help">{t('practice.intro')}</p>
      <p className="practice-help">{t('practice.shared')}</p>
      {scenes.length === 0 ? <p role="status">{t('practice.noScenes')}</p> : (
        <div className="practice-start">
          <Select aria-label={t('practice.scene')} value={picked} onChange={(e) => setPicked(Number(e.target.value))}>
            {scenes.map((s) => <option key={s.pos} value={s.index}>{sceneName(s)}</option>)}
          </Select>
          <button className="dialog-primary" disabled={!ready || suggesting} onClick={() => onOpen(newPractice(uuid(), scene, blocks, new Date()))}>
            {t('practice.start')}
          </button>
        </div>
      )}
      {scene && !ready && <p role="status">{t('practice.emptyScene')}</p>}
      {practices.length > 0 && (
        <table className="sp-table">
          <thead>
            <tr>
              <th scope="col">{t('practice.scene')}</th>
              <th scope="col">{t('practice.started')}</th>
              <th scope="col">{t('practice.progress')}</th>
              <td />
            </tr>
          </thead>
          <tbody>
            {practices.map((practice) => (
              <tr key={practice.id}>
                <td><button type="button" className="practice-go" onClick={() => onOpen(practice)}>{sceneName(practice)}</button></td>
                <td>{Number.isNaN(Date.parse(practice.started)) ? '' : formatDate(new Date(practice.started), { dateStyle: 'medium' })}</td>
                <td>{state(practice)}</td>
                <td>
                  <button type="button" className="dialog-btn" disabled={suggesting} aria-label={t('practice.deleteOne', { scene: sceneName(practice) })}
                    onClick={() => { void remove(practice); }}>{t('common:delete')}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};

const Hints: React.FC<{ practice: RewritePractice; onHints: (hints: string) => void }> = ({ practice, onHints }) => {
  const { t } = useTranslation('tools');
  return (
    <div className="dialog-body practice-columns">
      <section>
        <h3>{t('practice.original')}</h3>
        <PracticeEditor content={practice.scene} label={t('practice.original')} />
      </section>
      <section>
        <h3><label htmlFor="practice-hints">{t('practice.hints')}</label></h3>
        <p className="practice-help" id="practice-hints-help">{t('practice.hintsHelp')}</p>
        <textarea id="practice-hints" className="props-textarea" dir="auto" aria-describedby="practice-hints-help"
          value={practice.hints} onChange={(e) => onHints(e.target.value)} />
      </section>
    </div>
  );
};

const Rewrite: React.FC<{
  practice: RewritePractice; change: (update: (current: RewritePractice) => RewritePractice) => void;
}> = ({ practice, change }) => {
  const { t } = useTranslation('tools');
  const hints = hintLines(practice.hints);
  const { order } = practice;
  const move = (from: number, by: 1 | -1) => change((p) => ({ ...p, order: p.order && moveHint(p.order, from, by) }));
  return (
    <div className="dialog-body practice-columns practice-rewriting">
      <section>
        <h3>{t('practice.hints')}</h3>
        {order && <p className="practice-help">{t('practice.shuffledHelp')}</p>}
        <ol className="practice-hint-list">
          {(order ?? hints.map((_, i) => i)).map((hint, place) => (
            <li key={hint}><div className="practice-hint">
              <span dir="auto">{hints[hint]}</span>
              {order && (
                <span className="practice-move">
                  <button type="button" className="dialog-btn" disabled={place === 0} aria-label={t('practice.moveUp', { hint: hints[hint] })}
                    onClick={() => move(place, -1)}><FaArrowUp /></button>
                  <button type="button" className="dialog-btn" disabled={place === hints.length - 1} aria-label={t('practice.moveDown', { hint: hints[hint] })}
                    onClick={() => move(place, 1)}><FaArrowDown /></button>
                </span>
              )}
            </div></li>
          ))}
        </ol>
        {hints.length > 1 && (
          <div className="practice-shuffle">
            <button type="button" className="dialog-btn" onClick={() => change((p) => ({ ...p, order: shuffledOrder(hints.length) }))}>
              {order ? t('practice.shuffleAgain') : t('practice.shuffle')}
            </button>
            {order && (
              <button type="button" className="dialog-btn" onClick={() => change((p) => ({ ...p, order: null }))}>{t('practice.originalOrder')}</button>
            )}
          </div>
        )}
      </section>
      <section>
        <h3>{t('practice.rewrite')}</h3>
        <PracticeEditor content={practice.rewrite} label={t('practice.rewrite')} onChange={(rewrite) => change((p) => ({ ...p, rewrite }))} />
      </section>
    </div>
  );
};

const Comparison: React.FC<{ practice: RewritePractice }> = ({ practice }) => {
  const { t } = useTranslation('tools');
  const hints = hintLines(practice.hints);
  const { scene, rewrite, order } = practice;
  // Few lines of a rewrite match the original's, so the two are read whole first; the line-by-line view finds what came back.
  const [byLine, setByLine] = useState(false);
  const [original, yours] = useMemo(() => [comparisonDoc(scene), comparisonDoc(rewrite)], [scene, rewrite]);
  const tab = (value: boolean, label: string) => (
    <button type="button" className={`sn-tab${byLine === value ? ' active' : ''}`} aria-pressed={byLine === value} onClick={() => setByLine(value)}>{label}</button>
  );
  return (
    <div className="practice-comparison">
      <div className="sn-tabs">{tab(false, t('practice.readBoth'))}{tab(true, t('practice.lineByLine'))}</div>
      {order && (
        <details className="practice-order">
          <summary>{t('practice.orderResult', { count: hints.length, right: order.filter((hint, place) => hint === place).length })}</summary>
          <table className="sp-table">
            <thead>
              <tr>
                <th scope="col">{t('practice.yourPlace')}</th>
                <th scope="col">{t('practice.originalPlace')}</th>
                <th scope="col">{t('practice.hint')}</th>
              </tr>
            </thead>
            <tbody>
              {order.map((hint, place) => (
                <tr key={hint} className={hint === place ? '' : 'practice-moved'}>
                  <td>{place + 1}</td><td>{hint + 1}</td><td dir="auto">{hints[hint]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      {byLine ? <ScriptDiffView docA={original} docB={yours} labelA={t('practice.original')} labelB={t('practice.rewrite')} /> : (
        <div className="dialog-body practice-columns practice-reading">
          <section>
            <h3>{t('practice.original')}</h3>
            <PracticeEditor content={scene} label={t('practice.original')} />
          </section>
          <section>
            <h3>{t('practice.rewrite')}</h3>
            <PracticeEditor content={rewrite} label={t('practice.rewrite')} />
          </section>
        </div>
      )}
    </div>
  );
};

export default RewritePracticeDialog;
