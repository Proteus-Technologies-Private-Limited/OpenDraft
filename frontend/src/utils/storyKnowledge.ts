/**
 * Who knows what: where each character learns a Story Bible entry, and
 * whether they speak of it before then.
 *
 * Scripts are read in the project's order, so a secret learned in the third
 * episode is not known in the second. Speaking of an entry means naming it in
 * dialogue, as "Named in scenes" finds it, so an entry whose name nobody would
 * say aloud is never flagged.
 */
import type { JSONContent } from '@tiptap/react';
import type { ReportTable } from '../plugins/registry';
import { sceneUidOf } from './beatScenes';
import { characterKey, jsonBlockText, singleLine } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { nameMatcher, type BibleEntry, type Knowing, type SceneRef } from './storyBible';
import { t } from '../i18n';

export interface KnowledgeScene {
  /** Index of the heading among the document's top-level nodes. */
  nodeIndex: number;
  uid: string | null;
  number: string;
  heading: string;
  /** What each character says in it, by character key. */
  speech: Map<string, string[]>;
}

/** A script a character can learn something in. */
export interface KnowledgeScript {
  id?: string;
  title: string;
  /** Null for a script of the project whose text has not been read. */
  scenes: KnowledgeScene[] | null;
}

/** A script's scenes with who says what, numbered as the reports number them. */
export function knowledgeScenes(doc: JSONContent): KnowledgeScene[] {
  const scenes: KnowledgeScene[] = [];
  const uids = new Set<string>();
  let speaker = '';
  const visit = (node: JSONContent) => {
    const type = node.type || '';
    const scene = scenes[scenes.length - 1];
    if (!scene) return;
    if (type === 'dualDialogue' || type === 'dualDialogueColumn') {
      node.content?.forEach(visit);
    } else if (type === 'character') {
      speaker = characterKey(jsonBlockText(node));
    } else if (type === 'dialogue') {
      if (speaker) scene.speech.set(speaker, [...(scene.speech.get(speaker) ?? []), jsonBlockText(node)]);
    } else if (type !== 'parenthetical') {
      speaker = '';
    }
  };
  (doc.content ?? []).forEach((node, nodeIndex) => {
    const type = node.type || '';
    if (type === 'titlePage' || isNonPrintingType(type)) return;
    if (type !== 'sceneHeading') {
      visit(node);
      return;
    }
    const heading = singleLine(jsonBlockText(node)).trim();
    if (!heading) return;
    // A copied heading shares its id; it belongs to the first scene that has it.
    const uid = sceneUidOf(node.attrs);
    const number = node.attrs?.sceneNumber;
    scenes.push({
      nodeIndex,
      uid: uid && !uids.has(uid) ? uid : null,
      number: number != null && String(number).trim() ? String(number) : String(scenes.length + 1),
      heading,
      speech: new Map(),
    });
    if (uid) uids.add(uid);
    speaker = '';
  });
  return scenes;
}

/** Where a record points, found in the scripts at hand: for who knows what, where someone learns an entry. */
export type LearnedAt =
  | { at: 'start' }
  /** `scene` is null when it is somewhere in the script, or its scenes have not been read. */
  | { at: 'script'; script: number; scene: number | null }
  /** The script or the scene is not there any more. */
  | { at: 'missing' };

/**
 * The script a record names: by id, or by title where the project came from
 * another device or a ZIP and its scripts have new ids. A record naming none
 * is the script's own, which is then the only one given.
 */
export function learnedAt(knowing: SceneRef | Knowing, scripts: readonly KnowledgeScript[]): LearnedAt {
  const inScene = !!(knowing.sceneUid || knowing.heading);
  if (!knowing.scriptId && !knowing.script) {
    if (!inScene) return { at: 'start' };
    if (scripts.length !== 1) return { at: 'missing' };
  }
  let script = knowing.scriptId ? scripts.findIndex((s) => s.id === knowing.scriptId) : -1;
  if (script < 0 && knowing.script) script = scripts.findIndex((s) => s.title === knowing.script);
  if (script < 0 && !knowing.scriptId && !knowing.script) script = 0;
  if (script < 0) return { at: 'missing' };
  const scenes = scripts[script].scenes;
  if (!inScene || !scenes) return { at: 'script', script, scene: null };
  // The scene's own id, or, where a format lost it, the only scene that still reads the same.
  let scene = knowing.sceneUid ? scenes.findIndex((s) => s.uid === knowing.sceneUid) : -1;
  if (scene < 0) {
    const alike = scenes.map((s, i) => ({ s, i })).filter(({ s }) => s.heading === knowing.heading);
    const match = alike.length === 1 ? alike[0] : alike.find(({ s }) => s.number === knowing.number);
    scene = match ? match.i : -1;
  }
  return scene < 0 ? { at: 'missing' } : { at: 'script', script, scene };
}

export interface SpokenAt { script: number; scene: number }

/** The first scene in which the character's dialogue names the entry. */
export function firstSpokenOf(entry: BibleEntry, character: string, scripts: readonly KnowledgeScript[]): SpokenAt | null {
  const names = nameMatcher(entry.name);
  for (const [script, { scenes }] of scripts.entries()) {
    const scene = (scenes ?? []).findIndex((s) => s.speech.get(character)?.some(names));
    if (scene >= 0) return { script, scene };
  }
  return null;
}

/** Whether a line comes before the character learns the entry. A line in the same scene does not. */
export function isTooSoon(spoken: SpokenAt | null, learned: LearnedAt): boolean {
  if (!spoken || learned.at !== 'script') return false;
  if (spoken.script !== learned.script) return spoken.script < learned.script;
  return learned.scene !== null && spoken.scene < learned.scene;
}

/** "Episode 2 · 14 INT. LAB - DAY", the title left out where there is only one script. */
export function placeLabel(scripts: readonly KnowledgeScript[], script: number, scene: number | null): string {
  const { title, scenes } = scripts[script];
  const at = scene === null ? undefined : scenes?.[scene];
  const line = at ? `${at.number} ${at.heading}` : '';
  return [scripts.length > 1 || !line ? title : '', line].filter(Boolean).join(' · ');
}

/** Where a record points, as last seen when it cannot be found. */
export function learnedLabel(knowing: SceneRef | Knowing, scripts: readonly KnowledgeScript[]): string {
  const learned = learnedAt(knowing, scripts);
  if (learned.at === 'start') return t('story:storyBible.knows.start');
  const seen = [knowing.script, [knowing.number, knowing.heading].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  if (learned.at === 'missing') return t('story:storyBible.knows.missing', { place: seen });
  // A script whose scenes were not read shows the scene as it was last seen.
  if (learned.scene === null && knowing.heading) return seen;
  return placeLabel(scripts, learned.script, learned.scene);
}

/** Entries and the scripts they are read against: all of a series' for a shared entry, its own for a script's. */
export interface KnowledgeGroup {
  entries: BibleEntry[];
  scripts: KnowledgeScript[];
  /** Said before every place, where the rows of several scripts share one table. */
  label?: string;
}

/**
 * Who learns each entry and where, who speaks of it before then, and who
 * speaks of it without being listed as knowing it. Only entries somebody is
 * listed for: the rest keep no secret.
 */
export function knowledgeReport(groups: readonly KnowledgeGroup[]): ReportTable {
  const rows: string[][] = [];
  let toCheck = 0;
  let entries = 0;
  for (const { entries: list, scripts, label } of groups) {
    const inScript = (place: string) => (label && place ? `${label} · ${place}` : place);
    for (const entry of list) {
      if (!entry.knownBy?.length) continue;
      entries++;
      const name = entry.name || t('story:storyBible.untitled');
      const kind = t(`story:storyBible.kinds.${entry.kind}`);
      const row = (character: string, learned: string, spoken: SpokenAt | null, check: string) => {
        if (check) toCheck++;
        rows.push([name, kind, character, inScript(learned), inScript(spoken ? placeLabel(scripts, spoken.script, spoken.scene) : ''), check]);
      };
      for (const knowing of entry.knownBy) {
        const spoken = firstSpokenOf(entry, knowing.character, scripts);
        const learned = learnedAt(knowing, scripts);
        row(knowing.character, learnedLabel(knowing, scripts), spoken,
          isTooSoon(spoken, learned) ? t('story:storyBible.knows.tooSoon')
            : learned.at === 'missing' ? t('story:storyBible.knows.gone') : '');
      }
      const listed = new Set(entry.knownBy.map((k) => k.character));
      const speakers = new Set(scripts.flatMap((s) => (s.scenes ?? []).flatMap((scene) => [...scene.speech.keys()])));
      for (const character of speakers) {
        if (listed.has(character)) continue;
        const spoken = firstSpokenOf(entry, character, scripts);
        if (spoken) row(character, '', spoken, t('story:storyBible.knows.notListed'));
      }
    }
  }
  return {
    title: t('story:storyBible.report.label'),
    summary: t('story:storyBible.report.summary', { entries, toCheck }),
    columns: [
      t('story:storyBible.add'), t('story:storyBible.kind'), t('messages:reports.characters.columns.character'),
      t('story:storyBible.report.learns'), t('story:storyBible.report.speaks'), t('story:storyBible.report.check'),
    ],
    rows,
  };
}
