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
    return new RegExp(UNSPACED.test(name) ? escaped(name) : `(?:^|[^\\p{L}\\p{M}\\p{N}])${escaped(name)}(?![\\p{L}\\p{M}\\p{N}])`, 'iu');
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
/** {title}, {page} and the other fields a header can print. */
const FIELD = /\{[\w-]+\}/g;

const escaped = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const bare = (text: string) => plain(text.replace(FIELD, ' ')).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
const sameText = (a: string, b: string) => bare(a).toLowerCase() === bare(b).toLowerCase();

/** `text` in its parts, each changed by `change`; one left empty goes, with the separator before it. */
function changeParts(text: string, change: (part: string) => string): string {
  const pieces = text.split(BETWEEN_PARTS);
  let out = '';
  for (let i = 0; i < pieces.length; i += 2) {
    const part = change(pieces[i]);
    if (part.trim()) out += (out ? pieces[i - 1] : '') + part;
  }
  return out;
}

/** The names that can only be the writer's, wherever they stand: full names, and what reaches them. */
const sureNames = (writer: Writer) => namesInStory(writer)
  .filter((name) => name.includes(' ') || UNSPACED.test(name) || REACHES_WRITER.test(name));

/**
 * Whether a line is one of the writer's contact lines and nothing else.
 * "London" may be their address; "London Calling" is not.
 */
export const isContactLine = (text: string, writer: Writer): boolean =>
  !!bare(text) && writer.contact.split('\n').some((line) => sameText(line, text));

/** Whether a part of a running head is only a surname, or a writer's single name: "Doe", "J. Doe", "by Ng". */
function isSurname(text: string, writer: Writer): boolean {
  const part = bare(text);
  return writersIn(writer.author).some((name) => {
    const surname = name.split(' ').filter((word) => !SUFFIX.test(word)).pop() ?? '';
    return surname.length > 1
      && new RegExp(`^(?:by )?(?:(?:mr|mrs|ms|mx|dr)\\.? )?(?:\\p{L}\\. ?|\\p{L} )*${escaped(surname)}(?:'s)?$`, 'iu').test(part);
  });
}

/** `text` with each of `names` taken out, and the "by" before it. */
function takeOut(text: string, names: readonly string[]): string {
  let out = plain(text);
  for (const name of [...names].sort((a, b) => b.length - a.length)) {
    const pattern = UNSPACED.test(name)
      ? new RegExp(`()${escaped(name)}`, 'giu')
      : new RegExp(`(^|[^\\p{L}\\p{M}\\p{N}])(?:(?:(?:written|screenplay|teleplay|story) )?by )?${escaped(name)}(?:'s)?(?:,? (?:jr|sr|ii|iii|iv)\\b\\.?)?(?![\\p{L}\\p{M}\\p{N}])`, 'giu');
    // Twice: two names side by side share the space between them.
    out = out.replace(pattern, '$1').replace(pattern, '$1');
  }
  return out;
}

/** A header part once names have come out of it: no loose "and" or "()", and nothing at all when only fields or numbers are left. */
function tidy(part: string): string {
  const out = part.replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ')
    .replace(/^[\s,;:&+]+|[\s,;:&+]+$/g, '').replace(/^(?:and|with) | (?:and|with|by)$/gi, '').trim();
  return /\p{L}/u.test(out.replace(FIELD, '').replace(/^(?:and|with|by)$/i, '')) ? out : (out.match(FIELD) ?? []).join(' ');
}

/**
 * A header or footer slot without the writer. Only the name goes: "{title} by
 * Jane Doe" keeps its title. A word that may mean something else, such as a
 * surname or the city in their address, goes only as a part of its own:
 * "King / {page}", but not "KING OF THE HILL".
 */
export function bandWithoutWriter(text: string, writer: Writer): string {
  const names = sureNames(writer);
  // A web address has the separators in it, so it goes before the parts are told apart.
  const inOne = names.filter((name) => BETWEEN_PARTS.test(name));
  const whole = namesWriter(text, inOne) ? tidy(takeOut(text, inOne)) : text;
  return changeParts(whole, (part) => {
    const left = namesWriter(part, names) ? tidy(takeOut(part, names)) : part;
    return isSurname(left, writer) || isContactLine(left, writer) ? (left.match(FIELD) ?? []).join(' ') : left;
  });
}

/**
 * Whether taking the writer out of a band changed its words. Taking a band
 * apart can also drop a separator with nothing beside it, which names nobody.
 */
export function bandNamesWriter(text: string, without: string): boolean {
  const words = (band: string) => band.replace(/[^\p{L}\p{N}]+/gu, '');
  return words(text) !== words(without);
}

/**
 * A script's title without the writer's credit: "Harbour - Jane Doe" and
 * "Harbour by Jane Doe" give "Harbour". A name inside the title stays, since
 * without it the title would be another one: namesWriter says if one is left.
 */
export function titleWithoutWriter(title: string, writer: Writer): string {
  const names = new Set(writersIn(writer.author).map((name) => name.toLowerCase()));
  const reach = writerNames(writer).filter((name) => REACHES_WRITER.test(name));
  const onlyWriters = (text: string) => {
    const found = writersIn(text);
    return found.length > 0 && found.every((name) => names.has(name.toLowerCase()));
  };
  return changeParts(title, (part) => {
    // Before the whole part: "Harbour by Jane Doe" would otherwise read as a credit.
    const credit = /^(.*\S)\s+by\s+(.+)$/i.exec(part);
    if (credit && onlyWriters(credit[2])) return credit[1].replace(/(?:^|\s+)(?:written|screenplay|teleplay|story)$/i, '');
    return onlyWriters(part) || reach.some((line) => sameText(line, part)) ? '' : part;
  }).trim();
}
