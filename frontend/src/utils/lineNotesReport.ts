/** Line notes (utils/lineNotes) in words: the sheet an actor is given, as a table or as text to paste into a message. */
import type { ReportTable } from '../plugins/registry';
import { t } from '../i18n';
import { formatDate, formatList, formatNumber } from '../i18n/format';
import type { ReportInput, ReportPart } from './scriptReports';
import {
  earlierDates, notesByActor, placeNotes, rehearsals, spokenLines, wordsOf,
  type LineNote, type LineNoteKind, type NotedActor, type SpokenLine,
} from './lineNotes';

export const kindLabel = (kind: LineNoteKind): string => t(`tools:lineNotes.kind.${kind}`);

/** A rehearsal's date. Read at noon, so that no time zone moves it to the day before. */
export const rehearsalDate = (date: string): string => formatDate(new Date(`${date}T12:00:00`));

/** "Sam Lee (FREDDY, CABBIE)", or the part when no one is cast in it. */
export const actorLabel = (actor: NotedActor): string =>
  (actor.name ? `${actor.name} (${actor.characters.join(', ')})` : actor.characters.join(', '));

/** What went differently, without the comment: Said “home” for “house”. */
export function describeNote(note: LineNote): string {
  const { kind, said } = note;
  const words = note.words ? wordsOf(note.text).slice(note.words.from, note.words.to + 1).join(' ').replace(/[.,;:!?…]+$/, '') : '';
  if (kind === 'added' && said) return words ? t('tools:lineNotes.addedAfter', { said, words }) : t('tools:lineNotes.added', { said });
  if (kind === 'swapped' && said) return words ? t('tools:lineNotes.saidFor', { said, words }) : t('tools:lineNotes.saidInstead', { said });
  return words ? t('tools:lineNotes.about', { kind: kindLabel(kind), words }) : kindLabel(kind);
}

/** One note on a line, without the script's words. */
export const noteLine = (note: LineNote): string =>
  [rehearsalDate(note.date), note.character, describeNote(note), note.comment].filter(Boolean).join(' · ');

interface SheetNote {
  note: LineNote;
  scene: string;
  page: string;
  what: string;
}

/** The notes in the order to go through them, rehearsal by rehearsal and down the script, with where each line is now. */
function sheetNotes(notes: readonly LineNote[], all: readonly LineNote[], lines: readonly SpokenLine[]): SheetNote[] {
  const placed = placeNotes(all, lines);
  const place = new Map(lines.map((line, i) => [line, i]));
  const at = (line: SpokenLine | undefined) => (line ? place.get(line)! : lines.length);
  return notes.map((note) => ({ note, line: placed.get(note) }))
    .sort((a, b) => a.note.date.localeCompare(b.note.date)
      || at(a.line) - at(b.line))
    .map(({ note, line }) => {
      const earlier = earlierDates(note, placed, all);
      return {
        note, scene: line?.scene ?? note.scene, page: line?.page || note.page,
        what: [
          describeNote(note), note.comment ?? '',
          earlier.length ? t('tools:lineNotes.earlier', { dates: formatList(earlier.map(rehearsalDate)) }) : '',
          line ? '' : t('tools:lineNotes.changed'),
        ].filter(Boolean).map((part) => (/[.!?…।۔][”»]?$/.test(part) ? part : `${part}.`)).join(' '),
      };
    });
}

/** A sheet of notes: one actor's, or everyone's when `actor` is null. `all` is every note, to tell what was noted before. */
export function lineNotesTable(
  actor: NotedActor | null, notes: readonly LineNote[], all: readonly LineNote[], lines: readonly SpokenLine[],
): ReportTable {
  const dates = rehearsals(notes);
  return {
    title: [t('tools:lineNotes.title'), actor ? actorLabel(actor) : ''].filter(Boolean).join(' · '),
    summary: notes.length
      ? [dates.length === 1 ? rehearsalDate(dates[0]) : '', t('tools:lineNotes.count', { number: formatNumber(notes.length) })].filter(Boolean).join(' · ')
      : t('tools:lineNotes.empty'),
    columns: [
      t('messages:reports.notes.columns.date'), t('menu:view.page'), t('messages:reports.notes.columns.scene'),
      t('messages:reports.characters.columns.character'), t('tools:lineNotes.asWritten'), t('tools:shootLog.note'),
    ],
    columnShares: [2, 1, 3, 2, 6, 6],
    rows: sheetNotes(notes, all, lines).map(({ note, scene, page, what }) => [rehearsalDate(note.date), page, scene, note.character, note.text, what]),
  };
}

/** One actor's notes as text for a message. */
export function lineNotesText(actor: NotedActor, notes: readonly LineNote[], all: readonly LineNote[], lines: readonly SpokenLine[]): string {
  const out = [`${t('tools:lineNotes.title')} · ${actorLabel(actor)}`];
  let date = '';
  for (const { note, scene, page, what } of sheetNotes(notes, all, lines)) {
    if (note.date !== date) { date = note.date; out.push(rehearsalDate(date)); }
    const where = [page ? t('a11y:where.page', { page }) : '', scene].filter(Boolean).join(' · ');
    out.push([where, `${note.character}: ${note.text}`, `- ${what}`].filter(Boolean).join('\n'));
  }
  return out.join('\n\n');
}

export const lineNotesParts = (input: ReportInput): ReportPart[] =>
  notesByActor(input.lineNotes?.notes ?? [], input.productionContacts ?? []).map((actor) => ({ id: actor.id, label: actorLabel(actor) }));

/** Tools → Analytics → Reports → Line Notes: everyone's, or one actor's. */
export function lineNotesReport(input: ReportInput): ReportTable {
  const all = input.lineNotes?.notes ?? [];
  const actor = input.part === undefined ? null : notesByActor(all, input.productionContacts ?? []).find((a) => a.id === input.part) ?? null;
  return lineNotesTable(actor, input.part === undefined ? all : actor?.notes ?? [], all, spokenLines(input.doc, input.pages));
}
