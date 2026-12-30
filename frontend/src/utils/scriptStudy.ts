/**
 * Tools → Script Study…: a script taken apart to see how it works, scene by
 * scene: what happens, the sequence and plotlines each scene is in, where the
 * story turns, how the characters change and what the scene says about the
 * theme.
 *
 * What is noted about a scene is kept on its heading, most of it where the
 * Outline, the Story Timeline and Character Arcs already keep theirs. What is
 * noted about the whole script, and whether its words are locked against
 * changes while it is studied (editor/extensions/StudyLock), is in the
 * script's document data.
 */
import type { JSONContent } from '@tiptap/react';
import type { CharacterProfile } from '../stores/editorStore';
import { characterArcGrid } from './characterArcs';
import { characterKey, jsonBlockText, singleLine } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { plotlineIdsOf, type Plotline } from './plotlines';
import { readSceneDetails, SCENE_DETAILS_ATTR } from './sceneDetails';
import type { SequenceInfo } from './sceneSequences';
import type { CoverageList, CoverageReport } from './scriptCoverage';
import { collectReportScenes, formatEighths, type ReportScene } from './scriptReports';
import type { TimingOptions } from './scriptTiming';

/** The script's document-data key for its study. */
export const STUDY_KEY = 'opendraft.scriptStudy';

/** What is written about the script as a whole, in the order it prints. */
export const STUDY_TEXTS = ['firstRead', 'change', 'themes', 'style'] as const;
export type StudyText = (typeof STUDY_TEXTS)[number];

export interface ScriptStudy extends Partial<Record<StudyText, string>> {
  /** The script's words can't be changed. */
  locked?: true;
}

/** Whatever the script holds under STUDY_KEY, with anything unreadable left out. */
export function readStudy(raw: unknown): ScriptStudy {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const value = raw as Record<string, unknown>;
  const study: ScriptStudy = {};
  if (value.locked === true) study.locked = true;
  for (const field of STUDY_TEXTS) {
    const text = value[field];
    if (typeof text === 'string' && text.trim()) study[field] = text;
  }
  return study;
}

/** What to keep of a study, or undefined when nothing is left of it. */
export function studyToKeep(study: ScriptStudy): ScriptStudy | undefined {
  const kept = readStudy(study);
  return Object.keys(kept).length ? kept : undefined;
}

export interface StudyScene {
  scene: ReportScene;
  synopsis: string;
  sequence: SequenceInfo | null;
  plotPoint: string;
  theme: string;
  plotlineIds: string[];
  /** Everyone in the scene, then anyone else with a note there, by character key. */
  characters: string[];
  /** How each character changes in the scene, by character key. */
  arcs: Record<string, string>;
}

/** The script's scenes with what the study says about each. An omitted scene is not in the script any more. */
export function studyScenes(doc: JSONContent, timing: TimingOptions): StudyScene[] {
  const inScene = new Map(characterArcGrid(doc, [], timing).scenes.map((s) => [s.nodeIndex, s.inScene]));
  return collectReportScenes(doc, timing).flatMap((scene) => {
    const attrs = doc.content?.[scene.nodeIndex]?.attrs;
    if (attrs?.omitted === true) return [];
    const details = readSceneDetails(attrs?.[SCENE_DETAILS_ATTR]);
    const arcs = details.arcs ?? {};
    return [{
      scene,
      synopsis: String(attrs?.synopsis ?? '').trim(),
      sequence: attrs?.sequenceId
        ? { id: String(attrs.sequenceId), name: String(attrs.sequenceName ?? ''), color: String(attrs.sequenceColor ?? '') }
        : null,
      plotPoint: details.plotPoint ?? '',
      theme: details.theme ?? '',
      plotlineIds: plotlineIdsOf(attrs),
      characters: [...new Set([...(inScene.get(scene.nodeIndex) ?? []), ...Object.keys(arcs)])],
      arcs,
    }];
  });
}

export interface StudyLine {
  type: string;
  text: string;
}

/** A scene's lines as they are read, from its heading to the next one. */
export function studyLines(doc: JSONContent, headingIndex: number): StudyLine[] {
  const lines: StudyLine[] = [];
  const add = (node: JSONContent) => {
    const type = node.type ?? '';
    if (isNonPrintingType(type)) return;
    const blocks = (node.content ?? []).filter((child) => child.type !== 'text' && child.type !== 'hardBreak');
    // A dual dialogue or an AV row holds lines of its own; pictures inside a line do not make it one.
    if (blocks.some((child) => child.content)) {
      blocks.forEach(add);
      return;
    }
    const text = jsonBlockText(node);
    if (text.trim()) lines.push({ type, text });
  };
  const top = doc.content ?? [];
  for (let i = headingIndex; i < top.length; i++) {
    if (i > headingIndex && top[i].type === 'sceneHeading' && jsonBlockText(top[i]).trim()) break;
    add(top[i]);
  }
  return lines;
}

/** The sequences scenes are in, in the order they come. */
export function studySequences(scenes: readonly StudyScene[]): SequenceInfo[] {
  const found = new Map<string, SequenceInfo>();
  for (const { sequence } of scenes) if (sequence && !found.has(sequence.id)) found.set(sequence.id, sequence);
  return [...found.values()];
}

/** The export's own words, in the reader's language. */
export interface StudyLabels {
  title: string;
  scriptTitle: string;
  reader: string;
  length: string;
  whole: string;
  text: Record<StudyText, string>;
  sequences: string;
  plotPoints: string;
  plotlines: string;
  changes: string;
  themeInScenes: string;
  sceneByScene: string;
  unnamed: string;
  /** "Scene 12, page 31"; the page is left out when it isn't known. */
  place: (scene: string, page: string | undefined) => string;
  /** "Scenes: 1, 2, 3 · Pages: 4 3/8" */
  span: (scenes: string, pages: string) => string;
}

export interface StudyExport {
  title: string;
  reader: string;
  /** "110 pages · about 1h 50m" */
  length: string;
  study: ScriptStudy;
  scenes: readonly StudyScene[];
  plotlines: readonly Plotline[];
  profiles: readonly CharacterProfile[];
  /** The printed page each top-level node starts on. */
  pages: readonly string[];
}

/** The study as a document: the same layout as Script Coverage, all lists. A part with nothing in it is left out. */
export function studyReport(input: StudyExport, labels: StudyLabels): CoverageReport {
  const { study, scenes } = input;
  const place = ({ scene }: StudyScene) => labels.place(scene.number, input.pages[scene.nodeIndex]);
  const span = (own: readonly StudyScene[]) => labels.span(
    own.map((s) => s.scene.number).join(', '), formatEighths(own.reduce((n, s) => n + s.scene.eighths, 0)));
  const about = (...parts: string[]) => parts.filter(Boolean).join('\n');

  const changed = new Set(scenes.flatMap((s) => Object.keys(s.arcs)));
  // Characters with a profile are named as it spells them.
  const names = new Map(input.profiles.map((p) => [characterKey(p.name), singleLine(p.name).trim()]));

  const lists: CoverageList[] = [
    {
      heading: labels.whole,
      list: STUDY_TEXTS.flatMap((field) => (study[field]?.trim() ? [{ name: labels.text[field], about: study[field].trim() }] : [])),
    },
    {
      heading: labels.sequences,
      list: studySequences(scenes).map((sequence) => ({
        name: sequence.name.trim() || labels.unnamed,
        about: span(scenes.filter((s) => s.sequence?.id === sequence.id)),
      })),
    },
    {
      heading: labels.plotPoints,
      list: scenes.filter((s) => s.plotPoint).map((s) => ({ name: s.plotPoint, about: about(`${place(s)}: ${s.scene.heading}`, s.synopsis) })),
    },
    {
      heading: labels.plotlines,
      list: input.plotlines.flatMap((plotline) => {
        const own = scenes.filter((s) => s.plotlineIds.includes(plotline.id));
        return own.length ? [{ name: plotline.name.trim() || labels.unnamed, about: span(own) }] : [];
      }),
    },
    {
      heading: labels.changes,
      list: [...changed].map((key) => ({
        name: names.get(key) || key,
        about: about(...scenes.filter((s) => s.arcs[key]).map((s) => `${place(s)}: ${singleLine(s.arcs[key]).trim()}`)),
      })),
    },
    {
      heading: labels.themeInScenes,
      list: scenes.filter((s) => s.theme).map((s) => ({ name: `${place(s)}: ${s.scene.heading}`, about: s.theme })),
    },
    {
      heading: labels.sceneByScene,
      list: scenes.map((s) => ({ name: `${s.scene.number}. ${s.scene.heading}`, about: s.synopsis })),
    },
  ];
  return {
    heading: labels.title,
    title: input.title.trim(),
    reader: input.reader.trim(),
    facts: [
      { label: labels.scriptTitle, value: input.title.trim() },
      { label: labels.reader, value: input.reader.trim() },
      { label: labels.length, value: input.length },
    ].filter((fact) => fact.value),
    verdicts: [],
    grid: null,
    texts: { logline: null, synopsis: null, comments: null },
    characters: null,
    lists: lists.filter(({ list }) => list.length),
  };
}
