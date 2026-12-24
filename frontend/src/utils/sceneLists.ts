/**
 * Scene lists read off the script's headings: the scenes that have other
 * versions (Edit → Alternates → Scene Versions…) and the omitted scenes
 * (the Omitted Scenes report).
 */
import type { JSONContent } from '@tiptap/react';
import type { ReportTable } from '../plugins/registry';
import type { ReportInput } from './scriptReports';
import { sceneVersionCount, sceneVersionIndex } from '../editor/sceneAlternates';
import { jsonBlockText } from './nodeText';
import { t } from '../i18n';

export interface ListedScene {
  /** Index of the heading among the document's top-level nodes. */
  nodeIndex: number;
  /** Its printed number, or its place among the scenes when it has none. */
  number: string;
  heading: string;
  /** Which version shows, from 1, and how many there are. */
  version: number;
  versions: number;
  /** The scene before it, if any. */
  previous: ListedScene | null;
}

function listScenes(doc: JSONContent): ListedScene[] {
  const out: ListedScene[] = [];
  (doc.content ?? []).forEach((node, nodeIndex) => {
    if (node.type !== 'sceneHeading') return;
    const number = node.attrs?.sceneNumber;
    out.push({
      nodeIndex,
      number: number != null && String(number).trim() ? String(number) : String(out.length + 1),
      heading: jsonBlockText(node).trim(),
      version: sceneVersionIndex({ attrs: node.attrs ?? {} }) + 1,
      versions: sceneVersionCount({ attrs: node.attrs ?? {} }),
      previous: out[out.length - 1] ?? null,
    });
  });
  return out;
}

const isOmitted = (doc: JSONContent, scene: ListedScene) => doc.content?.[scene.nodeIndex]?.attrs?.omitted === true;

/** The scenes with more than one version. */
export function scenesWithVersions(doc: JSONContent): ListedScene[] {
  return listScenes(doc).filter((scene) => scene.versions > 1 && !isOmitted(doc, scene));
}

/** The scenes cut by Omit Scene. */
export function omittedScenes(doc: JSONContent): ListedScene[] {
  return listScenes(doc).filter((scene) => isOmitted(doc, scene));
}

/** One line per scene, tab-separated, so it pastes into a spreadsheet as columns. */
export function sceneListText(rows: ListedScene[], detail?: (row: ListedScene) => string): string {
  return rows.map((row) => [row.number, row.heading, ...(detail ? [detail(row)] : [])].join('\t')).join('\n');
}

/** Tools → Analytics → Reports → Omitted Scenes: each omitted number and the scene it follows. */
export function omittedScenesReport(input: ReportInput): ReportTable {
  const rows = omittedScenes(input.doc);
  return {
    title: t('messages:reports.omitted.label'),
    summary: t('messages:reports.count.scene', { count: rows.length }),
    columns: [t('messages:reports.omitted.columns.scene'), t('messages:reports.omitted.columns.follows')],
    rows: rows.map((row) => [row.number, row.previous ? `${row.previous.number} ${row.previous.heading}` : '']),
    repeatColumns: 1,
  };
}
