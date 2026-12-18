/**
 * The scene lists behind Edit → Alternates → Scene Versions… and
 * Tools → Production → Omitted Scenes…: which scenes have other versions,
 * and which have been omitted, with their numbers — and the same list as
 * plain text for the clipboard, to paste into an email or a schedule.
 */
import type { Node as PmNode } from '@tiptap/pm/model';
import { sceneVersionCount, sceneVersionIndex } from '../editor/sceneAlternates';

export interface ListedScene {
  /** The heading's position in the document. */
  pos: number;
  /** Its printed number, or its place among the scenes when it has none. */
  number: string;
  heading: string;
  /** Which version shows, from 1, and how many there are. */
  version: number;
  versions: number;
}

function listScenes(doc: PmNode, keep: (heading: PmNode) => boolean): ListedScene[] {
  const out: ListedScene[] = [];
  let index = 0;
  doc.forEach((node, pos) => {
    if (node.type.name !== 'sceneHeading') return;
    index++;
    if (!keep(node)) return;
    const number = node.attrs.sceneNumber;
    out.push({
      pos,
      number: number != null && String(number).trim() ? String(number) : String(index),
      heading: node.textContent.trim(),
      version: sceneVersionIndex(node) + 1,
      versions: sceneVersionCount(node),
    });
  });
  return out;
}

/** The scenes with more than one version. */
export function scenesWithVersions(doc: PmNode): ListedScene[] {
  return listScenes(doc, (heading) => heading.attrs.omitted !== true && sceneVersionCount(heading) > 1);
}

/** The scenes cut by Omit Scene. */
export function omittedScenes(doc: PmNode): ListedScene[] {
  return listScenes(doc, (heading) => heading.attrs.omitted === true);
}

/** One line per scene, tab-separated, so it pastes into a spreadsheet as columns. */
export function sceneListText(rows: ListedScene[], detail?: (row: ListedScene) => string): string {
  return rows.map((row) => [row.number, row.heading, ...(detail ? [detail(row)] : [])].join('\t')).join('\n');
}
