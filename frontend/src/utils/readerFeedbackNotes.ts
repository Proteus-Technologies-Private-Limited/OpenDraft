/**
 * Reader copy feedback as Script Notes: each note a reader left on a shared
 * copy (services/readerCopies) goes on the same words in the open script.
 *
 * The script may have changed since the reader saw it, so a paragraph is found
 * by its text, the nearest one to where the reader saw it when several match.
 * Feedback on the whole script, or on a paragraph that is gone, becomes a
 * general note.
 */
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { isHiddenFromReaders, READER_CONTAINERS, type ReaderFeedback } from '../services/readerCopies';
import { NOTE_COLORS, useEditorStore, type NoteInfo } from '../stores/editorStore';
import { addNoteReply, isReaderNote } from './noteThreads';
import { BREAK_TYPE } from './nodeText';
import { anchorNote, indexScript, locateText, stampNoteDate } from './pdfAnnotationNotes';

export interface FeedbackLabels {
  /** Who wrote a note that carries no name. */
  anonymous: string;
  /** Title of a general note from a reader. */
  title: string;
  /** A note's text with the words it is about, when it is not anchored to them. */
  about: (quote: string, text: string) => string;
}

type Range = { from: number; to: number };
interface Block { text: string; /** Document position of each character. */ pos: number[] }

const COLOR = NOTE_COLORS.find((c) => c.name === 'Green') ?? NOTE_COLORS[0];
/** Fewer words than this are too common to look for outside their own paragraph. */
const MIN_WORDS = 3;

/** The paragraphs a reader sees, as readerBlocks() lists them, with their positions. */
function blocksIn(doc: PMNode): Block[] {
  const out: Block[] = [];
  doc.descendants((node, nodePos) => {
    const type = node.type.name;
    if (READER_CONTAINERS.has(type)) return true;
    if (isHiddenFromReaders(type)) return false;
    const block: Block = { text: '', pos: [] };
    node.descendants((child, offset) => {
      const text = child.isText ? child.text ?? '' : child.type.name === BREAK_TYPE ? '\n' : '';
      for (let i = 0; i < text.length; i++) block.pos.push(nodePos + 1 + offset + i);
      block.text += text;
      return true;
    });
    if (block.text.trim()) out.push(block);
    return false;
  });
  return out;
}

/** Whether `text` is the paragraph the server kept, which it cuts short with an ellipsis. */
const isKeptAs = (text: string, kept: string) =>
  text === kept || (kept.length >= 500 && kept.endsWith('…') && text.startsWith(kept.slice(0, -1)));

/**
 * Where the reader's words are in the script, or null when they are gone.
 * `whole` when only their paragraph was found, not the words selected in it.
 */
function locate(doc: PMNode, blocks: Block[], item: ReaderFeedback, paragraphs: number): (Range & { whole: boolean }) | null {
  const { paragraph, paragraph_text: kept, quote } = item;
  if (paragraph === null || !kept) return null;

  let best = -1;
  blocks.forEach(({ text }, i) => {
    if (isKeptAs(text, kept) && (best < 0 || Math.abs(i - paragraph) < Math.abs(best - paragraph))) best = i;
  });
  if (best >= 0) {
    const { text, pos } = blocks[best];
    let start = 0;
    let end = text.length;
    let whole = true;
    if (quote) {
      const at = item.quote_start ?? -1;
      const found = at >= 0 && text.startsWith(quote, at) ? at : text.indexOf(quote);
      if (found >= 0) [start, end, whole] = [found, found + quote.length, false];
    }
    return { from: pos[start], to: pos[end - 1] + 1, whole };
  }

  // The paragraph was rewritten: the selected words, or what is left of it.
  const index = indexScript(doc);
  for (const text of [quote, kept]) {
    if (!text || text.trim().split(/\s+/).length < MIN_WORDS) continue;
    const hit = locateText(index, text, paragraphs > 1 ? paragraph / (paragraphs - 1) : 0);
    if (hit && index.pos[hit.start] >= 0 && index.pos[hit.end - 1] >= 0) {
      return { from: index.pos[hit.start], to: index.pos[hit.end - 1] + 1, whole: text !== quote };
    }
  }
  return null;
}

/** The ids of the feedback already in the script's notes. */
export function addedFeedbackIds(notes: ReadonlyArray<{ readerFeedbackIds?: string[] }>): Set<string> {
  return new Set(notes.flatMap((n) => (Array.isArray(n.readerFeedbackIds) ? n.readerFeedbackIds : [])));
}

/** The note made from reader feedback that marks any of `range`, if one does. */
function readerNoteAt(tr: Transaction, range: Range): NoteInfo | undefined {
  const { notes } = useEditorStore.getState();
  let found: NoteInfo | undefined;
  tr.doc.nodesBetween(range.from, range.to, (node) => {
    const id = node.marks.find((m) => m.type.name === 'scriptNote')?.attrs.noteId;
    found ??= notes.find((n) => n.id === id && isReaderNote(n));
    return !found;
  });
  return found;
}

/**
 * Add feedback to the open script's notes, leaving out what is already there.
 * Text carries one note at a time, so feedback on words another reader's note
 * already covers goes under it as a reply. `paragraphs` is the copy's count.
 */
export function addFeedbackNotes(
  editor: Editor,
  feedback: ReaderFeedback[],
  paragraphs: number,
  labels: FeedbackLabels,
): { anchored: number; general: number } {
  const store = useEditorStore.getState();
  const added = addedFeedbackIds([...store.notes, ...store.generalNotes]);
  const { doc, tr } = editor.state;
  const blocks = blocksIn(doc);
  let anchored = 0;
  let general = 0;
  for (const item of feedback) {
    if (added.has(item.id)) continue;
    added.add(item.id);
    const author = item.name || labels.anonymous;
    const note = { color: COLOR.name, author, readerFeedbackIds: [item.id] };
    const quoted = item.quote ?? item.paragraph_text;
    const range = locate(doc, blocks, item, paragraphs);
    const id = range && anchorNote(tr, doc, range, COLOR, {
      ...note, content: item.quote && range.whole ? labels.about(item.quote, item.text) : item.text,
    });
    const covering = range && !id ? readerNoteAt(tr, range) : undefined;
    if (id) {
      stampNoteDate('notes', id, item.created_at);
      anchored++;
    } else if (covering) {
      store.updateNote(covering.id, {
        ...addNoteReply(covering, author, item.quote ? labels.about(item.quote, item.text) : item.text, new Date(item.created_at), item.id),
        readerFeedbackIds: [...(covering.readerFeedbackIds ?? []), item.id],
      });
      anchored++;
    } else {
      const generalId = store.addGeneralNote({ ...note, title: labels.title, content: quoted ? labels.about(quoted, item.text) : item.text });
      stampNoteDate('generalNotes', generalId, item.created_at);
      general++;
    }
  }
  if (tr.docChanged) {
    editor.view.dispatch(tr);
    editor.emit('update', { editor, transaction: tr });
  }
  return { anchored, general };
}
