/**
 * Leaving out the sounds people make while they think ("um", "uh").
 *
 * Only sounds that are not words in the language spoken are listed, so nothing
 * the writer meant can go: "um" is a word in German and Portuguese, "er" is one
 * in German, and "like", "you know", "hmm" and "ah" can all be real dialogue.
 */
const FILLERS: Record<string, string> = {
  en: 'u+m+|u+h+m*|er|er+m+',
  de: 'ä+h+m*|ö+h+m*',
  fr: 'e+u+h+|heu+',
  es: 'e+h*m+',
  it: 'e+h+m+|u+h+m+',
  pt: 'ã+h+|a+h+n+',
  pl: 'y{2,}|e{2,}',
  ja: 'え[えー]+っ?と[おー]*|えっと[おー]*|あの[おー]+',
};

/** Yes, no and trouble: "uh-huh", "uh uh", "uh oh", "um hmm". */
const ANSWERS = '(?:uh+|um+)[\\s-]+(?:huh|uh+|oh|hm+|hum)';
const EDGE = '[\\p{L}\\p{M}\\p{N}\'’-]';
const SENTENCE_START = /(?:^|[.!?…。！？:"“”«»„¿¡])\s*$/u;

/** `keep` holds names the script uses, which stay even when they look like a filler. */
export function removeFillers(text: string, language: string, keep: readonly string[] = []): { text: string; removed: string[] } {
  const fillers = FILLERS[language.slice(0, 2).toLowerCase()];
  if (!fillers) return { text, removed: [] };
  const names = new Set(keep.flatMap((name) => name.toLowerCase().split(/[^\p{L}\p{M}]+/u)));
  const pattern = new RegExp(`(?<!${EDGE})(?:(?<answer>${ANSWERS})|${fillers})(?!${EDGE})`, 'giu');
  const removed: string[] = [];
  let out = text;
  for (let match = pattern.exec(out); match; match = pattern.exec(out)) {
    const found = match[0];
    const before = out.slice(0, match.index);
    const after = out.slice(match.index + found.length);
    if (match.groups?.answer || !isFiller(found, before, after, names)) continue;
    removed.push(found.toLowerCase());
    const start = close(before, after, /^\p{Lu}/u.test(found));
    out = start.text;
    pattern.lastIndex = start.at;
  }
  // A phrase that is nothing else was said on purpose.
  return /[\p{L}\p{N}]/u.test(out) ? { text: out, removed } : { text, removed: [] };
}

function isFiller(found: string, before: string, after: string, names: ReadonlySet<string>): boolean {
  if (names.has(found.toLowerCase())) return false;
  // "Um?" is a line of its own, and "um" in quotation marks is being talked about.
  if (/^\s*[?!？！]/.test(after) || (/["“«„]$/.test(before) && /^[.,]?["”»“]/.test(after))) return false;
  // "The ER" is a place, and "Mr. Um" a person.
  if (/^\p{Lu}{2}/u.test(found)) return false;
  return !/^\p{Lu}/u.test(found) || (SENTENCE_START.test(before) && !/\b(?:Dr|Mrs?|Ms|Prof|St)\.\s*$/.test(before));
}

/** Join what was around a filler, dropping the punctuation that only set it off. */
function close(before: string, after: string, capital: boolean): { text: string; at: number } {
  const opensSentence = SENTENCE_START.test(before);
  let head = before;
  let tail = after;
  if (opensSentence) {
    tail = tail.replace(/^\s*(?:[,.…、。]|[-–—])*\s*/u, '');
    // "Um, she runs." opens with a capital again; "iPhone" keeps its own.
    if (capital) tail = tail.replace(/^\p{Ll}[\p{Ll}'’]*(?![\p{L}])/u, (word) => word[0].toUpperCase() + word.slice(1));
  } else if (/^\s*[,、]/.test(tail)) {
    head = head.replace(/[\s,、]+$/, (gap) => (/\s/.test(gap) ? ' ' : ''));
    tail = tail.replace(/^\s*[,、]\s*/, '');
  } else if (/^\s*[.…。;:]/.test(tail) || !tail.trim()) {
    head = head.replace(/[\s,、]+$/, '');
    tail = tail.trimStart();
  } else if (/[-–—]\s*$/.test(head)) {
    tail = tail.replace(/^\s*[-–—]\s*/, '');
  } else if (/\s$/.test(head)) tail = tail.trimStart();
  return { text: head + tail, at: head.length };
}
