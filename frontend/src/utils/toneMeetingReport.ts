/**
 * Tone Meeting report, for Tools → Analytics → Reports: the document a writer
 * takes into the tone meeting with the director. Every scene in script order,
 * with what matters in it, its tone and what not to lose, as written in Scene
 * Details (utils/sceneDetails).
 */
import type { ReportTable } from '../plugins/registry';
import { collectReportScenes, plural, type ReportInput, type ReportPart } from './scriptReports';
import { readSceneDetails, SCENE_DETAILS_ATTR, TONE_NOTE_KINDS } from './sceneDetails';
import { singleLine } from './nodeText';
import { t } from '../i18n';

function toneScenes(input: ReportInput) {
  return collectReportScenes(input.doc, input.timing).map((scene) => {
    const attrs = input.doc.content?.[scene.nodeIndex]?.attrs;
    return {
      scene,
      synopsis: typeof attrs?.synopsis === 'string' ? singleLine(attrs.synopsis).trim() : '',
      notes: readSceneDetails(attrs?.[SCENE_DETAILS_ATTR]).toneNotes,
    };
  });
}

/** Offered once some scenes have notes and others do not. */
export function toneMeetingParts(input: ReportInput): ReportPart[] {
  const scenes = toneScenes(input);
  return scenes.some((s) => s.notes) && scenes.some((s) => !s.notes)
    ? [{ id: 'noted', label: t('messages:reports.toneMeeting.onlyNoted') }]
    : [];
}

export function toneMeetingReport(input: ReportInput): ReportTable {
  const all = toneScenes(input);
  const noted = all.filter((s) => s.notes);
  const shown = input.part === 'noted' ? noted : all;
  // A script without synopses leaves their column to the notes.
  const synopses = shown.some((s) => s.synopsis);
  return {
    title: t('messages:reports.toneMeeting.label'),
    summary: [plural(all.length, 'scene'), t('messages:reports.toneMeeting.noted', { noted: noted.length })].join(' · '),
    columns: [
      t('messages:reports.scenes.columns.scene'),
      t('messages:reports.scenes.columns.heading'),
      ...(synopses ? [t('story:sceneDetails.synopsis')] : []),
      ...TONE_NOTE_KINDS.map((kind) => t(`story:sceneDetails.toneNotes.${kind}`)),
    ],
    rows: shown.map(({ scene, synopsis, notes }) => [
      scene.number,
      scene.heading,
      ...(synopses ? [synopsis] : []),
      ...TONE_NOTE_KINDS.map((kind) => notes?.[kind] ?? ''),
    ]),
    columnShares: [7, 16, ...(synopses ? [19] : []), 20, 18, 20],
    ...(noted.length ? {} : { notes: [t('messages:reports.toneMeeting.empty')] }),
  };
}
