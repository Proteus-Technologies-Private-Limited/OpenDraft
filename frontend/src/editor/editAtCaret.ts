import type { Transaction } from '@tiptap/pm/state';
import { AttrStep } from '@tiptap/pm/transform';

/**
 * Whether `tr` is the writer working at the caret: it moved the caret, asked
 * for it to be scrolled to, or changed the element it is in.
 *
 * An edit can also be made from anywhere on screen while the caret is pages
 * away — the arrows that switch versions of a line, for one. The view follows
 * the caret only for the first kind; following it for the second takes the
 * writer away from what they just clicked.
 */
export function editsAtCaret(tr: Transaction): boolean {
  if (tr.selectionSet || tr.scrolledIntoView) return true;
  const { $head } = tr.selection;
  if ($head.depth === 0) return tr.docChanged;
  const start = $head.before();
  const end = $head.after();
  // An attribute set by a plugin, such as a scene number after an edit
  // elsewhere, is not the writer's own change.
  const byWriter = !tr.getMeta('appendedTransaction');
  return tr.steps.some((step, i) => {
    const rest = tr.mapping.slice(i + 1);
    // Setting an attribute, such as Start on New Page, moves no text, so its
    // map is empty. Any element around the caret counts.
    if (step instanceof AttrStep) {
      const pos = rest.map(step.pos);
      const node = tr.doc.nodeAt(pos);
      return byWriter && !!node && pos < $head.pos && $head.pos < pos + node.nodeSize;
    }
    let touched = false;
    tr.mapping.maps[i].forEach((_oldFrom, _oldTo, from, to) => {
      if (rest.map(from, -1) < end && rest.map(to, 1) > start) touched = true;
    });
    return touched;
  });
}
