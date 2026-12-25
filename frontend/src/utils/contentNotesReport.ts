/**
 * Content and Sensitivity Notes report, for Tools → Analytics → Reports: every
 * passage a script note marks with a content warning or a portrayal to check
 * (utils/contentNotes), for a publisher, a producer or a sensitivity reader.
 */
import type { ReportTable } from '../plugins/registry';
import { CONTENT_MARKS, contentMarkLabel, readContentMarks } from './contentNotes';
import { noteAnchors } from './noteAnchors';
import { singleLine } from './nodeText';
import { collectReportScenes, noteAuthorText, noteStatusText, plainNoteText, sceneAtNode, type ReportInput } from './scriptReports';
import { t } from '../i18n';

export function contentNotesReport(input: ReportInput): ReportTable {
  const scenes = collectReportScenes(input.doc, input.timing);
  const anchors = noteAnchors(input.doc);
  const text = plainNoteText(input);
  const entries = (input.notes ?? [])
    .map((note) => ({ note, marks: readContentMarks(note.contentMarks), at: anchors.get(note.id)?.nodeIndex }))
    .filter((e) => e.marks.length)
    .map((e) => ({ ...e, scene: e.at === undefined ? null : sceneAtNode(scenes, e.at) }))
    // Script order; a note whose text was cut comes last.
    .sort((a, b) => (a.at ?? Number.MAX_SAFE_INTEGER) - (b.at ?? Number.MAX_SAFE_INTEGER));

  const present = entries.filter((e) => e.at !== undefined);
  const totals = CONTENT_MARKS.flatMap((mark) => {
    const marked = present.filter((e) => e.marks.includes(mark));
    if (!marked.length) return [];
    const numbers = [...new Set(marked.flatMap((e) => (e.scene ? [e.scene.number] : [])))];
    return [contentMarkLabel(mark) + (numbers.length ? ` (${t('messages:reports.scenes.columns.scene')} ${numbers.join(', ')})` : '')];
  });
  return {
    title: t('messages:reports.contentNotes.label'),
    summary: entries.length ? totals.join('; ') : t('messages:reports.contentNotes.empty'),
    columns: [
      t('messages:reports.scenes.columns.scene'), t('messages:reports.scenes.columns.heading'), t('tools:bookDetails.adviceTitle'),
      t('messages:reports.notes.columns.on'), t('messages:reports.notes.columns.comment'), t('messages:reports.notes.columns.from'),
      t('messages:reports.notes.columns.status'),
    ],
    rows: entries.map(({ note, marks, at, scene }) => [
      scene?.number ?? '',
      scene?.heading ?? t(at === undefined ? 'messages:reports.contentNotes.cut' : 'messages:reports.intimacyStunts.noScene'),
      marks.map(contentMarkLabel).join(', '),
      singleLine(note.anchorText ?? '').trim(),
      text(note.content),
      noteAuthorText(note),
      noteStatusText(note),
    ]),
  };
}
