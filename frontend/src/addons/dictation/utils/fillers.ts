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

/**
 * Words that run straight on into the next one, so a comma after them only
 * marked the pause: "the, uh, door". After any other word one comma stays:
 * "No, um, I won't". "Character" and "new" begin voice commands.
 */
const RUNS_ON: Record<string, string> = {
  en: 'a an the my your his their our its i he she we they i\'m he\'s she\'s we\'re they\'re and or but if because to of at for with from into is are was were very new character',
  de: 'der die ein eine einen einem einer mein meine ich er wir und oder aber wenn dass mit von für im am ist',
  fr: 'le la les un une des du de mon ma mes son sa ses je tu il elle on ils elles et ou mais si que à dans avec pour est',
  es: 'el la los las un una unos unas mi su yo él ella y o pero si que de del a al en con por para es',
  it: 'il lo la gli le un uno una io lui lei e o ma se che di del della a al in con per è',
  pt: 'o a os as um uma eu ele ela e ou mas se que de do da em na com por para é',
  pl: 'i w z do na o że ale ona on ja',
};

/** Yes, no and trouble: "uh-huh", "uh uh", "uh oh", "um hmm". */
const ANSWERS = '(?:uh+|um+)[\\s-]+(?:huh|uh+|oh|hm+|hum)';
const EDGE = '[\\p{L}\\p{M}\\p{N}\'’-]';
const AFTER_EDGE = new RegExp(`${EDGE}$`, 'u');
const SENTENCE_START = /(?:^|[.!?…。！？:"“”«»„¿¡])\s*$/u;

/** `keep` holds names the script uses, which stay even when they look like a filler. */
export function removeFillers(text: string, language: string, keep: readonly string[] = []): { text: string; removed: string[] } {
  const code = language.slice(0, 2).toLowerCase();
  const fillers = FILLERS[code];
  if (!fillers) return { text, removed: [] };
  const names = new Set(keep.flatMap((name) => name.toLowerCase().split(/[^\p{L}\p{M}]+/u)));
  const runsOn = new Set((RUNS_ON[code] ?? '').split(' '));
  // No lookbehind for the start of the word: Safari before 16.4 cannot read one.
  const pattern = new RegExp(`(?:(?<answer>${ANSWERS})|${fillers})(?!${EDGE})`, 'giu');
  const removed: string[] = [];
  let out = text;
  for (let match = pattern.exec(out); match; match = pattern.exec(out)) {
    const found = match[0];
    const before = out.slice(0, match.index);
    if (AFTER_EDGE.test(before)) {
      pattern.lastIndex = match.index + 1;
      continue;
    }
    const after = out.slice(match.index + found.length);
    if (match.groups?.answer || !isFiller(found, before, after, names)) continue;
    removed.push(found.toLowerCase());
    const start = close(before, after, /^\p{Lu}/u.test(found), runsOn);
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

/** Join what was around a filler. Of the commas that set it off, one stays where the sentence may need it. */
function close(before: string, after: string, capital: boolean, runsOn: ReadonlySet<string>): { text: string; at: number } {
  const opensSentence = SENTENCE_START.test(before);
  let head = before;
  let tail = after;
  if (opensSentence) {
    tail = tail.replace(/^\s*(?:[,.…、。]|[-–—])*\s*/u, '');
    // "Um, she runs." opens with a capital again; "iPhone" keeps its own.
    if (capital) tail = tail.replace(/^\p{Ll}[\p{Ll}'’]*(?![\p{L}])/u, (word) => word[0].toUpperCase() + word.slice(1));
  } else if (/[-–—]\s*$/.test(head)) {
    tail = tail.replace(/^\s*[-–—,]?\s*/, '');
  } else if (/^\s*(?:[.…。;:–—]|$)/.test(tail)) {
    head = head.replace(/[\s,、]+$/, '');
    if (!/^\s*[–—]/.test(tail)) tail = tail.trimStart();
  } else {
    const comma = /[,、](?=\s*$)/.exec(head)?.[0] ?? /^\s*([,、])/.exec(tail)?.[1];
    if (comma) {
      head = head.replace(/[\s,、]+$/, '');
      const word = /[\p{L}\p{M}'’]+$/u.exec(head)?.[0].toLowerCase().replace('’', "'") ?? '';
      head += runsOn.has(word) ? ' ' : comma === '、' ? comma : `${comma} `;
      tail = tail.replace(/^\s*[,、]?\s*/, '');
    } else if (/\s$/.test(head)) tail = tail.trimStart();
  }
  return { text: head + tail, at: head.length };
}
