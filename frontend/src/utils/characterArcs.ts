/**
 * Character Arcs: where each character stands in each scene — a state or a
 * goal in a few words — kept with the scene's details (utils/sceneDetails),
 * shown as a grid of characters against scenes and as a report.
 */
import type { JSONContent } from '@tiptap/react';
import type { ReportTable } from '../plugins/registry';
import { collectReportScenes, type ReportInput } from './scriptReports';
import { readSceneDetails, SCENE_DETAILS_ATTR } from './sceneDetails';
import { characterKey } from './nodeText';
import type { CharacterProfile } from '../stores/editorStore';
import type { TimingOptions } from './scriptTiming';
import { t } from '../i18n';

export interface ArcScene {
  /** Index of the heading among the document's top-level nodes. */
  nodeIndex: number;
  number: string;
  heading: string;
  /** Characters who speak in the scene or are listed there, by character key. */
  inScene: Set<string>;
  /** Arc notes by character key. */
  arcs: Record<string, string>;
}

export interface ArcGrid {
  /** Most scenes first: everyone with a profile, a line, a place in a scene or a note. */
  characters: string[];
  scenes: ArcScene[];
}

export function characterArcGrid(doc: JSONContent, profiles: readonly CharacterProfile[], timing: TimingOptions): ArcGrid {
  const scenes = collectReportScenes(doc, timing).map((s): ArcScene => {
    const details = readSceneDetails(doc.content?.[s.nodeIndex]?.attrs?.[SCENE_DETAILS_ATTR]);
    return {
      nodeIndex: s.nodeIndex,
      number: s.number,
      heading: s.heading,
      inScene: new Set([...s.speakers, ...s.present].map(characterKey).filter(Boolean)),
      arcs: details.arcs ?? {},
    };
  });
  const count = new Map<string, number>();
  const add = (name: string, n: number) => { if (name) count.set(name, (count.get(name) ?? 0) + n); };
  for (const p of profiles) add(characterKey(p.name), 0);
  for (const s of scenes) {
    for (const name of s.inScene) add(name, 1);
    for (const name of Object.keys(s.arcs)) if (!s.inScene.has(name)) add(name, 0);
  }
  const characters = [...count.keys()].sort((a, b) => (count.get(b)! - count.get(a)!) || a.localeCompare(b));
  return { characters, scenes };
}

/** Every scene with an arc note, a column per character who has one. */
export function characterArcsReport(input: ReportInput): ReportTable {
  const grid = characterArcGrid(input.doc, input.characterProfiles, input.timing);
  const noted = grid.characters.filter((c) => grid.scenes.some((s) => s.arcs[c]));
  const scenes = grid.scenes.filter((s) => noted.some((c) => s.arcs[c]));
  return {
    title: t('messages:reports.characterArcs.label'),
    summary: t('messages:reports.characterArcs.summary', { characters: noted.length, scenes: scenes.length }),
    columns: [t('messages:reports.scenes.columns.scene'), t('messages:reports.scenes.columns.heading'), ...noted],
    rows: scenes.map((s) => [s.number, s.heading, ...noted.map((c) => s.arcs[c] ?? '')]),
    repeatColumns: 2,
  };
}
