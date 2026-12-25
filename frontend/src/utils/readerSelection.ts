/**
 * The words a reader has selected on a shared copy (components/ReaderPage).
 * Each paragraph's text sits alone in an element carrying `data-paragraph`.
 */
export interface ReaderSelection { paragraph: number; text: string; start: number }

/** As the server takes it (reader_copy_service.MAX_QUOTED). */
const MAX_QUOTE = 500;

/** The part of `text` from `from` to `to` without the space around it, or null when there is nothing else. */
export function trimmedQuote(text: string, from: number, to: number): { text: string; start: number } | null {
  const part = text.slice(from, to);
  const start = from + part.length - part.trimStart().length;
  // Never half of a surrogate pair, which is not valid text.
  const quote = part.trim().slice(0, MAX_QUOTE).replace(/[\uD800-\uDBFF]$/, '');
  return quote ? { text: quote, start } : null;
}

/**
 * Reports what is selected as it changes. A touch on the bar about a selection
 * can clear that selection before the tap counts as a click, which would take
 * the bar away under the finger, so from a press on the bar until the next
 * press elsewhere the selection stays as last reported.
 */
export function watchReaderSelection(
  paragraphText: (index: number) => string | undefined,
  onChange: (selection: ReaderSelection | null) => void,
): () => void {
  let onBar = false;
  const update = () => { if (!onBar) onChange(readerSelection(paragraphText)); };
  const press = (e: Event) => {
    onBar = e.target instanceof Element && !!e.target.closest('[data-selection-bar]');
    update();
  };
  document.addEventListener('selectionchange', update);
  document.addEventListener('pointerdown', press, true);
  return () => {
    document.removeEventListener('selectionchange', update);
    document.removeEventListener('pointerdown', press, true);
  };
}

/** What is selected now. A selection over several paragraphs counts as far as the end of its first. */
export function readerSelection(paragraphText: (index: number) => string | undefined): ReaderSelection | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const from = range.startContainer;
  const element = (from instanceof Element ? from : from.parentElement)?.closest<HTMLElement>('[data-paragraph]');
  if (!element) return null;
  const paragraph = Number(element.dataset.paragraph);
  const text = paragraphText(paragraph);
  if (text === undefined) return null;
  // Counted in the page's own text: a selection's string has the capitals CSS gives it.
  const offset = (node: Node, at: number) => {
    const before = document.createRange();
    before.selectNodeContents(element);
    before.setEnd(node, at);
    return before.toString().length;
  };
  const end = element.contains(range.endContainer) ? offset(range.endContainer, range.endOffset) : text.length;
  const quote = trimmedQuote(text, offset(from, range.startOffset), end);
  return quote && { paragraph, ...quote };
}
