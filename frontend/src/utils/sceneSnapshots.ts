/** A script's scenes as the shooting schedule is planned by them (utils/scheduleBaseline). */
import type { JSONContent } from '@tiptap/react';
import { needsOf } from './departmentBreakdown';
import { jsonBlockText, singleLine } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { COMMON_LINE, type SceneSnapshot, type SnapshotItem } from './scheduleBaseline';
import { collectReportScenes, scheduleScenes, type ReportInput } from './scriptReports';
import { activeTimingOptions } from './scriptTiming';
import { useEditorStore } from '../stores/editorStore';

/** FNV-1a of a line without its case and spacing, in base 36. */
function lineHash(text: string): string {
  const plain = text.replace(/\s+/g, ' ').trim().toLowerCase();
  if (!plain) return '';
  let hash = 0x811c9dc5;
  for (let i = 0; i < plain.length; i++) hash = Math.imul(hash ^ plain.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}

/** The hashes of a node's lines, a dual dialogue's speeches each on their own. */
function hashesOf(node: JSONContent): string[] {
  const type = node.type || '';
  if (type === 'dualDialogue' || type === 'dualDialogueColumn') return (node.content ?? []).flatMap(hashesOf);
  if (type === 'character' || type === 'titlePage' || isNonPrintingType(type)) return [];
  const hash = lineHash(singleLine(jsonBlockText(node)));
  if (!hash) return [];
  return [type === 'transition' || type === 'parenthetical' ? COMMON_LINE + hash : hash];
}

/** The script's scenes as they read now. */
export function sceneSnapshots(input: ReportInput): SceneSnapshot[] {
  const nodes = input.doc.content ?? [];
  const items = new Map<number, SnapshotItem[]>();
  for (const { categoryId, category, item, scene } of needsOf(input)) {
    const list = items.get(scene.index) ?? [];
    const same = (i: SnapshotItem) => i.categoryId === categoryId && i.item.toUpperCase() === item.toUpperCase();
    if (!list.some(same)) items.set(scene.index, [...list, { categoryId, category, item }]);
  }
  const scenes = scheduleScenes(input);
  return collectReportScenes(input.doc, input.timing).map((scene, i, all): SceneSnapshot => {
    const own = nodes[scene.nodeIndex]?.attrs?.sceneNumber;
    return {
      uid: scene.uid, number: scene.number,
      ...(own != null && String(own).trim() ? { numbered: true as const } : {}),
      heading: scene.heading, eighths: scene.eighths, cast: scenes[i].cast, items: items.get(i) ?? [],
      lines: nodes.slice(scene.nodeIndex + 1, all[i + 1]?.nodeIndex).flatMap(hashesOf).join(' '),
      ...(scenes[i].omitted ? { omitted: true as const } : {}),
    };
  });
}

/** The open script's scenes, from `doc` and what the editor's store holds with it. */
export function openScriptSnapshots(doc: JSONContent): SceneSnapshot[] {
  const { characterProfiles, tags, tagCategories, pageLayout } = useEditorStore.getState();
  return sceneSnapshots({ doc, characterProfiles, tags, tagCategories, timing: activeTimingOptions(pageLayout) });
}
