import type { Node } from '@tiptap/pm/model';
import { docJSON } from '../hooks/useEditorTransactions';
import { computeSceneTiming, type SceneTiming, type TimingOptions } from './scriptTiming';

/** The editor lists every heading. Only nonblank top-level headings receive a runtime. */
export function sceneHeadingTimings(doc: Node, opts?: TimingOptions): Array<SceneTiming | undefined> {
  const timed = computeSceneTiming(docJSON(doc), opts).scenes;
  const rows: Array<SceneTiming | undefined> = [];
  let index = 0;
  doc.descendants((node, _pos, parent) => {
    if (node.type.name === 'sceneHeading') {
      rows.push(parent === doc && node.textContent.trim() ? timed[index++] : undefined);
    }
    return !node.isTextblock;
  });
  return rows;
}
