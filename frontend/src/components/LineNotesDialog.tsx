/**
 * Tools → Run Lines → Line Notes: follow a rehearsal in the script, mark what
 * each actor called for, dropped, added or changed, then give everyone their
 * own notes and nobody else's (utils/lineNotes, utils/lineNotesReport).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '@tiptap/react';
import { FaTimes } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import { ReportTableView } from './ReportTableView';
import { showToast } from './Toast';
import { spellChecker } from '../editor/spellchecker';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import { formatNumber } from '../i18n/format';
import { useEditorStore } from '../stores/editorStore';
import { useTableReadStore } from '../stores/tableReadStore';
import { copyText } from '../utils/copyText';
import { todayIso } from '../utils/distribution';
import {
  LINE_NOTE_KINDS, chooseWord, newLineNote, notesByActor, placeNotes, rehearsals, saysMore, spokenLines, wordsOf,
  type LineNote, type LineNotes, type SpokenLine, type WordRange,
} from '../utils/lineNotes';
import { actorLabel, describeNote, kindLabel, lineNotesTable, lineNotesText, rehearsalDate } from '../utils/lineNotesReport';
import { sanitizeExportFilename } from '../utils/exportFilename';
import { printedPages } from '../utils/printedPages';
import { saveTablesPdf, saveTablesZip } from '../utils/reportExport';
import '../styles/lineNotes.css';

interface Props {
  editor: Editor;
  onClose: () => void;
}

/** Change the notes as they are at that moment, so two edits in one tick do not undo each other. */
const change = (edit: (notes: LineNote[]) => LineNote[]) => {
  const { lineNotes, setLineNotes } = useEditorStore.getState();
  const now: LineNotes = lineNotes ?? { notes: [], includeInExports: false };
  setLineNotes({ ...now, notes: edit(now.notes) });
};
const editNote = (id: string, patch: Partial<LineNote>) => change((notes) => notes.map((n) => (n.id === id ? { ...n, ...patch } : n)));

/** The script's lines as it prints, and the one Table Read is on. */
function readScript(editor: Editor): { lines: SpokenLine[]; start: number } {
  const printed = withoutSuggestionsJSON(editor.getJSON());
  const lines = spokenLines(printed, printedPages(editor.schema.nodeFromJSON(printed), useEditorStore.getState().pageLayout));
  const { lines: read, current } = useTableReadStore.getState();
  const at = read[current];
  const node = at ? editor.state.doc.resolve(Math.min(at.from, editor.state.doc.content.size)).index(0) : 0;
  return { lines, start: Math.max(0, lines.findIndex((l) => l.nodeIndex >= node)) };
}

const LineNotesDialog: React.FC<Props> = ({ editor, onClose }) => {
  const { t } = useTranslation(['tools', 'common', 'menu', 'messages', 'projects']);
  const saved = useEditorStore((s) => s.lineNotes);
  const contacts = useEditorStore((s) => s.productionContacts);
  const documentTitle = useEditorStore((s) => s.documentTitle);
  // Nothing can change the script while this is open, so it is read once.
  const [{ lines, start }] = useState(() => readScript(editor));
  const notes = useMemo(() => saved?.notes ?? [], [saved]);
  const placed = useMemo(() => placeNotes(notes, lines), [notes, lines]);

  const [view, setView] = useState<'mark' | 'give'>('mark');
  const [date, setDate] = useState(() => todayIso());
  const [scene, setScene] = useState(lines[start]?.sceneIndex ?? -1);
  const [openLine, setOpenLine] = useState<SpokenLine | null>(null);
  const [chosen, setChosen] = useState<WordRange | null>(null);
  /** The note just taken whose words are still to be typed. */
  const [typing, setTyping] = useState<string | null>(null);

  const scenes = useMemo(() => {
    const seen = new Map<number, string>();
    for (const line of lines) if (!seen.has(line.sceneIndex)) seen.set(line.sceneIndex, line.scene);
    return [...seen];
  }, [lines]);
  const shown = lines.filter((l) => l.sceneIndex === scene);
  const place = scenes.findIndex(([index]) => index === scene);

  // Open where Table Read is, not at the top of the scene.
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const first = shown.indexOf(lines[start]);
    if (first > 0) list.current?.children[first]?.scrollIntoView({ block: 'start' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only as the dialog opens
  }, []);

  const goTo = (index: number) => {
    setScene(index);
    setOpenLine(null);
    setChosen(null);
    list.current?.scrollTo({ top: 0 });
  };
  const toggle = (line: SpokenLine) => {
    setOpenLine(openLine === line ? null : line);
    setChosen(null);
  };
  const mark = (line: SpokenLine, kind: LineNote['kind']) => {
    const note = newLineNote(line, kind, date, chosen);
    change((now) => [...now, note]);
    setTyping(saysMore(kind) ? note.id : null);
    setChosen(null);
  };
  const remove = (note: LineNote) => {
    // Not the script's id: every file outside a project has none.
    const opened = spellChecker.getDocumentGeneration();
    change((now) => now.filter((n) => n.id !== note.id));
    showToast(t('projects:season.removed', { name: describeNote(note) }), 'info', {
      label: t('menu:edit.undo'),
      run: () => {
        if (spellChecker.getDocumentGeneration() === opened) change((now) => (now.some((n) => n.id === note.id) ? now : [...now, note]));
      },
    });
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box line-notes" role="dialog" aria-modal="true" aria-labelledby="line-notes-title"
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
        <div className="dialog-header" id="line-notes-title">{t('lineNotes.title')}</div>
        <div className="dialog-body">
          <div className="line-notes-views">
            {(['mark', 'give'] as const).map((v) => (
              <button key={v} type="button" className="dialog-btn" aria-pressed={view === v} onClick={() => setView(v)}>
                {v === 'mark' ? t('lineNotes.take') : t('lineNotes.give')}
              </button>
            ))}
          </div>
          {view === 'give' ? <GiveNotes notes={notes} lines={lines} contacts={contacts} today={date} documentTitle={documentTitle} /> : lines.length === 0
            ? <p className="line-notes-hint">{t('lineNotes.noLines')}</p> : (
              <>
                <div className="line-notes-fields">
                  <label>
                    <span>{t('lineNotes.rehearsal')}</span>
                    <input type="date" value={date} onChange={(e) => setDate(e.target.value || todayIso())} />
                  </label>
                  <label className="line-notes-wide">
                    <span>{t('shootLog.scene')}</span>
                    <select value={scene} onChange={(e) => goTo(Number(e.target.value))}>
                      {scenes.map(([index, name]) => <option key={index} value={index}>{name || '—'}</option>)}
                    </select>
                  </label>
                </div>
                <p className="line-notes-hint">{t('lineNotes.hint')}</p>
                <ol className="line-notes-lines" ref={list}>
                  {shown.map((line) => {
                    const mine = notes.filter((n) => placed.get(n) === line);
                    const today = mine.filter((n) => n.date === date);
                    const isOpen = line === openLine;
                    return (
                      <li key={lines.indexOf(line)} className={isOpen ? 'is-open' : undefined}>
                        <button type="button" className="line-notes-line" aria-expanded={isOpen} onClick={() => toggle(line)}>
                          <span className="line-notes-page">{line.page}</span>
                          <span className="line-notes-who">{line.character}</span>
                          <span className="line-notes-text">{line.text}</span>
                          {!isOpen && today.length > 0 && <span className="line-notes-marks">{today.map(describeNote).join(' · ')}</span>}
                        </button>
                        {isOpen && (
                          <div className="line-notes-mark">
                            <div className="line-notes-words" role="group" aria-label={t('lineNotes.words')}>
                              {wordsOf(line.text).map((word, i) => (
                                <button key={i} type="button" aria-pressed={!!chosen && i >= chosen.from && i <= chosen.to}
                                  onClick={() => setChosen((was) => chooseWord(was, i))}>{word}</button>
                              ))}
                            </div>
                            <div className="line-notes-kinds" role="group" aria-label={t('shootLog.note')}>
                              {LINE_NOTE_KINDS.map((kind) => (
                                <button key={kind} type="button" className="dialog-btn" onClick={() => mark(line, kind)}>{kindLabel(kind)}</button>
                              ))}
                            </div>
                            {today.map((note) => (
                              <div key={note.id} className="line-notes-note">
                                <strong>{describeNote(note)}</strong>
                                {saysMore(note.kind) && (
                                  <input value={note.said ?? ''} placeholder={t('lineNotes.said')} aria-label={t('lineNotes.said')} autoFocus={typing === note.id}
                                    onChange={(e) => editNote(note.id, { said: e.target.value || undefined })} />
                                )}
                                <input value={note.comment ?? ''} placeholder={t('messages:reports.notes.columns.comment')}
                                  aria-label={t('messages:reports.notes.columns.comment')}
                                  onChange={(e) => editNote(note.id, { comment: e.target.value || undefined })} />
                                <button type="button" className="line-notes-remove" aria-label={`${t('common:remove')}: ${describeNote(note)}`}
                                  title={t('common:remove')} onClick={() => remove(note)}><FaTimes /></button>
                              </div>
                            ))}
                            <EarlierNotes notes={mine.filter((n) => n.date !== date)} />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
                <div className="line-notes-scenes">
                  <button type="button" className="dialog-btn" disabled={place <= 0} onClick={() => goTo(scenes[place - 1][0])}>{t('tableRead.previousScene')}</button>
                  <button type="button" className="dialog-btn" disabled={place < 0 || place >= scenes.length - 1} onClick={() => goTo(scenes[place + 1][0])}>{t('tableRead.nextScene')}</button>
                </div>
              </>
            )}
        </div>
        <div className="dialog-footer">
          <span className="line-notes-count" role="status">
            {t('lineNotes.count', { number: formatNumber(view === 'mark' ? notes.filter((n) => n.date === date).length : notes.length) })}
          </span>
          <button type="button" className="dialog-btn dialog-btn-primary" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

/** What the same line was noted for at other rehearsals. */
const EarlierNotes: React.FC<{ notes: LineNote[] }> = ({ notes }) => (notes.length === 0 ? null : (
  <ul className="line-notes-earlier">
    {notes.map((n) => <li key={n.id}>{rehearsalDate(n.date)}: {describeNote(n)}</li>)}
  </ul>
));

const GiveNotes: React.FC<{
  notes: LineNote[]; lines: SpokenLine[]; contacts: Parameters<typeof notesByActor>[1]; today: string; documentTitle: string;
}> = ({ notes, lines, contacts, today, documentTitle }) => {
  const { t } = useTranslation(['tools', 'common']);
  const include = useEditorStore((s) => !!s.lineNotes?.includeInExports);
  const dates = rehearsals(notes);
  const [date, setDate] = useState(dates.includes(today) ? today : dates[0] ?? '');
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);

  const asked = notes.filter((n) => !date || n.date === date);
  const actors = notesByActor(asked, contacts);
  const actor = actors.find((a) => a.id === picked) ?? actors[0];
  if (!actor) return <p className="line-notes-hint">{t('lineNotes.empty')}</p>;

  const run = async (save: () => Promise<boolean>) => {
    setBusy(true);
    try {
      if (await save()) showToast(t('reports.exported', { title: t('lineNotes.title') }), 'success');
    } catch (err) {
      console.error('[line notes] export failed', err);
      showToast(t('reports.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };
  const table = lineNotesTable(actor, actor.notes, notes, lines);
  const copy = async () => {
    try {
      await copyText(lineNotesText(actor, actor.notes, notes, lines));
      showToast(t('serial.copied', { what: actorLabel(actor) }), 'success');
    } catch (err) {
      console.warn('[line notes] could not copy', err);
      showToast(t('lineNotes.copyFailed'), 'error');
    }
  };
  // Dated, so that one rehearsal's files do not replace another's.
  const name = [t('lineNotes.title'), date].filter(Boolean).join(' ');

  return (
    <>
      <div className="line-notes-fields">
        <label>
          <span>{t('lineNotes.rehearsal')}</span>
          <select value={date} onChange={(e) => setDate(e.target.value)}>
            <option value="">{t('pdfExport.all')}</option>
            {dates.map((d) => <option key={d} value={d}>{rehearsalDate(d)}</option>)}
          </select>
        </label>
        <label className="line-notes-wide">
          <span>{t('lineNotes.actor')}</span>
          <select value={actor.id} onChange={(e) => setPicked(e.target.value)}>
            {actors.map((a) => <option key={a.id} value={a.id}>{actorLabel(a)} · {formatNumber(a.notes.length)}</option>)}
          </select>
        </label>
      </div>
      <p className="line-notes-hint">{t('lineNotes.castHint')}</p>
      <div className="line-notes-sheet"><ReportTableView table={table} /></div>
      <div className="line-notes-kinds">
        <button type="button" className="dialog-btn" onClick={() => void copy()}>{t('lineNotes.copy')}</button>
        <button type="button" className="dialog-btn" disabled={busy}
          onClick={() => void run(() => saveTablesPdf([table], sanitizeExportFilename(`${name} - ${actorLabel(actor)}`), documentTitle))}>{t('lineNotes.pdf')}</button>
        <button type="button" className="dialog-btn" disabled={busy || actors.length < 2}
          onClick={() => void run(() => saveTablesZip(actors.map((a) => ({ person: actorLabel(a), table: lineNotesTable(a, a.notes, notes, lines) })), name, documentTitle))}>
          {t('lineNotes.zip')}
        </button>
      </div>
      <label className="line-notes-include">
        <input type="checkbox" checked={include} onChange={(e) => {
          const { lineNotes, setLineNotes } = useEditorStore.getState();
          if (lineNotes) setLineNotes({ ...lineNotes, includeInExports: e.target.checked });
        }} />
        {t('lineNotes.include')}
      </label>
    </>
  );
};

export default LineNotesDialog;
