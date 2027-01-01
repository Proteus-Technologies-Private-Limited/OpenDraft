/** Shared by character-sensitive features, including legacy WebViews. */
export const graphemeSegmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

/** Use the runtime's grapheme boundaries, or preserve Unicode code points. */
export function takeCharacters(text: string, limit: number): string {
  if (limit <= 0) return '';
  if (!graphemeSegmenter) return Array.from(text).slice(0, limit).join('');
  let end = 0, count = 0;
  for (const { segment, index } of graphemeSegmenter.segment(text)) {
    end = index + segment.length;
    if (++count === limit) break;
  }
  return text.slice(0, end);
}

/** Writing that puts no spaces between its words: Chinese, Japanese, Thai, Lao, Khmer and Burmese. */
const UNSPACED = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]+/gu;
let wordSegmenter: Intl.Segmenter | null | undefined;

/**
 * The words of a text: by its spaces, and inside writing without them by the
 * runtime's dictionary. Where that is missing (legacy WebViews) each character
 * there stands for a word, which still tells a long sentence from a short one.
 */
export function splitWords(text: string): string[] {
  // Made on first use: most manuscripts never need its dictionaries.
  wordSegmenter ??= typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
  const segmenter = wordSegmenter;
  return text
    .replace(UNSPACED, (run) => ` ${(segmenter
      ? [...segmenter.segment(run)].filter((s) => s.isWordLike).map((s) => s.segment) : Array.from(run)).join(' ')} `)
    .split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
}

export const isUnspaced = (text: string) => text.search(UNSPACED) >= 0;
