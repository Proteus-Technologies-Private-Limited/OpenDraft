/**
 * The heading levels an exported file gives a script (WCAG 1.3.1, 2.4.6), so
 * a screen reader, Word's Navigation pane or LibreOffice's Navigator can move
 * through it by title, act and scene.
 *
 * Levels run from 1 without a gap, whatever the script holds: the title, then
 * acts, then scenes, each taking the next level down only when there is
 * something above it. A script with no title page and no acts has its scenes
 * at level 1, not at a level 3 under nothing.
 */
import type { JSONContent } from '@tiptap/react';

/** Elements that are headings, from the outermost in. */
const HEADING_TYPES = ['newAct', 'sceneHeading'] as const;

export interface ExportHeadingLevels {
  /** The title's level, when there is a title to mark. */
  title?: number;
  /** Levels by element type, for the elements the script has. */
  elements: Record<string, number>;
}

/**
 * Heading levels for these nodes (1-based, as HTML numbers them; Word's and
 * ODF's outline levels are the same numbers, Word counting from 0 in the file).
 */
export function exportHeadingLevels(nodes: readonly JSONContent[], hasTitle: boolean): ExportHeadingLevels {
  const present = new Set(nodes.map((n) => n.type));
  let next = hasTitle ? 2 : 1;
  const elements: Record<string, number> = {};
  for (const type of HEADING_TYPES) if (present.has(type)) elements[type] = next++;
  return { ...(hasTitle ? { title: 1 } : {}), elements };
}
