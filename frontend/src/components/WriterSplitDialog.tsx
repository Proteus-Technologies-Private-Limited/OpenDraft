/**
 * Split Between Writers: who writes each scene (utils/writerSplit). The
 * writers are listed with how much each has and how much of it is finished;
 * below, scenes are ticked, one at a time or an act at a time, and given to
 * one of them. Opened from Scene Details and from the report of the same name.
 */
import React, { useId, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import type { Transaction } from '@tiptap/pm/state';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { DraftText } from './StoryPanelParts';
import { showToast } from './Toast';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { useSuggestModeStore } from '../stores/suggestModeStore';
import { docJSON, useEditorDoc, useEditorSelector } from '../hooks/useEditorTransactions';
import { knownPeople } from '../utils/noteThreads';
import { singleLine } from '../utils/nodeText';
import { activeSceneFieldSetup, copyOfDefaults, sceneStatusName } from '../utils/sceneStatus';
import { activeTimingOptions } from '../utils/scriptTiming';
import { formatEighths } from '../utils/scriptReports';
import { canEditScript } from '../utils/storyboardUpload';
import {
  assignWriters, finishedFromStatus, splitSceneKey, splitScenes, withWriterBack, withWriters, writerShares, writersOf,
  type SplitScene, type WriterAssignment,
} from '../utils/writerSplit';

interface Props {
  editor: Editor;
  onClose: () => void;
  /** After a change was taken back from its message, which can outlast this dialog. */
  onTakenBack?: () => void;
}

interface ActGroup {
  name: string;
  scenes: SplitScene[];
}

/** Not a name anyone can type: names are kept on one line. */
const NO_ONE = '\n';

const clean = (name: string) => singleLine(name).replace(/\s+/g, ' ').trim();

const WriterSplitDialog: React.FC<Props> = ({ editor, onClose, onTakenBack }) => {
  const { t } = useTranslation(['story', 'common', 'projects']);
  const id = useId();
  const ownSetup = useEditorStore((s) => s.sceneFieldSetup);
  const setSetup = useEditorStore((s) => s.setSceneFieldSetup);
  const pageLayout = useEditorStore((s) => s.pageLayout);
  const notes = useEditorStore((s) => s.notes);
  const generalNotes = useEditorStore((s) => s.generalNotes);
  const selfName = useEditorStore((s) => s.collabSelfName);
  const peerNames = useEditorStore((s) => s.collabPeerNames);
  const suggesting = useSuggestModeStore((s) => s.suggesting);
  const canEdit = useEditorSelector(editor, (ed) => ed.isEditable, false, 'editability', Object.is) && !suggesting;

  const doc = useEditorDoc(editor);
  const scenes = useMemo(
    () => (doc ? splitScenes({ doc: docJSON(doc), timing: activeTimingOptions(pageLayout), sceneFieldSetup: ownSetup }) : []),
    [doc, pageLayout, ownSetup]);
  const setup = activeSceneFieldSetup(ownSetup);
  const writers = useMemo(() => writersOf(ownSetup, scenes), [ownSetup, scenes]);
  const shares = useMemo(() => writerShares(writers, scenes), [writers, scenes]);
  const from = finishedFromStatus(setup);
  const acts = useMemo(() => {
    const groups: (ActGroup & { index: number })[] = [];
    for (const s of scenes) {
      if (groups.at(-1)?.index !== s.actIndex) groups.push({ index: s.actIndex, name: s.act, scenes: [] });
      groups.at(-1)!.scenes.push(s);
    }
    return groups;
  }, [scenes]);
  const people = useMemo(
    () => knownPeople([...notes, ...generalNotes], [selfName, ...peerNames])
      .filter((p) => !writers.some((w) => w.toLowerCase() === p.toLowerCase())),
    [notes, generalNotes, selfName, peerNames, writers]);

  const [newName, setNewName] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [target, setTarget] = useState('');
  const lastPicked = useRef<string | null>(null);

  const keys = scenes.map((s) => splitSceneKey(s.scene));
  // A scene deleted meanwhile by a collaborator is no longer picked.
  const selected = keys.filter((key) => picked.has(key));
  // Nobody chosen yet, or a writer who has been removed: the first one. NO_ONE takes the scenes back.
  const giveTo = target === NO_ONE || writers.includes(target) ? target : writers[0] ?? NO_ONE;

  const pick = (which: readonly string[], on: boolean) => {
    const next = new Set(picked);
    for (const key of which) {
      if (on) next.add(key);
      else next.delete(key);
    }
    setPicked(next);
  };
  /** Shift takes everything from the scene ticked last to this one. */
  const pickScene = (key: string, on: boolean, range: boolean) => {
    const a = lastPicked.current === null ? -1 : keys.indexOf(lastPicked.current);
    const b = keys.indexOf(key);
    pick(range && a >= 0 ? keys.slice(Math.min(a, b), Math.max(a, b) + 1) : [key], on);
    lastPicked.current = key;
  };

  const write = (tr: Transaction | null | undefined): boolean => {
    if (!tr) return true;
    try {
      editor.view.dispatch(tr);
      return true;
    } catch (err) {
      console.error('[writer split] could not save the writers', err);
      showToast(t('writerSplit.failed'), 'error');
      return false;
    }
  };
  /** Says what was done, with an Undo that touches only the writers (assignWriters says why). */
  const offerUndo = (message: string, given: WriterAssignment | null, restoreList?: () => void) => {
    const scriptId = useProjectStore.getState().currentScriptId;
    showToast(message, 'info', {
      label: t('sceneStatus.undo'),
      run: () => {
        if (!canEditScript(editor) || useProjectStore.getState().currentScriptId !== scriptId) {
          showToast(t('writerSplit.failed'), 'error');
          return;
        }
        if (!write(given?.takeBack(editor.state))) return;
        restoreList?.();
        onTakenBack?.();
      },
    });
  };

  const addWriter = () => {
    const name = clean(newName);
    if (!name || !canEditScript(editor)) return;
    const known = writers.find((w) => w.toLowerCase() === name.toLowerCase());
    if (!known) setSetup(withWriters(ownSetup, [...writers, name]));
    setTarget(known ?? name);
    setNewName('');
  };
  /** Another writer's name joins the two. */
  const renameWriter = (writer: string, value: string): boolean => {
    const typed = clean(value);
    if (!typed || !canEditScript(editor)) return false;
    const name = writers.find((w) => w !== writer && w.toLowerCase() === typed.toLowerCase()) ?? typed;
    if (!write(assignWriters(editor.state, (_key, w) => (w === writer ? name : undefined))?.tr)) return false;
    setSetup(withWriters(ownSetup, writers.map((w) => (w === writer ? name : w))));
    if (target === writer) setTarget(name);
    return true;
  };
  const removeWriter = (writer: string) => {
    if (!canEditScript(editor)) return;
    const taken = assignWriters(editor.state, (_key, w) => (w === writer ? '' : undefined));
    if (!write(taken?.tr)) return;
    setSetup(withWriters(ownSetup, writers.filter((w) => w !== writer)));
    offerUndo(t('projects:season.removed', { name: writer }), taken,
      () => setSetup(withWriterBack(useEditorStore.getState().sceneFieldSetup, writer, writers.indexOf(writer))));
  };
  const assign = () => {
    if (!canEditScript(editor)) return;
    const wanted = new Set(selected);
    const given = assignWriters(editor.state, (key) => (wanted.has(key) ? (giveTo === NO_ONE ? '' : giveTo) : undefined));
    if (!write(given?.tr)) return;
    setPicked(new Set());
    if (given) offerUndo(t('writerSplit.changed', { number: given.changed }), given);
  };

  const sceneRow = (s: SplitScene) => {
    const key = splitSceneKey(s.scene);
    return (
      <li key={key}>
        <label className="writer-split-scene">
          <input type="checkbox" checked={picked.has(key)} disabled={!canEdit}
            onChange={(e) => pickScene(key, e.target.checked, (e.nativeEvent as MouseEvent).shiftKey === true)} />
          <span className="writer-split-number">{s.scene.number}</span>
          <span className="writer-split-heading" title={s.scene.heading}>{s.scene.heading}</span>
          {s.status && (
            <span className="scene-status-chip" style={{ '--status-color': s.status.color } as React.CSSProperties}>
              {sceneStatusName(s.status) || t('sceneStatus.unnamed')}
            </span>
          )}
          <span className="writer-split-length">{formatEighths(s.scene.eighths)}</span>
          <span className={`writer-split-writer${s.writer ? '' : ' none'}`}>{s.writer || t('writerSplit.noOne')}</span>
        </label>
      </li>
    );
  };

  const group = (which: readonly string[], label: string) => {
    const on = which.filter((key) => picked.has(key)).length;
    return (
      <label className="writer-split-all">
        <input type="checkbox" checked={on > 0 && on === which.length} disabled={!canEdit || which.length === 0}
          ref={(el) => { if (el) el.indeterminate = on > 0 && on < which.length; }}
          onChange={(e) => pick(which, e.target.checked)} />
        <span>{label}</span>
      </label>
    );
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box scene-fields-dialog writer-split-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
        <div className="dialog-header" id={`${id}-title`}>{t('writerSplit.title')}</div>
        <div className="dialog-body">
          <p className="scene-fields-intro">{t('writerSplit.intro')}</p>

          <h3 className="scene-fields-sec">{t('writerSplit.writers')}</h3>
          {shares.map((share) => (
            <div key={share.writer} className="writer-split-share">
              <DraftText value={share.writer} onCommit={(v) => renameWriter(share.writer, v)} disabled={!canEdit}
                className="writer-split-name" aria-label={t('writerSplit.nameOf', { name: share.writer })} />
              <progress max={Math.max(1, share.eighths)} value={share.eighthsFinished} aria-hidden="true" />
              <span className="writer-split-progress">
                {t('writerSplit.progress', { finished: share.finished, total: share.scenes.length, pages: formatEighths(share.eighths) })}
              </span>
              {canEdit && (
                <button type="button" className="sp-icon-btn" onClick={() => removeWriter(share.writer)}
                  title={t('sceneStatus.remove', { name: share.writer })} aria-label={t('sceneStatus.remove', { name: share.writer })}>&times;</button>
              )}
            </div>
          ))}
          {canEdit && (
            <div className="scene-fields-row">
              <input className="sp-input scene-fields-name" value={newName} placeholder={t('writerSplit.newWriter')} aria-label={t('writerSplit.newWriter')}
                list={`${id}-people`} onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addWriter(); } }} />
              <datalist id={`${id}-people`}>{people.map((p) => <option key={p} value={p} />)}</datalist>
              <button type="button" className="sp-btn" disabled={!clean(newName)} onClick={addWriter}>{t('writerSplit.addWriter')}</button>
            </div>
          )}
          {from && (
            <label className="scene-fields-row writer-split-from">
              <span>{t('writerSplit.finishedFrom')}</span>
              <Select className="sp-select" value={from.id} disabled={!canEdit}
                onChange={(e) => setSetup({ ...(ownSetup ?? copyOfDefaults()), finishedFrom: e.target.value })}>
                {setup.statuses.map((s) => <option key={s.id} value={s.id}>{sceneStatusName(s) || t('sceneStatus.unnamed')}</option>)}
              </Select>
            </label>
          )}

          <h3 className="scene-fields-sec">{t('writerSplit.scenes')}</h3>
          {scenes.length === 0 ? <p className="scene-fields-empty">{t('characterArcs.noScenes')}</p> : (
            <>
              <div className="writer-split-bar">
                {group(keys, t('writerSplit.selectAll'))}
                {canEdit && (
                  <>
                    <span className="writer-split-count" role="status">{t('writerSplit.selected', { number: selected.length })}</span>
                    <Select className="sp-select" value={giveTo} aria-label={t('writerSplit.giveTo')} onChange={(e) => setTarget(e.target.value)}>
                      {writers.map((w) => <option key={w} value={w}>{w}</option>)}
                      <option value={NO_ONE}>{t('writerSplit.noOne')}</option>
                    </Select>
                    <button type="button" className="sp-btn sp-btn-primary" disabled={selected.length === 0} onClick={assign}>{t('writerSplit.assign')}</button>
                  </>
                )}
              </div>
              <div className="writer-split-list">
                {acts.map((act) => (
                  <section key={`${act.index}-${splitSceneKey(act.scenes[0].scene)}`}>
                    {act.name && <div className="writer-split-act">{group(act.scenes.map((s) => splitSceneKey(s.scene)), act.name)}</div>}
                    <ul>{act.scenes.map(sceneRow)}</ul>
                  </section>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="dialog-footer">
          <div style={{ flex: 1 }} />
          <button type="button" className="dialog-btn dialog-btn-primary" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default WriterSplitDialog;
