/**
 * Who wrote what: the collaborator who typed or pasted each piece of text.
 *
 * In a live collaboration session the text a writer adds carries their name in
 * an `author` attribute on the `textStyle` mark — stamped by the same pass
 * that records revisions (editor/revisionMarks), and for the same reason:
 * every released version knows `textStyle` and drops attributes it does not
 * know, so an older version still opens the script. Outside a session nothing
 * is recorded, and new text sheds any author it would inherit from its
 * neighbours.
 *
 * View → Highlights → Who Wrote What shades each name's text in its own
 * colour. The colour comes from the name, so it is the same on every device.
 */
import type { Node as PMNode } from '@tiptap/pm/model';

export const AUTHOR_ATTR = 'author';

/** See-through, so they read in the light and the dark theme alike. */
const AUTHOR_COLORS = [
  'rgba(255, 193, 7, 0.32)', 'rgba(76, 175, 80, 0.3)', 'rgba(33, 150, 243, 0.28)', 'rgba(233, 30, 99, 0.26)',
  'rgba(255, 87, 34, 0.28)', 'rgba(156, 39, 176, 0.26)', 'rgba(0, 188, 212, 0.3)', 'rgba(121, 85, 72, 0.3)',
] as const;

/** The colour a name's text is shaded in. */
export function authorColor(name: string): string {
  let hash = 0;
  for (const char of name) hash = (Math.imul(hash, 31) + char.codePointAt(0)!) | 0;
  return AUTHOR_COLORS[Math.abs(hash) % AUTHOR_COLORS.length];
}

/** Underline styles, so writers stay apart without colour (WCAG 1.4.1). */
export const AUTHOR_LINES = ['solid', 'dashed', 'dotted', 'double', 'wavy'] as const;

/** The underline style that marks `name`'s text while Who Wrote What is on. */
export function authorLine(name: string): (typeof AUTHOR_LINES)[number] {
  let hash = 7;
  for (const char of name) hash = (Math.imul(hash, 17) + char.codePointAt(0)!) | 0;
  return AUTHOR_LINES[Math.abs(hash) % AUTHOR_LINES.length];
}

/** The name a text node carries, or null. */
export function authorOf(node: PMNode): string | null {
  for (const mark of node.marks) {
    const name = mark.type.name === 'textStyle' ? mark.attrs[AUTHOR_ATTR] : null;
    if (typeof name === 'string' && name) return name;
  }
  return null;
}

/** Everyone whose text is in the document, most text first, with how many characters each wrote. */
export function authorsIn(doc: PMNode): Array<{ name: string; chars: number }> {
  const counts = new Map<string, number>();
  doc.descendants((node) => {
    if (!node.isText) return true;
    const name = authorOf(node);
    if (name) counts.set(name, (counts.get(name) ?? 0) + (node.text?.length ?? 0));
    return false;
  });
  return [...counts].map(([name, chars]) => ({ name, chars })).sort((a, b) => b.chars - a.chars || a.name.localeCompare(b.name));
}
