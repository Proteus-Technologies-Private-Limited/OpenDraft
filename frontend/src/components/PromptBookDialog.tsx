/**
 * Tools → Analytics → Prompt Book, in a stage format: the stage manager's cues
 * and the actors' moves against the words (utils/promptBook). The script is
 * shown a scene at a time; clicking a word puts the chosen kind of cue on it.
 * The cue sheet and the prompt copy are saved from here
 * (utils/promptBookReports, utils/promptCopyPdf).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { FaChevronLeft, FaChevronRight, FaExclamationTriangle, FaPlus, FaWalking } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import Select from './Select';
import { docJSON, useEditorDoc } from '../hooks/useEditorTransactions';
import { useEditorStore } from '../stores/editorStore';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import { confirmAction } from '../utils/confirmAction';
import { printedPages } from '../utils/printedPages';
import { cueSheetReport, departmentName } from '../utils/promptBookReports';
import { saveReport } from '../utils/reportExport';
import { singleLine } from '../utils/nodeText';
import { uuid } from '../utils/uuid';
import {
  DEFAULT_PREFIXES, DEPARTMENTS, EMPTY_BOOK, MARK_COLORS, calledOn, cueLabel, cueProblems, findPlace, hasMarks, lineWords, marksOf, nextNumber, placeAt,
  prefixOf, promptScript, renumbered, stepPlace, type Cue, type Department, type Mark, type Move, type Place, type PromptBook, type PromptScript,
} from '../utils/promptBook';
import '../styles/promptBook.css';

type Kind = Department | 'move';
type Spot = { line: number; word: number };

interface Props {
  editor: Editor;
  /** Save the script with the cues and moves beside it. */
  onExportCopy: () => Promise<void>;
  onClose: () => void;
}

/** A stretch of the script shown at once: a scene, with the act heading above it, or what comes before the first. */
interface Section { from: number; to: number; label: string }

function sectionsOf(script: PromptScript): Section[] {
  const starts = script.lines.flatMap((line, i) => {
    if (i === 0 || line.type === 'newAct') return [i];
    return line.type === 'sceneHeading' && script.lines[i - 1].type !== 'newAct' ? [i] : [];
  });
  return starts.map((from, i) => {
    const to = starts[i + 1] ?? script.lines.length;
    const heading = script.lines.findIndex((line, n) => n >= from && n < to && line.type === 'sceneHeading');
    const named = heading >= 0 ? heading : from;
    return { from, to, label: [script.scenes[named], script.lines[named].text].filter(Boolean).join(' · ') };
  });
}

const PromptBookDialog: React.FC<Props> = ({ editor, onExportCopy, onClose }) => {
  const { t } = useTranslation(['tools', 'common', 'menu']);
  const doc = useEditorDoc(editor);
  const book = useEditorStore((s) => s.promptBook);
  const documentTitle = useEditorStore((s) => s.documentTitle);
  // As it prints: suggested words are not in the script yet, and a cue cannot be called on them.
  const json = useMemo(() => withoutSuggestionsJSON(docJSON(doc ?? editor.state.doc)), [doc, editor]);
  const script = useMemo(() => promptScript(json), [json]);
  const sections = useMemo(() => sectionsOf(script), [script]);
  const marks = useMemo(() => marksOf(book, script), [book, script]);
  const problems = useMemo(() => cueProblems(marks), [marks]);

  /** The first line of the section shown; it opens on the one with the cursor, or the first scene. */
  const [shown, setShown] = useState(() => {
    const cursor = editor.state.selection.$from.index(0);
    const at = sections.filter((s) => script.lines[s.from].nodeIndex <= cursor).pop();
    return (at && script.scenes[at.to - 1] ? at : sections.find((s) => script.scenes[s.to - 1]) ?? sections[0])?.from ?? 0;
  });
  const section = sections.filter((s) => s.from <= shown).pop() ?? sections[0];
  const [kind, setKind] = useState<Kind>('light');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** The next word chosen moves the selected cue, or its standby, instead of adding one. */
  const [placing, setPlacing] = useState<'at' | 'standby' | null>(null);
  const [busy, setBusy] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const added = useRef(false);

  const cue = book?.cues.find((c) => c.id === selectedId);
  const move = book?.moves.find((m) => m.id === selectedId);
  const item = cue ?? move;
  const at = item && findPlace(item.at, script);
  const standby = cue?.standby && findPlace(cue.standby, script);

  useEffect(() => {
    if (added.current) textRef.current?.focus();
    added.current = false;
  }, [selectedId]);

  /** Change the book as it is now, which a collaborator or the last keystroke may have moved on. */
  const change = (edit: (now: PromptBook) => PromptBook) => {
    const { promptBook, setPromptBook } = useEditorStore.getState();
    setPromptBook(edit(promptBook ?? EMPTY_BOOK));
  };
  const editCue = (id: string, edit: Partial<Cue>) => change((now) => ({ ...now, cues: now.cues.map((c) => (c.id === id ? { ...c, ...edit } : c)) }));
  const editMove = (id: string, edit: Partial<Move>) => change((now) => ({ ...now, moves: now.moves.map((m) => (m.id === id ? { ...m, ...edit } : m)) }));
  const editText = (text: string) => (cue ? editCue(cue.id, { text }) : move && editMove(move.id, { text }));
  const setPlace = (which: 'at' | 'standby', place: Place | undefined) => {
    if (cue) editCue(cue.id, { [which]: place });
    else if (move && place) editMove(move.id, { at: place });
  };

  const choose = (id: string | null) => { setSelectedId(id); setPlacing(null); };
  const chooseMark = (mark: Mark) => {
    choose(mark.id);
    if (!section || mark.at.line < section.from || mark.at.line >= section.to) setShown(mark.at.line);
  };

  const pickWord = (spot: Spot) => {
    const place = placeAt(script, spot.line, spot.word);
    if (placing && item) {
      setPlace(placing, place);
      setPlacing(null);
      return;
    }
    const id = uuid();
    if (kind === 'move') change((now) => ({ ...now, moves: [...now.moves, { id, text: '', at: place }] }));
    else change((now) => ({ ...now, cues: [...now.cues, { id, department: kind, number: nextNumber(marksOf(now, script), kind, spot), text: '', at: place }] }));
    added.current = true;
    setSelectedId(id);
  };

  const remove = () => {
    if (!item) return;
    const taken = { cue, move };
    change((now) => ({ ...now, cues: now.cues.filter((c) => c.id !== item.id), moves: now.moves.filter((m) => m.id !== item.id) }));
    choose(null);
    showToast(t('promptBook.removed', { name: cue ? cueLabel(book, cue) : t('promptBook.move') }), 'info', {
      label: t('menu:edit.undo'),
      run: () => change((now) => ({
        ...now,
        cues: taken.cue && !now.cues.some((c) => c.id === taken.cue!.id) ? [...now.cues, taken.cue] : now.cues,
        moves: taken.move && !now.moves.some((m) => m.id === taken.move!.id) ? [...now.moves, taken.move] : now.moves,
      })),
    });
  };

  const renumber = async (department: Department) => {
    if (await confirmAction(t('promptBook.confirmRenumber', { department: departmentName(department) }))) change((now) => renumbered(now, script, department));
  };
  const setPrefix = (department: Department, prefix: string) => change((now) => ({ ...now, prefixes: { ...now.prefixes, [department]: prefix } }));

  const run = async (save: () => Promise<string | null>) => {
    setBusy(true);
    try {
      const title = await save();
      if (title) showToast(t('reports.exported', { title }), 'success');
    } catch (err) {
      console.error('[prompt book] export failed', err);
      showToast(t('reports.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };
  const saveSheet = (as: 'csv' | 'pdf') => run(async () => {
    const pages = printedPages(editor.schema.nodeFromJSON(json), useEditorStore.getState().pageLayout);
    const table = cueSheetReport({ doc: json, promptBook: useEditorStore.getState().promptBook, pages });
    return await saveReport(table, as, documentTitle) ? table.title : null;
  });

  const kindName = (k: Kind) => (k === 'move' ? t('promptBook.blocking') : departmentName(k));
  const problem = cue && problems.get(cue.id);
  const placeRow = (which: 'at' | 'standby', spot: NonNullable<typeof at>) => (
    <div className="prompt-place">
      <q>{calledOn(script, spot)}</q>
      <span className="prompt-place-buttons">
        <button type="button" className="prompt-icon" aria-label={t('promptBook.wordBack')} title={t('promptBook.wordBack')}
          onClick={() => { const to = stepPlace(script, spot, -1); setPlace(which, placeAt(script, to.line, to.word)); }}><FaChevronLeft /></button>
        <button type="button" className="prompt-icon" aria-label={t('promptBook.wordOn')} title={t('promptBook.wordOn')}
          onClick={() => { const to = stepPlace(script, spot, 1); setPlace(which, placeAt(script, to.line, to.word)); }}><FaChevronRight /></button>
        <button type="button" className="dialog-btn" aria-pressed={placing === which} onClick={() => setPlacing(placing === which ? null : which)}>{t('promptBook.moveTo')}</button>
        {which === 'standby' && <button type="button" className="dialog-btn" onClick={() => setPlace('standby', undefined)}>{t('promptBook.clearStandby')}</button>}
      </span>
      {spot.check && (
        <p className="prompt-check" role="status">
          {t('promptBook.check')} <button type="button" className="dialog-btn" onClick={() => setPlace(which, placeAt(script, spot.line, spot.word))}>{t('promptBook.keepHere')}</button>
        </p>
      )}
    </div>
  );

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box prompt-book" role="dialog" aria-modal="true" aria-labelledby="prompt-book-title"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); if (placing) setPlacing(null); else onClose(); } }}>
        <div className="dialog-header" id="prompt-book-title">{t('promptBook.title')}</div>
        <div className="dialog-body">
          {!section ? <p className="prompt-hint">{t('scriptHealth.emptyScript')}</p> : (
            <>
              <div className="prompt-bar">
                <Select className="prompt-section" aria-label={t('promptBook.scene')} value={section.from} onChange={(e) => setShown(Number(e.target.value))}>
                  {sections.map((s) => <option key={s.from} value={s.from}>{s.label}</option>)}
                </Select>
                <div className="prompt-kinds" role="group" aria-label={t('promptBook.add')}>
                  {[...DEPARTMENTS, 'move' as const].map((k) => (
                    <button key={k} type="button" className="prompt-kind" style={{ '--mark': MARK_COLORS[k] } as React.CSSProperties}
                      aria-pressed={kind === k} onClick={() => { setKind(k); setPlacing(null); }}>{kindName(k)}</button>
                  ))}
                </div>
              </div>
              <p className="prompt-hint" role="status">
                {t('promptBook.addHint', {
                  kind: !placing || !item ? kindName(kind) : !cue ? t('promptBook.move')
                    : placing === 'standby' ? t('promptBook.standbyFor', { cue: cueLabel(book, cue) }) : cueLabel(book, cue),
                })}
              </p>
              <div className="prompt-columns">
                <PromptPages script={script} section={section} marks={marks} book={book} selected={selectedId}
                  addLabel={t('promptBook.addHere')} onPick={pickWord} onChoose={chooseMark} />
                <section className="prompt-side">
                  {item && at ? (
                    <div className="prompt-item">
                      {cue && (
                        <div className="prompt-fields">
                          <label><span>{t('promptBook.departmentLabel')}</span>
                            <Select value={cue.department} onChange={(e) => editCue(cue.id, { department: e.target.value as Department })}>
                              {DEPARTMENTS.map((d) => <option key={d} value={d}>{departmentName(d)}</option>)}
                            </Select>
                          </label>
                          <label className="prompt-number"><span>{t('promptBook.number')}</span>
                            <input value={cue.number} aria-invalid={!!problem && problem !== 'lateStandby'} onChange={(e) => editCue(cue.id, { number: singleLine(e.target.value) })} />
                          </label>
                        </div>
                      )}
                      {problem && <p className="prompt-check" role="status">{t(`promptBook.problem.${problem}`)}</p>}
                      <label className="prompt-text"><span>{cue ? t('promptBook.what') : t('promptBook.move')}</span>
                        <textarea ref={textRef} rows={2} value={item.text} placeholder={cue ? t('promptBook.whatPlaceholder') : t('promptBook.movePlaceholder')}
                          onChange={(e) => editText(e.target.value)} />
                      </label>
                      <h3>{cue ? t('promptBook.calledOn') : t('promptBook.onWords')}</h3>
                      {placeRow('at', at)}
                      {cue && (
                        <>
                          <h3>{t('promptBook.standby')}</h3>
                          {standby ? placeRow('standby', standby)
                            : <button type="button" className="dialog-btn" aria-pressed={placing === 'standby'} onClick={() => setPlacing(placing ? null : 'standby')}>{t('promptBook.setStandby')}</button>}
                        </>
                      )}
                      <div className="prompt-remove"><button type="button" className="dialog-btn" onClick={remove}>{t('common:remove')}</button></div>
                    </div>
                  ) : <p className="prompt-hint">{t('promptBook.intro')}</p>}
                  {hasMarks(book) && (
                    <ul className="prompt-list" aria-label={t('promptBook.all')}>
                      {marks.filter((m) => m.kind !== 'standby').map((m) => (
                        <li key={m.id}>
                          <button type="button" aria-current={m.id === selectedId || undefined} onClick={() => chooseMark(m)}>
                            <b style={{ '--mark': m.color } as React.CSSProperties}>{m.cue ? cueLabel(book, m.cue) : <FaWalking aria-label={t('promptBook.move')} />}</b>
                            <span>{m.cue?.text || m.move?.text || calledOn(script, m.at)}</span>
                            {(m.at.check || problems.has(m.id)) && <FaExclamationTriangle className="prompt-warn" aria-label={t('promptBook.checkPlace')} />}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {!!book?.cues.length && (
                    <details className="prompt-numbering">
                      <summary>{t('promptBook.numbering')}</summary>
                      {DEPARTMENTS.filter((d) => book.cues.some((c) => c.department === d)).map((d) => (
                        <div key={d}>
                          <span>{departmentName(d)}</span>
                          <PrefixInput label={t('promptBook.prefix', { department: departmentName(d) })} value={prefixOf(book, d)} fallback={DEFAULT_PREFIXES[d]} onChange={(p) => setPrefix(d, p)} />
                          <button type="button" className="dialog-btn" onClick={() => void renumber(d)}>{t('promptBook.renumber')}</button>
                        </div>
                      ))}
                    </details>
                  )}
                </section>
              </div>
            </>
          )}
        </div>
        <div className="dialog-footer">
          <button type="button" className="dialog-btn" disabled={busy || !book?.cues.length} onClick={() => void saveSheet('pdf')}>{t('promptBook.cueSheetPdf')}</button>
          <button type="button" className="dialog-btn" disabled={busy || !book?.cues.length} onClick={() => void saveSheet('csv')}>{t('promptBook.cueSheetCsv')}</button>
          <button type="button" className="dialog-btn" disabled={busy || !hasMarks(book)} title={t('promptBook.pdfOption')}
            onClick={() => void run(async () => { await onExportCopy(); return null; })}>{t('promptBook.copyPdf')}</button>
          <div style={{ flex: 1 }} />
          <button type="button" className="dialog-btn dialog-btn-primary" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

/** A scene of the script, each word a place to put a cue, with the marks that are on it. */
const PromptPages: React.FC<{
  script: PromptScript; section: Section; marks: Mark[]; book: PromptBook | null; selected: string | null; addLabel: string;
  onPick: (spot: Spot) => void; onChoose: (mark: Mark) => void;
}> = ({ script, section, marks, book, selected, addLabel, onPick, onChoose }) => {
  const { t } = useTranslation(['tools']);
  const box = useRef<HTMLOListElement>(null);
  const byLine = useMemo(() => {
    const out = new Map<number, Mark[]>();
    for (const m of marks) out.set(m.at.line, [...(out.get(m.at.line) ?? []), m]);
    return out;
  }, [marks]);
  useEffect(() => {
    const chip = selected && box.current?.querySelector<HTMLElement>('.prompt-mark[aria-pressed="true"]:not(.is-standby)');
    if (chip) chip.scrollIntoView({ block: 'nearest' });
  }, [selected, section.from]);
  // One handler for every word: a long act has thousands.
  const pick = (e: React.MouseEvent) => {
    const word = (e.target as HTMLElement).closest<HTMLElement>('[data-word]');
    const line = word?.closest<HTMLElement>('[data-line]');
    if (word && line) onPick({ line: Number(line.dataset.line), word: Number(word.dataset.word) });
  };
  return (
    <ol className="prompt-pages" ref={box} onClick={pick}>
      {script.lines.slice(section.from, section.to).map((line, i) => {
        const index = section.from + i;
        const here = byLine.get(index) ?? [];
        return (
          <li key={line.nodeIndex} data-line={index} className={`prompt-line prompt-line-${line.type}`}>
            {/* Words are clicked; this is the way in from the keyboard, and the arrows beside the cue then move it along the line. */}
            <button type="button" className="prompt-add" aria-label={`${addLabel}: ${line.text}`} title={addLabel} onClick={(e) => { e.stopPropagation(); onPick({ line: index, word: 0 }); }}><FaPlus /></button>
            {lineWords(line.text).map((word, w) => (
              <React.Fragment key={w}>
                {here.filter((m) => m.at.word === w).map((m) => (
                  <button key={`${m.kind}${m.id}`} type="button" aria-pressed={m.id === selected} style={{ '--mark': m.color } as React.CSSProperties}
                    className={['prompt-mark', m.kind === 'standby' ? 'is-standby' : ''].join(' ')} title={m.cue?.text || m.move?.text || undefined}
                    onClick={(e) => { e.stopPropagation(); onChoose(m); }}>
                    {m.kind === 'move' ? <FaWalking aria-label={m.move!.text || t('promptBook.move')} />
                      : m.kind === 'standby' ? t('promptBook.standbyFor', { cue: cueLabel(book, m.cue!) }) : cueLabel(book, m.cue!)}
                    {m.at.check && '?'}
                  </button>
                ))}
                <span data-word={w} className={here.some((m) => m.at.word === w) ? 'is-marked' : undefined}>{word}</span>{' '}
              </React.Fragment>
            ))}
          </li>
        );
      })}
    </ol>
  );
};

/** What a department's cues are called, read when the writer is done typing it; emptied, it goes back to the usual one. */
const PrefixInput: React.FC<{ label: string; value: string; fallback: string; onChange: (prefix: string) => void }> = ({ label, value, fallback, onChange }) => {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text !== null && text.trim() !== value) onChange(text);
    setText(null);
  };
  return <input aria-label={label} placeholder={fallback} maxLength={12} value={text ?? value} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />;
};

export default PromptBookDialog;
