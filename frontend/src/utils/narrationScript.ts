/**
 * File → Export → Book → Audiobook Narration Script: a Manuscript-format script
 * set out for whoever records it.
 *
 * Shops take an audiobook as one recording for each chapter, with opening and
 * closing credits of their own, so each of those starts a new page here with
 * its number and length. In front is what a narrator asks an author for: how
 * to say the names, and who the characters are.
 *
 * Whatever is not to be read aloud stands in [square brackets]. The result is a
 * document in the Manuscript elements, so the PDF and Word exporters print it
 * like any other script.
 */
import type { JSONContent } from '@tiptap/core';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { profilePronunciations } from '../services/tts/pronunciations';
import { pronunciationPattern } from '../services/tts/script';
import { MANUSCRIPT_SCENE_BREAK } from '../stores/templates/manuscriptTemplate';
import type { CharacterProfile } from '../stores/editorStore';
import type { LocationEntry } from '../services/api';
import { formatMinutes } from './authorshipRecord';
import type { BookFacts } from './bookDetails';
import type { BookMetadata } from './bookMetadata';
import { runsText, type Book, type BookBlock, type BookMatter } from './bookModel';
import { otherNames, writtenForm } from './dubbingPack';
import type { Run } from './nodeText';
import { plainText } from './scriptReports';
import { blankLine, generalLine } from './storyExport';
import { countWords } from './writingGoals';

/** The script's document-data key for credits the writer has reworded. */
export const NARRATION_KEY = 'opendraft.narration';

/** ACX's estimate for finished audio: 9,300 words an hour. */
const WORDS_A_MINUTE = 155;
/** The longest single recording Audible takes. */
const MAX_MINUTES = 120;

export interface Credits { opening: string; closing: string }

/** Credits kept in the script; a missing one follows the book's details. */
export function normalizeCredits(raw: unknown): Partial<Credits> {
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    ...(typeof saved.opening === 'string' ? { opening: saved.opening } : {}),
    ...(typeof saved.closing === 'string' ? { closing: saved.closing } : {}),
  };
}

/** How the credits say who reads: a voice that is not a person is said to be one. */
function spokenNarrator(narration: BookFacts['narration']): string {
  if (!narration) return '';
  const { by, name } = narration;
  if (by === 'ai') return name ? t('tools:narration.credits.ai', { name }) : t('tools:narration.credits.aiUnnamed');
  if (!name) return '';
  return t(`tools:narration.credits.${by}`, { name });
}

/** The credits shops ask for: title, author and narrator at both ends, and a clear end. */
export function defaultCredits({ title, author, facts }: BookMetadata, book: Book): Credits {
  const people = [author && t('tools:narration.credits.author', { author }), spokenNarrator(facts.narration)];
  const last = book.sections[book.sections.length - 1]?.blocks ?? [];
  // A book that closes with THE END has already said so.
  const ended = last[last.length - 1]?.kind === 'closing';
  // A title that ends in its own ? or ! (in any script) takes no full stop after it.
  const lines = (parts: string[]) => parts.filter(Boolean).map((line) => line.replace(/([.?!…。？！।۔؟])[.。।۔]$/u, '$1')).join('\n');
  return {
    opening: lines([t('tools:narration.credits.title', { title }), ...people]),
    closing: lines([t('tools:narration.credits.listening', { title }), ...people, ended ? '' : t('tools:narration.credits.end')]),
  };
}

export interface Recording {
  /** What it is, for a recording that opens with nothing read aloud. */
  label: string;
  /** Read aloud first: the part and the chapter. */
  heading: string[];
  blocks: BookBlock[];
  words: number;
  minutes: number;
  /** Longer than shops take in one recording. */
  long: boolean;
}

const recording = (label: string, heading: string[], blocks: BookBlock[]): Recording => {
  const words = countWords([...heading, ...blocks.map(blockText)].join('\n'));
  const minutes = words / WORDS_A_MINUTE;
  return { label, heading, blocks, words, minutes, long: minutes > MAX_MINUTES };
};

const blockText = (b: BookBlock) => (b.kind === 'paragraph' ? runsText(b.runs) : b.kind === 'closing' ? b.text : '');
const plainRun = (text: string): Run => ({ text, bold: false, italic: false, underline: false, strike: false, isBreak: false });
const typed = (text: string): BookBlock[] => text.split('\n').map((l) => l.trim()).filter(Boolean)
  .map((l) => ({ kind: 'paragraph', runs: [plainRun(l)] }));

/** What is recorded, in order. A part is announced at the start of its first chapter. */
export function recordings(book: Book, credits: Credits, matter: Partial<BookMatter> | null): Recording[] {
  const out: Recording[] = [];
  const add = (label: string, text: string, heading: string[] = []) => {
    const blocks = typed(text);
    if (blocks.length) out.push(recording(label, heading, blocks));
  };
  add(t('tools:narration.opening'), credits.opening);
  add(t('tools:bookExport.dedication'), matter?.dedication ?? '');
  let parts: string[] = [];
  for (const section of book.sections) {
    if (section.kind === 'part') { parts.push(section.title); continue; }
    out.push(recording('', [...parts, section.title].filter(Boolean), section.blocks));
    parts = [];
  }
  if (parts.length) out.push(recording('', parts, []));
  add('', matter?.aboutAuthor ?? '', [t('tools:bookExport.aboutAuthorHeading')]);
  add(t('tools:narration.closing'), credits.closing);
  return out;
}

export interface NarrationChoices {
  pronunciations: boolean;
  /** Names the script uses that nobody has said how to pronounce. */
  unsaid: boolean;
  characters: boolean;
}

export interface NarrationSources {
  characters: readonly CharacterProfile[];
  locations: readonly LocationEntry[];
}

export interface NarrationNames {
  /** Names in the book with a pronunciation, as the book writes them. */
  said: Array<{ name: string; say: string }>;
  unsaid: string[];
  characters: Array<{ name: string; about: string }>;
}

/** The names the recordings hold, from the profiles and from the text. */
export function narrationNames(list: readonly Recording[], { characters, locations }: NarrationSources, language: string | null): NarrationNames {
  const paragraphs = list.flatMap((r) => [...r.heading, ...r.blocks.map(blockText)]).filter(Boolean);
  const text = paragraphs.join('\n');
  // Headings capitalise every word, and the credits name the narrator to themselves.
  const prose = list.filter((r) => !r.label).flatMap((r) => r.blocks.map(blockText)).filter(Boolean);
  /** Those of `names` that are in the book, by their lower-case form. */
  const present = (names: string[]) => {
    const found = new Set<string>();
    // The pattern finds names, longest first; what is said for them does not matter here.
    const re = pronunciationPattern(names.map((name) => ({ name, say: name })))?.re;
    if (re) for (const m of text.matchAll(re)) found.add(m[2].toLowerCase().replace(/\s+/g, ' '));
    return (name: string) => found.has(name.trim().toLowerCase().replace(/\s+/g, ' '));
  };
  const profiled = [...characters.map((c) => c.name), ...locations.flatMap((l) => [l.name, ...(l.aliases ?? [])])];
  const inBook = present(profiled);
  const pronunciations = profilePronunciations(characters, locations).filter((p) => inBook(p.name));
  const hasSay = new Set(pronunciations.map((p) => p.name.trim().toUpperCase()));
  // A part of a name counts as known only once the full name is in the book:
  // a profile called SIOBHAN MURPHY in a book that only writes "Siobhan" leaves
  // "Siobhan" to be listed as a name without a pronunciation.
  const known = new Set(profiled.flatMap((name) => {
    const upper = name.toUpperCase();
    return inBook(name) ? [upper, ...upper.split(/\s+/)] : [upper];
  }));
  const unsaid = [
    ...profiled.filter((name) => inBook(name) && !hasSay.has(name.trim().toUpperCase())).map((name) => writtenForm(name, text)),
    ...otherNames(prose, known, language),
  ];
  return {
    said: pronunciations.map((p) => ({ name: writtenForm(p.name, text), say: p.say.trim() })).sort((a, b) => a.name.localeCompare(b.name)),
    unsaid: [...new Set(unsaid)].sort((a, b) => a.localeCompare(b)),
    characters: characters.filter((c) => inBook(c.name)).map((c) => ({
      name: writtenForm(c.name, text),
      about: [c.gender, c.age, c.role, plainText(c.description), plainText(c.speechPattern)].filter(Boolean).join('; '),
    })).filter((c) => c.about),
  };
}

// ── The document ────────────────────────────────────────────────────────────

const aside = (text: string) => `[${text}]`;
const MARKS = ['bold', 'italic', 'underline', 'strike'] as const;

const runNode = (run: Run): JSONContent => {
  if (run.isBreak) return { type: 'hardBreak' };
  const marks = MARKS.filter((m) => run[m]).map((type) => ({ type }));
  return { type: 'text', text: run.text, ...(marks.length ? { marks } : {}) };
};

function blockNode(block: BookBlock): JSONContent {
  if (block.kind === 'sceneBreak') {
    return {
      type: 'customElement', attrs: { customTypeId: MANUSCRIPT_SCENE_BREAK },
      content: [{ type: 'text', text: aside(t('tools:narration.pause')) }],
    };
  }
  if (block.kind === 'closing') return { type: 'endOfAct', content: [{ type: 'text', text: block.text }] };
  return { type: 'action', content: block.runs.filter((r) => r.isBreak || r.text).map(runNode) };
}

const totalMinutes = (list: readonly Recording[]) => list.reduce((sum, r) => sum + r.minutes, 0);
const totalWords = (list: readonly Recording[]) => list.reduce((sum, r) => sum + r.words, 0);

/** "Words: 85,000 · Recordings: 32 · About 9 h 08 min of finished audio" */
export const lengthLine = (list: readonly Recording[]): string => t('tools:narration.length', {
  words: formatNumber(totalWords(list)), recordings: formatNumber(list.length), time: formatMinutes(Math.max(1, totalMinutes(list))),
});

export function narrationDocument(meta: BookMetadata, list: readonly Recording[], names: NarrationNames, choices: NarrationChoices): JSONContent {
  const content: JSONContent[] = [
    generalLine(meta.title, ['bold']),
    generalLine(t('tools:narration.title')),
    ...(meta.author ? [generalLine(t('tools:narration.credits.author', { author: meta.author }))] : []),
    ...(meta.narratorText ? [generalLine(`${t('tools:bookDetails.narratorName')}: ${meta.narratorText}`)] : []),
    generalLine(lengthLine(list), ['italic']),
    blankLine(),
    generalLine(t('tools:narration.bracketsNote')),
  ];
  const part = (heading: string, lines: string[]) => {
    if (lines.length) content.push(blankLine(), generalLine(heading, ['bold']), ...lines.map((l) => generalLine(l)));
  };
  if (choices.pronunciations) part(t('tools:narration.pronunciations'), names.said.map((n) => `${n.name}: ${n.say}`));
  if (choices.unsaid) part(t('tools:narration.unsaid'), names.unsaid.length ? [names.unsaid.join(', ')] : []);
  if (choices.characters) part(t('tools:narration.characters'), names.characters.map((c) => `${c.name}: ${c.about}`));

  const pattern = choices.pronunciations ? pronunciationPattern(names.said) : null;
  list.forEach((r, i) => {
    const heading = r.heading.length ? r.heading : [aside(r.label || t('tools:narration.recording', { number: formatNumber(i + 1) }))];
    content.push(
      { ...generalLine(heading.join('\n')), type: 'sceneHeading', attrs: { startsNewPage: true } },
      generalLine(aside(t('tools:narration.recordingNote', {
        number: formatNumber(i + 1), words: formatNumber(r.words), time: formatMinutes(Math.max(1, r.minutes)),
      })), ['italic']),
    );
    if (pattern) {
      const here = new Map<string, string>();
      for (const m of [...r.heading, ...r.blocks.map(blockText)].join('\n').matchAll(pattern.re)) {
        const say = pattern.say.get(m[2].toLowerCase().replace(/\s+/g, ' '));
        if (say && !here.has(m[2].toLowerCase())) here.set(m[2].toLowerCase(), `${m[2]}: ${say}`);
      }
      if (here.size) content.push(generalLine(aside([...here.values()].join('; ')), ['italic']));
    }
    content.push(...r.blocks.map(blockNode));
  });
  return { type: 'doc', content };
}
