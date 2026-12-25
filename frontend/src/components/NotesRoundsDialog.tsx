/**
 * Script Notes → Notes Rounds…, and File → Import → Notes from a Letter….
 *
 * A pasted notes letter becomes a checklist: each note is answered in place,
 * notes from different people on one scene stand side by side, and the
 * answers go back as a memo. The work is in utils/notesRounds.
 */
import React, { useMemo, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { showToast } from './Toast';
import { formatDate } from '../i18n/format';
import { useEditorDoc } from '../hooks/useEditorTransactions';
import { tagPdfsOn } from '../stores/accessibilityStore';
import { currentNoteAuthor, useEditorStore } from '../stores/editorStore';
import { linkableScenes, type LinkableScene } from '../utils/beatScenes';
import { confirmAction } from '../utils/confirmAction';
import { knownPeople, noteOutcome, setNoteOutcome, type NoteOutcome, type NoteThreadUpdate } from '../utils/noteThreads';
import {
  addRoundNotes, carryScenes, findLetterScene, groupNotes, inMemo, letterScenes, linkScene, responseMemo, roundNames, roundScenes, splitLetter,
  type LetterScene, type RoundNote, type RoundScene,
} from '../utils/notesRounds';
import { scriptLanguage } from '../utils/pdfDocumentInfo';
import { mentionsAsNames } from '../utils/scriptReports';
import '../styles/notesRounds.css';

type View = 'checklist' | 'letter';

interface Props {
  editor: Editor;
  view: View;
  onView: (view: View | null) => void;
}

const OUTCOMES: readonly NoteOutcome[] = ['open', 'done', 'partly', 'declined'];
const sceneLabel = (scene: { number: string; heading: string }) => `${scene.number}. ${scene.heading}`;

function updateItem(item: RoundNote, updates: NoteThreadUpdate) {
  const store = useEditorStore.getState();
  if (item.kind === 'script') store.updateNote(item.note.id, updates);
  else store.updateGeneralNote(item.note.id, updates);
}

/** A name kept only once it is finished, so half of one never becomes a round. */
const NameInput: React.FC<{ value: string; list: string; label: string; disabled?: boolean; allowEmpty?: boolean; onCommit: (value: string) => void }> = ({
  value, list, label, disabled, allowEmpty, onCommit,
}) => {
  const [draft, setDraft] = useState(value);
  const commit = () => {
    const next = draft.trim();
    if (next === value || (!next && !allowEmpty)) setDraft(value);
    else onCommit(next);
  };
  return (
    <input className="props-input" value={draft} list={list} aria-label={label} placeholder={label} disabled={disabled}
      onChange={(e) => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />
  );
};

const NotesRoundsDialog: React.FC<Props> = ({ editor, view, onView }) => {
  const { t } = useTranslation(['dialogs', 'common']);
  const notes = useEditorStore((s) => s.notes);
  const generalNotes = useEditorStore((s) => s.generalNotes);
  const all = useMemo(() => [...notes, ...generalNotes], [notes, generalNotes]);
  const rounds = useMemo(() => roundNames(all), [all]);
  const people = useMemo(() => knownPeople(all, [currentNoteAuthor()]), [all]);
  /** The round shown; '' is every note, and undefined the newest round. */
  const [chosen, setChosen] = useState<string>();
  const round = chosen !== undefined && (chosen === '' || rounds.includes(chosen)) ? chosen : rounds[0] ?? '';
  const [letter, setLetter] = useState('');
  const editable = editor.isEditable;

  const close = async () => {
    if (letter.trim() && !(await confirmAction(t('notesRounds.discard')))) return;
    onView(null);
  };
  const tab = (key: View, label: string) => (
    <button className={`sn-tab${view === key ? ' active' : ''}`} aria-pressed={view === key} onClick={() => onView(key)}
      disabled={key === 'letter' && !editable}>
      {label}
    </button>
  );

  return (
    <ModalOverlay className="dialog-overlay notes-rounds-overlay" onClick={() => { void close(); }}>
      <div className="dialog-box notes-rounds-dialog" role="dialog" aria-modal="true" aria-labelledby="notes-rounds-title"
        onClick={(e) => e.stopPropagation()}>
        <div className="dialog-header" id="notes-rounds-title">{t('notesRounds.title')}</div>
        <div className="sn-tabs">
          {tab('checklist', t('notesRounds.checklist'))}
          {tab('letter', t('notesRounds.addLetter'))}
        </div>
        <datalist id="notes-rounds-names">{rounds.map((name) => <option key={name} value={name} />)}</datalist>
        <datalist id="notes-rounds-people">{people.map((name) => <option key={name} value={name} />)}</datalist>
        {view === 'letter' && editable ? (
          <Letter editor={editor} letter={letter} onLetter={setLetter} rounds={rounds} onClose={() => { void close(); }}
            onAdded={(name) => { setLetter(''); setChosen(name); onView('checklist'); }} />
        ) : (
          <Checklist editor={editor} round={round} rounds={rounds} onRound={setChosen} onClose={() => { void close(); }} />
        )}
      </div>
    </ModalOverlay>
  );
};

/** A scene chosen for a note, by its place in the list it was chosen from. */
interface PickedScene { index: number; list: readonly LinkableScene[] }

/** The position of a chosen scene's heading now; null for the whole script, or when the scene is gone. */
const whereNow = (picked: PickedScene | null, scenes: readonly LinkableScene[]): number | null =>
  (picked && carryScenes(picked.list, scenes).get(picked.index)?.pos) ?? null;

const Letter: React.FC<{
  editor: Editor; letter: string; rounds: string[];
  onLetter: (text: string) => void; onAdded: (round: string) => void; onClose: () => void;
}> = ({ editor, letter, rounds, onLetter, onAdded, onClose }) => {
  const { t } = useTranslation(['dialogs', 'common']);
  const [round, setRound] = useState(() => t('notesRounds.roundNumber', { n: rounds.length + 1 }));
  const [from, setFrom] = useState('');
  // What the writer changed about a note, by its place among notes with the same words, so typing in the letter keeps it.
  const [changes, setChanges] = useState<Record<string, { off?: boolean; author?: string; scene?: PickedScene | null }>>({});
  const doc = useEditorDoc(editor) ?? editor.state.doc;
  // The letter was written about the script as it was when it was opened here, so its scene and page
  // numbers are read from that. A collaborator may edit meanwhile: each scene is then found again.
  const [asOpened] = useState<LetterScene[]>(() => letterScenes(editor));
  const scenes = useMemo(() => linkableScenes(doc), [doc]);

  const found = useMemo(() => {
    const seen = new Map<string, number>();
    return splitLetter(letter).map((note) => {
      const n = seen.get(note.text) ?? 0;
      seen.set(note.text, n + 1);
      const sectionScene = note.section ? findLetterScene(note.section, asOpened) : null;
      const scene = findLetterScene(note.text, asOpened) ?? sectionScene;
      // "Scene 12" has said all it has to once the note is on scene 12.
      const section = sectionScene && sectionScene === scene && note.section.split(/\s+/).length <= 3 ? '' : note.section;
      return { ...note, section, key: `${n}:${note.text}`, scene: scene && { index: scene.index, list: asOpened } };
    });
  }, [letter, asOpened]);
  const list = found.map((note) => ({ ...note, author: from, ...changes[note.key] }))
    .map((note) => ({ ...note, scenePos: whereNow(note.scene, scenes) }));
  const picked = list.filter((note) => !note.off);
  const change = (key: string, patch: (typeof changes)[string]) =>
    setChanges((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));

  const add = () => {
    const name = round.trim();
    addRoundNotes(editor, name, picked);
    showToast(t('notesRounds.added', { n: picked.length }), 'success');
    onAdded(name);
  };

  return (
    <>
      <div className="dialog-body notes-rounds-body">
        <p className="notes-rounds-help">{t('notesRounds.letterHelp')}</p>
        <div className="props-grid">
          <div className="props-field">
            <label className="props-label" htmlFor="notes-rounds-round">{t('notesRounds.roundName')}</label>
            <input id="notes-rounds-round" className="props-input" list="notes-rounds-names" value={round} onChange={(e) => setRound(e.target.value)} />
          </div>
          <div className="props-field">
            <label className="props-label" htmlFor="notes-rounds-from">{t('notesRounds.from')}</label>
            <input id="notes-rounds-from" className="props-input" list="notes-rounds-people" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
        </div>
        <div className="props-field">
          <label className="props-label" htmlFor="notes-rounds-letter">{t('notesRounds.letter')}</label>
          <textarea id="notes-rounds-letter" className="props-textarea notes-rounds-letter" dir="auto" rows={list.length ? 7 : 14}
            value={letter} onChange={(e) => onLetter(e.target.value)} />
        </div>
        {list.length > 0 && (
          <ul className="notes-rounds-found" aria-label={t('notesRounds.found')}>
            {list.map((note) => (
              <li key={note.key} className={`notes-rounds-card${note.off ? ' off' : ''}`}>
                {note.section && <span className="notes-rounds-section">{note.section}</span>}
                <label className="notes-rounds-card-head">
                  <input type="checkbox" checked={!note.off} onChange={(e) => change(note.key, { off: !e.target.checked })} />
                  <span className="notes-rounds-text" dir="auto">{note.text}</span>
                </label>
                {!note.off && (
                  <div className="notes-rounds-fields">
                    <Select aria-label={t('notesRounds.scene')} value={note.scenePos ?? ''}
                      onChange={(e) => {
                        const index = scenes.findIndex((s) => String(s.pos) === e.target.value);
                        change(note.key, { scene: index < 0 ? null : { index, list: scenes } });
                      }}>
                      <option value="">{t('notesRounds.wholeScript')}</option>
                      {scenes.map((s) => <option key={s.pos} value={s.pos}>{sceneLabel(s)}</option>)}
                    </Select>
                    <input className="props-input" list="notes-rounds-people" aria-label={t('notesRounds.from')} placeholder={t('notesRounds.from')}
                      value={note.author} onChange={(e) => change(note.key, { author: e.target.value })} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="dialog-actions">
        <button onClick={onClose}>{t('common:cancel')}</button>
        <button className="dialog-primary" onClick={add} disabled={!picked.length || !round.trim()}>
          {t('notesRounds.add', { n: picked.length })}
        </button>
      </div>
    </>
  );
};

const Checklist: React.FC<{
  editor: Editor; round: string; rounds: string[];
  onRound: (round: string) => void; onClose: () => void;
}> = ({ editor, round, rounds, onRound, onClose }) => {
  const { t, i18n } = useTranslation(['dialogs', 'common']);
  const notes = useEditorStore((s) => s.notes);
  const generalNotes = useEditorStore((s) => s.generalNotes);
  const doc = useEditorDoc(editor) ?? editor.state.doc;
  const [sharedOnly, setSharedOnly] = useState(false);
  const [includeOpen, setIncludeOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const editable = editor.isEditable;

  const scenes = useMemo(() => linkableScenes(doc), [doc]);
  const groups = useMemo(() => roundScenes(doc, notes, generalNotes, round), [doc, notes, generalNotes, round]);
  const shared = groups.filter((group) => group.people.length > 1);
  const shown = sharedOnly && shared.length ? shared : groups;
  const items = groups.flatMap(groupNotes);
  const memoReady = items.some((item) => inMemo(item, includeOpen));
  const answered = items.filter((item) => noteOutcome(item.note) !== 'open').length;

  const rename = (name: string) => {
    items.forEach((item) => updateItem(item, { round: name }));
    onRound(name);
  };
  const goTo = (pos: number) => {
    onClose();
    // Once the window has given the focus back.
    setTimeout(() => {
      if (!editor.isDestroyed) editor.chain().focus().setTextSelection(pos + 1).scrollIntoView().run();
    }, 0);
  };
  const moveToScene = (id: string, value: string) => {
    const sceneUid = value === '' ? undefined : linkScene(editor, Number(value)) ?? undefined;
    if (value !== '' && !sceneUid) showToast(t('notesRounds.sceneFailed'), 'error');
    else useEditorStore.getState().updateGeneralNote(id, { sceneUid });
  };

  const save = async (kind: 'pdf' | 'docx') => {
    setBusy(true);
    try {
      const { documentTitle, pageLayout } = useEditorStore.getState();
      const report = responseMemo(groups, {
        title: documentTitle, writer: currentNoteAuthor(), round, date: formatDate(new Date(), { dateStyle: 'long' }),
        includeOpen, plain: mentionsAsNames([...notes, ...generalNotes]),
      }, {
        heading: t('notesRounds.memo'), round: t('notesRounds.round'), date: t('coverage.date'), from: t('notesRounds.from'),
        summary: t('notesRounds.summary'), wholeScript: t('notesRounds.wholeScript'), noName: t('notesRounds.noName'),
        changed: t('notesRounds.changed'),
        outcome: {
          open: t('notesRounds.outcome.open'), done: t('notesRounds.outcome.done'),
          partly: t('notesRounds.outcome.partly'), declined: t('notesRounds.outcome.declined'),
        },
        on: (text) => t('pdfNotes.on', { text }),
      });
      const options = {
        page: { width: pageLayout.pageWidth, height: pageLayout.pageHeight },
        language: scriptLanguage(items.map((item) => `${item.note.content}\n${item.note.response ?? ''}`).join('\n')) ?? i18n.language,
        rtl: i18n.dir() === 'rtl',
      };
      const [{ coveragePdf, coverageDocx }, { sanitizeExportFilename }, { saveFile }] = await Promise.all([
        import('../utils/scriptCoverageExport'), import('../utils/exportFilename'), import('../utils/fileOps'),
      ]);
      const data = kind === 'pdf'
        ? await coveragePdf(report, { ...options, tagged: tagPdfsOn(), pageLabel: (number, total) => t('pitch.page', { number, total }) })
        : new Uint8Array(await (await coverageDocx(report, options)).arrayBuffer());
      const name = `${sanitizeExportFilename([documentTitle, round || t('notesRounds.memo')].join(' - '))}.${kind}`;
      // i18n-ignore: format / brand name
      const filter = kind === 'pdf' ? { name: 'PDF', extensions: ['pdf'] } : { name: 'Microsoft Word', extensions: ['docx'] };
      if (await saveFile(data, name, [filter])) showToast(t('pitch.saved', { name }), 'success');
    } catch (err) {
      console.error('[notesRounds] could not make the memo', err);
      showToast(t('notesRounds.failed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const card = (item: RoundNote, group: RoundScene) => {
    const { note } = item;
    const outcome = noteOutcome(note);
    const response = note.response?.trim() ?? '';
    // What other people said about the scene, so one answer can settle notes that disagree.
    const waiting = group.people.filter((person) => !person.notes.includes(item)).flatMap((person) => person.notes)
      .filter((other) => noteOutcome(other.note) === 'open' && !other.note.response?.trim());
    const answer = (value: NoteOutcome) => updateItem(item, setNoteOutcome(value, currentNoteAuthor()));
    return (
      <div key={note.id} className={`notes-rounds-card${outcome === 'open' ? '' : ' answered'}`}>
        {item.kind === 'script' && item.note.anchorText && (
          <span className="notes-rounds-section">{t('pdfNotes.on', { text: item.note.anchorText })}</span>
        )}
        {item.kind === 'general' && item.note.title && <span className="notes-rounds-section">{item.note.title}</span>}
        <label className="notes-rounds-card-head">
          <input type="checkbox" checked={outcome !== 'open'} disabled={!editable} onChange={(e) => answer(e.target.checked ? 'done' : 'open')} />
          <span className="notes-rounds-text" dir="auto">{note.content || t('notesRounds.noText')}</span>
        </label>
        <textarea className="props-textarea" dir="auto" rows={2} value={note.response ?? ''} readOnly={!editable}
          aria-label={t('notesRounds.changed')} placeholder={t('notesRounds.changedHint')}
          onChange={(e) => updateItem(item, { response: e.target.value || undefined })} />
        <div className="notes-rounds-fields">
          <Select aria-label={t('notesRounds.answer')} value={outcome} disabled={!editable} onChange={(e) => answer(e.target.value as NoteOutcome)}>
            {OUTCOMES.map((value) => <option key={value} value={value}>{t(`notesRounds.outcome.${value}`)}</option>)}
          </Select>
          {item.kind === 'general' && (
            <Select aria-label={t('notesRounds.scene')} value={group.scene?.pos ?? ''} disabled={!editable} onChange={(e) => moveToScene(note.id, e.target.value)}>
              <option value="">{t('notesRounds.wholeScript')}</option>
              {scenes.map((s) => <option key={s.pos} value={s.pos}>{sceneLabel(s)}</option>)}
            </Select>
          )}
          {!round && (
            <NameInput key={note.round ?? ''} value={note.round ?? ''} list="notes-rounds-names" label={t('notesRounds.round')} allowEmpty
              disabled={!editable} onCommit={(name) => updateItem(item, { round: name || undefined })} />
          )}
        </div>
        {editable && outcome !== 'open' && response && waiting.length > 0 && (
          <button className="note-link-btn" onClick={() => waiting.forEach((other) =>
            updateItem(other, { ...setNoteOutcome(outcome, currentNoteAuthor()), response }))}>
            {t('notesRounds.answerOthers')}
          </button>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="dialog-body notes-rounds-body">
        {rounds.length > 0 && (
          <div className="notes-rounds-bar">
            <div className="props-field">
              <span className="props-label" aria-hidden="true">{t('notesRounds.round')}</span>
              <Select aria-label={t('notesRounds.round')} value={round} onChange={(e) => onRound(e.target.value)}>
                {rounds.map((name) => <option key={name} value={name}>{name}</option>)}
                <option value="">{t('notesRounds.allNotes')}</option>
              </Select>
            </div>
            {round && (
              <div className="props-field">
                <span className="props-label" aria-hidden="true">{t('notesRounds.roundName')}</span>
                <NameInput key={round} value={round} list="" label={t('notesRounds.roundName')} disabled={!editable} onCommit={rename} />
              </div>
            )}
            <span className="notes-rounds-progress">{t('notesRounds.progress', { done: answered, total: items.length })}</span>
          </div>
        )}
        {shared.length > 0 && (
          <label className="notes-rounds-check">
            <input type="checkbox" checked={sharedOnly} onChange={(e) => setSharedOnly(e.target.checked)} />
            {t('notesRounds.sharedOnly', { n: shared.length })}
          </label>
        )}
        {items.length === 0 && <p className="notes-rounds-help">{t('notesRounds.empty')}</p>}
        {shown.map((group) => (
          <section key={group.scene?.index ?? 'script'} className="notes-rounds-scene">
            <h3>
              {group.scene ? sceneLabel(group.scene) : t('notesRounds.wholeScript')}
              {group.scene && <button className="note-link-btn" onClick={() => goTo(group.scene!.pos)}>{t('notesRounds.goToScene')}</button>}
            </h3>
            <div className="notes-rounds-people">
              {group.people.map((person) => (
                <div key={person.name} className="notes-rounds-person">
                  <h4>{person.name || t('notesRounds.noName')}</h4>
                  {person.notes.map((item) => card(item, group))}
                </div>
              ))}
            </div>
          </section>
        ))}
        {items.length > 0 && <p className="notes-rounds-help">{t('notesRounds.memoHelp')}</p>}
      </div>
      <div className="dialog-actions">
        {items.length > 0 && (
          <label className="notes-rounds-check" style={{ marginInlineEnd: 'auto' }}>
            <input type="checkbox" checked={includeOpen} onChange={(e) => setIncludeOpen(e.target.checked)} />
            {t('notesRounds.includeOpen')}
          </label>
        )}
        <button onClick={onClose} disabled={busy}>{t('common:close')}</button>
        <button onClick={() => { void save('docx'); }} disabled={busy || !memoReady}>{t('coverage.saveWord')}</button>
        <button className="dialog-primary" onClick={() => { void save('pdf'); }} disabled={busy || !memoReady}>{t('pitch.save')}</button>
      </div>
    </>
  );
};

export default NotesRoundsDialog;
