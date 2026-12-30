/**
 * Finding the writer's name in a script that has to go out without it: the
 * Submission Package's anonymous read and Export PDF's blind copy.
 *
 * A name is matched as a whole word, whatever its case, accents' encoding or
 * apostrophes, so a writer called Ann is not found in "Annual".
 */
export interface Writer {
  /** As the title page credits them: one name, or several ("Jane Doe & Sam Roe"). */
  author: string;
  /** Their contact details, a line each. */
  contact: string;
}

/** What stands between two names in a credit. */
const BETWEEN_WRITERS = /\s*[,;&+/\n]\s*/;
/** The same as a word, but only between full names: "Ortega y Gasset" is one writer. */
const WORD_BETWEEN_WRITERS = /(\S\s+\S+)\s+(?:and|with|y|et|und|e)\s+(?=\S+\s+\S)/giu;
/** A credit typed in with the name: "Written by", "Screenplay by". */
const CREDIT = /^(?:[\p{L}' ]+ )?by(?: |$)/iu;
/** The source of the story, credited beside the writer. */
const SOURCE = /^(?:based|adapted) (?:on|from)\b/i;
/** What follows a surname without being one. */
const SUFFIX = /^(?:jr|sr|ii|iii|iv|md|phd)\.?$/i;
/** Writing systems that put no spaces between words, where a name has no edge to look for. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

const plain = (text: string) => text.normalize('NFC').replace(/[\u2018\u2019\u02bc]/g, "'").replace(/\s+/g, ' ');

/** Too short to look for: an initial would be found everywhere. Two characters are a whole name in Chinese. */
const longEnough = (name: string) => name.length > 2 || (name.length === 2 && UNSPACED.test(name));

/** Each writer in a credit, on their own. */
export function writersIn(author: string): string[] {
  return author.replace(WORD_BETWEEN_WRITERS, '$1\n').split(BETWEEN_WRITERS)
    .map((name) => plain(name.trim()))
    .filter((name) => !SOURCE.test(name) && !SUFFIX.test(name))
    .map((name) => name.replace(CREDIT, ''))
    .filter(longEnough);
}

/** What names the writer: each writer's name, and each line of their contact details. */
export function writerNames({ author, contact }: Writer): string[] {
  const lines = contact.split('\n').map((line) => plain(line.trim())).filter(longEnough);
  return [...new Set([...writersIn(author), ...lines])];
}

/** An email address, a web address, or a line with a number in it, such as a phone number or a street address. */
const REACHES_WRITER = /@|\bwww\.|:\/\/|\d.*\d.*\d/;

/**
 * What to look for in the story itself: the names, and the contact lines that
 * could only be the writer's. A line like "London" is left out, or every scene
 * set there would be taken for them.
 */
export function namesInStory(writer: Writer): string[] {
  const names = new Set(writersIn(writer.author));
  return writerNames(writer).filter((name) => names.has(name) || REACHES_WRITER.test(name));
}

/** A test for whether a text holds one of `names`, for looking through many lines. */
export function nameFinder(names: readonly string[]): (text: string) => boolean {
  // No lookbehind: the oldest Safari the app runs in cannot read it.
  const patterns = names.map((name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(UNSPACED.test(name) ? escaped : `(?:^|[^\\p{L}\\p{M}\\p{N}])${escaped}(?![\\p{L}\\p{M}\\p{N}])`, 'iu');
  });
  return (text) => {
    if (patterns.length === 0 || !text) return false;
    const line = plain(text);
    return patterns.some((pattern) => pattern.test(line));
  };
}

/** Whether `text` holds one of `names`. */
export const namesWriter = (text: string, names: readonly string[]): boolean => nameFinder(names)(text);

/** What a running head or a file name puts between its parts: "Doe / TITLE / 3", "Title - Jane Doe". */
const BETWEEN_PARTS = /(\s+[-\u2013\u2014\u2022\u00b7]\s+|\s*[/|]\s*)/;

const pageFields = (text: string) => (text.match(/\{[\w-]*page[\w-]*\}/gi) ?? []).join(' ');

/** `text` without the parts that hold one of `names`; a part's page number stays. */
export function withoutWriter(text: string, names: readonly string[]): string {
  if (!namesWriter(text, names)) return text;
  // A web address has the separators in it, and cannot be taken apart.
  if (namesWriter(text, names.filter((name) => BETWEEN_PARTS.test(name)))) return pageFields(text);
  const pieces = text.split(BETWEEN_PARTS);
  let out = '';
  for (let i = 0; i < pieces.length; i += 2) {
    const part = namesWriter(pieces[i], names) ? pageFields(pieces[i]) : pieces[i];
    if (part.trim()) out += (out ? pieces[i - 1] : '') + part;
  }
  return out;
}

/** A header or footer slot without the writer. A running head often has the surname alone. */
export function bandWithoutWriter(text: string, writer: Writer): string {
  const surnames = writersIn(writer.author)
    .map((name) => name.split(' ').filter((word) => !SUFFIX.test(word)).pop() ?? '')
    .filter(longEnough);
  return withoutWriter(text, [...writerNames(writer), ...surnames]);
}
