/**
 * Splitting a script between writers: which writer has each scene, and which
 * of them are finished.
 *
 * The writer of a scene is a scene field (utils/sceneStatus, WRITER_FIELD_ID),
 * so it moves with the scene, reaches collaborators and shows wherever scene
 * fields do: Scene Details, Index Cards, the Navigator's filters and the Scene
 * Status report. Finished is read from the scene's status, so writers keep one
 * record of where a scene stands.
 */
import type { Node } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { ReportTable } from '../plugins/registry';
import { jsonBlockText, singleLine } from './nodeText';
import { collectReportScenes, formatEighths, type ReportInput, type ReportPart, type ReportScene } from './scriptReports';
import { topLevelSceneHeadingPositions } from './sceneHeadingPositions';
import { ensureSceneUid, sceneUidOf } from './beatScenes';
import { readSceneDetails, sceneDetailsAttr, sceneFieldValue, SCENE_DETAILS_ATTR, withSceneField } from './sceneDetails';
import {
  activeSceneFieldSetup, cleanOptions, copyOfDefaults, sceneStatusName, statusById, WRITER_FIELD_ID,
  type SceneFieldSetup, type SceneStatus,
} from './sceneStatus';
import { t } from '../i18n';

export interface SplitScene {
  scene: ReportScene;
  /** The act the scene is in, or '' outside any. */
  act: string;
  /** Place of that act's marker in the script; -1 outside any. Two acts can share a name. */
  actIndex: number;
  /** Who writes it, or '' for no one yet. */
  writer: string;
  status: SceneStatus | null;
  finished: boolean;
}

export interface WriterShare {
  writer: string;
  scenes: SplitScene[];
  finished: number;
  eighths: number;
  eighthsFinished: number;
}

/** The status from which a scene counts as finished: the writer's choice, else First Draft, else the last one. */
export function finishedFromStatus(setup: SceneFieldSetup): SceneStatus | null {
  return statusById(setup, setup.finishedFrom) ?? statusById(setup, 'firstDraft') ?? setup.statuses.at(-1) ?? null;
}

/** Statuses are in the order a scene goes through them, so the ones after it are finished too. */
function isFinished(setup: SceneFieldSetup, status: SceneStatus | null): boolean {
  const from = finishedFromStatus(setup);
  return !!status && !!from && setup.statuses.indexOf(status) >= setup.statuses.indexOf(from);
}

/** Every scene with its act, its writer and whether it is finished. An omitted scene has nothing left to write. */
export function splitScenes(input: Pick<ReportInput, 'doc' | 'timing' | 'sceneFieldSetup'>): SplitScene[] {
  const setup = activeSceneFieldSetup(input.sceneFieldSetup);
  const acts: Pick<SplitScene, 'act' | 'actIndex'>[] = [];
  let current = { act: '', actIndex: -1 };
  (input.doc.content ?? []).forEach((node, i) => {
    if (node.type === 'newAct') current = { act: singleLine(jsonBlockText(node)).trim(), actIndex: i };
    acts.push(current);
    if (node.type === 'endOfAct') current = { act: '', actIndex: -1 };
  });
  return collectReportScenes(input.doc, input.timing).flatMap((scene) => {
    const attrs = input.doc.content?.[scene.nodeIndex]?.attrs;
    if (attrs?.omitted === true) return [];
    const details = readSceneDetails(attrs?.[SCENE_DETAILS_ATTR]);
    const status = statusById(setup, details.status);
    return [{
      scene, ...acts[scene.nodeIndex], status, finished: isFinished(setup, status),
      writer: sceneFieldValue(details.fields, WRITER_FIELD_ID),
    }];
  });
}

/** The writers: those listed, then anyone a scene still names who is no longer on the list. */
export function writersOf(setup: SceneFieldSetup | null | undefined, scenes: readonly SplitScene[]): string[] {
  const listed = activeSceneFieldSetup(setup).fields.find((f) => f.id === WRITER_FIELD_ID)?.options ?? [];
  return cleanOptions([...listed, ...scenes.map((s) => s.writer)]);
}

/** What each writer has, in the order they are listed. */
export function writerShares(writers: readonly string[], scenes: readonly SplitScene[]): WriterShare[] {
  return writers.map((writer) => {
    const own = scenes.filter((s) => s.writer === writer);
    const finished = own.filter((s) => s.finished);
    const length = (list: SplitScene[]) => list.reduce((n, s) => n + s.scene.eighths, 0);
    return { writer, scenes: own, finished: finished.length, eighths: length(own), eighthsFinished: length(finished) };
  });
}

/** The setup with these writers to choose from; the script's own when it has one, else the defaults. */
export function withWriters(setup: SceneFieldSetup | null | undefined, writers: readonly string[]): SceneFieldSetup {
  const base = setup ?? copyOfDefaults();
  const options = cleanOptions([...writers]);
  const known = base.fields.some((f) => f.id === WRITER_FIELD_ID);
  return {
    ...base,
    fields: known
      ? base.fields.map((f) => (f.id === WRITER_FIELD_ID ? { ...f, type: 'choice' as const, options } : f))
      : [...base.fields, { id: WRITER_FIELD_ID, name: '', type: 'choice' as const, options }],
  };
}

/** The setup with a removed writer listed again, where they were. */
export function withWriterBack(setup: SceneFieldSetup | null | undefined, writer: string, place: number): SceneFieldSetup {
  const writers = writersOf(setup, []).filter((w) => w !== writer);
  return withWriters(setup, [...writers.slice(0, place), writer, ...writers.slice(place)]);
}

/** What tells a scene from the others while the script is being edited: its own id, or its place when it has none. */
export const splitSceneKey = (scene: Pick<ReportScene, 'uid' | 'index'>): string => scene.uid ?? `#${scene.index}`;

/** Writers given to scenes, and the way back. */
export interface WriterAssignment {
  tr: Transaction;
  /** How many scenes have another writer now. */
  changed: number;
  /**
   * Gives those scenes their earlier writers in the script as it is by then,
   * leaving everything else noted on them alone. A scene deleted or given to
   * someone else meanwhile is passed over. Null when there is nothing to do.
   */
  takeBack: (state: EditorState) => Transaction | null;
}

/** Every scene heading with the key splitScenes gives it: an empty one is no scene, and a copied id belongs to its first scene. */
function* splitHeadings(doc: Node): Generator<{ pos: number; node: Node; key: string; uid: string | null }> {
  const uids = new Set<string>();
  let index = 0;
  for (const pos of topLevelSceneHeadingPositions(doc)) {
    const node = doc.nodeAt(pos)!;
    if (!singleLine(node.textContent).trim()) continue;
    const id = sceneUidOf(node.attrs);
    const uid = id && !uids.has(id) ? id : null;
    if (uid) uids.add(uid);
    yield { pos, node, uid, key: splitSceneKey({ uid, index: index++ }) };
  }
}

/**
 * Sets the writer of the scenes `writerFor` returns a name for ('' for no
 * one); undefined leaves a scene as it is. Null when nothing changes.
 *
 * Kept out of undo history, as scene details are everywhere: Undo would put
 * back all of a scene's details, and with them lose what was noted since. The
 * scenes are given ids of their own instead, for `takeBack` to find them by.
 */
export function assignWriters(state: EditorState, writerFor: (key: string, writer: string) => string | undefined): WriterAssignment | null {
  const tr = state.tr.setMeta('addToHistory', false);
  const given = new Map<string, { from: string; to: string }>();
  for (const { pos, node, key, uid } of splitHeadings(state.doc)) {
    const from = sceneFieldValue(readSceneDetails(node.attrs[SCENE_DETAILS_ATTR]).fields, WRITER_FIELD_ID);
    const to = writerFor(key, from);
    if (to === undefined || to === from) continue;
    const id = uid ? null : ensureSceneUid(state, pos);
    if (id?.tr) for (const step of id.tr.steps) tr.step(step);
    // Read again: a copied scene that gets its own id leaves the original's links behind.
    const before = readSceneDetails(tr.doc.nodeAt(pos)!.attrs[SCENE_DETAILS_ATTR]);
    tr.setNodeAttribute(pos, SCENE_DETAILS_ATTR, sceneDetailsAttr(withSceneField(before, WRITER_FIELD_ID, to)));
    given.set(uid ?? id!.uid, { from, to });
  }
  if (!given.size) return null;
  return {
    tr,
    changed: given.size,
    takeBack: (now) => assignWriters(now, (key, writer) => {
      const was = given.get(key);
      return was?.to === writer ? was.from : undefined;
    })?.tr ?? null,
  };
}

// ── Report ──────────────────────────────────────────────────────────────────

const WRITER_PART = 'writer:';
const UNASSIGNED_PART = 'unassigned';

/** Each writer, and the scenes no one has, when there are any. */
export function writerSplitParts(input: ReportInput): ReportPart[] {
  const scenes = splitScenes(input);
  return [
    ...writersOf(input.sceneFieldSetup, scenes).map((writer) => ({ id: `${WRITER_PART}${writer}`, label: writer })),
    ...(scenes.some((s) => !s.writer) ? [{ id: UNASSIGNED_PART, label: t('story:writerSplit.noOne') }] : []),
  ];
}

/** How far each writer is; or, for one of them, their scenes. */
export function writerSplitReport(input: ReportInput): ReportTable {
  const scenes = splitScenes(input);
  const setup = activeSceneFieldSetup(input.sceneFieldSetup);
  const from = finishedFromStatus(setup);
  const notes = from ? [t('messages:reports.writerSplit.note', { status: sceneStatusName(from) || t('story:sceneStatus.unnamed') })] : [];
  const progress = (list: readonly SplitScene[]) =>
    t('messages:reports.writerSplit.progress', { finished: list.filter((s) => s.finished).length, total: list.length });
  const title = t('story:writerSplit.title');

  if (input.part) {
    const writer = input.part.startsWith(WRITER_PART) ? input.part.slice(WRITER_PART.length) : '';
    const own = scenes.filter((s) => s.writer === writer);
    const acts = own.some((s) => s.act);
    return {
      title: [title, writer || t('story:writerSplit.noOne')].join(' · '),
      summary: progress(own),
      columns: [
        t('messages:reports.scenes.columns.scene'),
        ...(acts ? [t('messages:reports.musicalNumbers.columns.act')] : []),
        t('messages:reports.scenes.columns.heading'),
        t('messages:reports.sceneStatus.columns.status'),
        t('messages:reports.writerSplit.columns.finished'),
        t('messages:reports.scenes.columns.length'),
        t('messages:reports.scenes.columns.words'),
      ],
      rows: own.map((s) => [
        s.scene.number, ...(acts ? [s.act] : []), s.scene.heading, s.status ? sceneStatusName(s.status) : '',
        s.finished ? t('common:yes') : t('common:no'), formatEighths(s.scene.eighths), s.scene.words,
      ]),
      notes,
    };
  }

  const writers = writersOf(input.sceneFieldSetup, scenes);
  const shares = writerShares(scenes.some((s) => !s.writer) ? [...writers, ''] : writers, scenes);
  return {
    title,
    summary: progress(scenes),
    columns: [
      t('messages:reports.contributions.columns.writer'),
      t('messages:reports.characters.columns.scenes'),
      t('messages:reports.writerSplit.columns.finished'),
      t('messages:reports.schedule.columns.pages'),
      t('messages:reports.writerSplit.columns.pagesFinished'),
      t('messages:reports.writerSplit.columns.left'),
    ],
    rows: shares.map((s) => [
      s.writer || t('story:writerSplit.noOne'), s.scenes.length, s.finished, formatEighths(s.eighths), formatEighths(s.eighthsFinished),
      s.scenes.filter((x) => !x.finished).map((x) => x.scene.number).join(', '),
    ]),
    notes,
    repeatColumns: 1,
  };
}
