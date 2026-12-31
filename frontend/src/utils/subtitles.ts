/**
 * File → Export → Subtitles (.srt / .vtt).
 *
 * Every spoken line as a timed caption, ready for a subtitle editor or a
 * video timeline. An AV script is timed by its rows' durations; a screenplay
 * by the runtime estimate (utils/scriptTiming), so its captions are a first
 * draft to be synced to the cut.
 *
 * Captions for deaf and hard-of-hearing viewers (SDH) follow the Ofcom
 * subtitling guidance: a speaker is named when the speaker changes, sung lines
 * are marked with a note, and sounds get lines of their own in capitals and
 * square brackets. The sounds come from a radio or podcast script's sound and
 * music cues, an AV script's audio directions, and words written in capitals
 * in a screenplay's action, which is how a screenplay writes a sound.
 */
import type { JSONContent } from '@tiptap/react';
import { t } from '../i18n';
import { extractAvBodies } from './avDocument';
import { avRowNodes } from './avPdfTable';
import { dualColumnsOf } from './dualDialogue';
import { jsonBlockText } from './nodeText';
import { cueName } from './scriptStatistics';
import { elementTimeline, type TimingOptions } from './scriptTiming';

export interface SubtitleCue {
  start: number;
  end: number;
  speaker: string;
  lines: string[];
}

export type SubtitleFormat = 'srt' | 'vtt';

export interface CaptionOptions {
  /** Captions for deaf and hard-of-hearing viewers: speaker labels, sung lines and sounds. */
  sdh?: boolean;
}

/** The usual broadcast limits: two lines of 42 characters. */
const LINE_LENGTH = 42;
const LINES_PER_CUE = 2;

const SPOKEN = new Set(['dialogue', 'lyrics', 'avPara']);
const SPEECH_BLOCK = new Set(['character', 'parenthetical', 'dialogue', 'lyrics']);

export interface Speech {
  start: number;
  seconds: number;
  speaker: string;
  text: string;
  /** A sound line (SDH only): never labelled with a speaker. */
  sound?: boolean;
}

/** The longest a sound line stays on screen: long enough to read, not past the sound. */
const SOUND_SECONDS = 3;
const NOTE = '\u266A';

/** Words into lines no longer than `width`; a word longer than a line is cut. */
export function wrapSubtitleText(text: string, width = LINE_LENGTH): string[] {
  const lines: string[] = [];
  let line = '';
  for (let word of text.split(/\s+/).filter(Boolean)) {
    while (word.length > width) {
      if (line) { lines.push(line); line = ''; }
      lines.push(word.slice(0, width));
      word = word.slice(width);
    }
    if (!word) continue;
    if (line && line.length + 1 + word.length > width) { lines.push(line); line = word; }
    else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

/** One speech as captions of up to two lines, its time shared by their length. */
function cuesOf(speech: Speech): SubtitleCue[] {
  const sung = speech.text.includes(NOTE);
  // Room for the note that carries a sung line on to its next caption.
  const lines = wrapSubtitleText(speech.text, sung ? LINE_LENGTH - 2 : LINE_LENGTH);
  const groups: string[][] = [];
  for (let i = 0; i < lines.length; i += LINES_PER_CUE) groups.push(lines.slice(i, i + LINES_PER_CUE));
  if (sung) carryNotes(groups);
  const total = groups.reduce((sum, g) => sum + g.join(' ').length, 0);
  let clock = speech.start;
  return groups.map((g, i) => {
    const end = i === groups.length - 1 ? speech.start + speech.seconds : clock + speech.seconds * (g.join(' ').length / total);
    const cue = { start: clock, end, speaker: speech.speaker, lines: g };
    clock = end;
    return cue;
  });
}

/** A sung line split over captions keeps its note at both ends of every caption it is on. */
function carryNotes(groups: string[][]): void {
  let open = false;
  for (const g of groups) {
    if (open) g[0] = `${NOTE} ${g[0]}`;
    open = (g.join(' ').split(NOTE).length - 1) % 2 === 1;
    if (open) g[g.length - 1] = `${g[g.length - 1]} ${NOTE}`;
  }
}

interface Run { speaker: string; text: string; sound?: boolean }

/** Spoken text in one AV audio cell, a run per speaker; with SDH, its directions as sounds. */
function audioRuns(cell: JSONContent | null, sdh: boolean): Run[] {
  const runs: Run[] = [];
  let speaker = '';
  for (const para of cell?.content ?? []) {
    if (para.type === 'character') { speaker = cueName(jsonBlockText(para)); continue; }
    const raw = jsonBlockText(para).replace(/\s+/g, ' ').trim();
    if (!raw) continue;
    if (sdh && para.type === 'avDirection') { runs.push({ speaker: '', text: soundLine(raw), sound: true }); continue; }
    if (!SPOKEN.has(para.type ?? '')) continue;
    const text = sdh && para.type === 'lyrics' ? sung(raw) : raw;
    const last = runs[runs.length - 1];
    if (last && !last.sound && last.speaker === speaker) last.text += ` ${text}`;
    else runs.push({ speaker, text });
  }
  return runs;
}

function avBlocks(doc: JSONContent): JSONContent[] {
  const out: JSONContent[] = [];
  const walk = (node: JSONContent) => {
    if (node.type === 'avBlock') { out.push(node); return; }
    (node.content ?? []).forEach(walk);
  };
  walk(doc);
  return out;
}

/** An AV script's speeches, timed by the rows they sit in. A row with no duration cannot be timed. */
function avSpeeches(doc: JSONContent, sdh: boolean): Speech[] {
  const bodies = extractAvBodies(doc);
  const blocks = avBlocks(doc);
  if (bodies.length !== blocks.length) return [];
  return bodies.flatMap((body, b) => {
    const cells = avRowNodes(blocks[b]);
    return body.rows.flatMap((row, r) => {
      if (!(row.durationSeconds > 0)) return [];
      const runs = audioRuns(cells[r]?.audio ?? null, sdh);
      const chars = runs.reduce((sum, run) => sum + run.text.length, 0);
      // A sound line stays up no longer than SOUND_SECONDS; the speech in the row has the rest of its time.
      const share = (run: Run) => row.durationSeconds * (run.text.length / chars);
      const soundTime = runs.reduce((sum, run) => sum + (run.sound ? Math.min(SOUND_SECONDS, share(run)) : 0), 0);
      const speechChars = runs.reduce((sum, run) => sum + (run.sound ? 0 : run.text.length), 0);
      let clock = row.startSeconds;
      return runs.map((run) => {
        const seconds = run.sound
          ? Math.min(SOUND_SECONDS, share(run))
          : (row.durationSeconds - soundTime) * (run.text.length / speechChars);
        const speech: Speech = { start: clock, seconds, speaker: run.speaker, text: run.text, sound: run.sound };
        clock += seconds;
        return speech;
      });
    });
  });
}

/** A screenplay's speeches: each cue and what follows it, over the time they take on the page. With SDH, its sounds too. */
function screenplaySpeeches(doc: JSONContent, opts: TimingOptions | undefined, sdh: boolean): Speech[] {
  const content = doc.content ?? [];
  const speeches: Speech[] = [];
  const names = sdh ? characterNames(content) : new Set<string>();
  const spoken = (type: string, text: string) => (sdh && type === 'lyrics' ? sung(text) : text);
  let open: Speech | null = null;
  for (const timing of elementTimeline(doc, opts)) {
    const node = content[timing.index];
    const type = node.type ?? '';
    const end = timing.startSeconds + timing.seconds;
    if (type === 'dualDialogue') {
      open = null;
      const columns = dualColumnsOf(node, (c) => jsonBlockText(c as JSONContent));
      const half = timing.seconds / Math.max(1, columns.length);
      columns.forEach((column, i) => {
        const speaker = cueName(column.find((c) => c.type === 'character')?.text ?? '');
        const text = column.filter((c) => SPOKEN.has(c.type)).map((c) => spoken(c.type, c.text.trim())).filter(Boolean).join(' ');
        if (text) speeches.push({ start: timing.startSeconds + i * half, seconds: half, speaker, text });
      });
      continue;
    }
    if (!SPEECH_BLOCK.has(type)) {
      open = null;
      if (sdh) speeches.push(...soundSpeeches(node, timing.startSeconds, timing.seconds, names));
      continue;
    }
    if (type === 'character' || !open) {
      open = { start: timing.startSeconds, seconds: timing.seconds, speaker: type === 'character' ? cueName(jsonBlockText(node)) : '', text: '' };
      speeches.push(open);
      if (type === 'character') continue;
    }
    open.seconds = end - open.start;
    if (SPOKEN.has(type)) open.text = `${open.text} ${spoken(type, jsonBlockText(node).trim())}`.replace(/\s+/g, ' ').trim();
  }
  return speeches.filter((s) => s.text);
}

/** Every speech in the script, in order; with `sdh`, its sounds too and its sung lines marked. */
export function scriptSpeeches(doc: JSONContent, opts?: TimingOptions, { sdh = false }: CaptionOptions = {}): Speech[] {
  return extractAvBodies(doc).length > 0 ? avSpeeches(doc, sdh) : screenplaySpeeches(doc, opts, sdh);
}

/** Speeches as captions, each new speaker named in the words when `label` is on. */
export function speechCues(speeches: Speech[], label = false): SubtitleCue[] {
  return (label ? labelSpeakers(speeches) : speeches).flatMap(cuesOf);
}

/** Every caption in the script, in order. */
export function subtitleCues(doc: JSONContent, opts?: TimingOptions, captions: CaptionOptions = {}): SubtitleCue[] {
  return speechCues(scriptSpeeches(doc, opts, captions), !!captions.sdh);
}

function timestamp(seconds: number, separator: ',' | '.'): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}${separator}${pad(ms % 1000, 3)}`;
}

const escapeVtt = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Captions as a SubRip or WebVTT file. WebVTT names the speaker of each caption. */
export function formatSubtitles(cues: SubtitleCue[], format: SubtitleFormat): string {
  if (format === 'srt') {
    return cues.map((c, i) => `${i + 1}\n${timestamp(c.start, ',')} --> ${timestamp(c.end, ',')}\n${c.lines.join('\n')}\n`).join('\n');
  }
  const body = cues.map((c) => {
    const text = c.lines.map(escapeVtt).join('\n');
    return `${timestamp(c.start, '.')} --> ${timestamp(c.end, '.')}\n${c.speaker ? `<v ${escapeVtt(c.speaker)}>` : ''}${text}\n`;
  });
  return ['WEBVTT\n', ...body].join('\n');
}

export async function downloadSubtitles(doc: JSONContent, title: string, format: SubtitleFormat, captions: CaptionOptions = {}): Promise<void> {
  const cues = subtitleCues(doc, undefined, captions);
  if (!cues.length) throw new Error(t('messages:export.subtitlesEmpty'));
  const { sanitizeExportFilename } = await import('./exportFilename');
  const { saveFile } = await import('./fileOps');
  const name = captions.sdh ? `${sanitizeExportFilename(title)} SDH` : sanitizeExportFilename(title);
  await saveFile(formatSubtitles(cues, format), `${name}.${format}`,
    [{ name: format === 'srt' ? 'SubRip' : 'WebVTT', extensions: [format] }]);
}

// ── Captions for deaf and hard-of-hearing viewers ───────────────────

/** Name the speaker whenever the speaker changes, as Ofcom asks; a sound line between two speeches of one speaker changes nothing. */
function labelSpeakers(speeches: Speech[]): Speech[] {
  let last = '';
  return speeches.map((s) => {
    if (s.sound || !s.speaker) return s;
    const changed = s.speaker !== last;
    last = s.speaker;
    return changed ? { ...s, text: `${s.speaker}: ${s.text}` } : s;
  });
}

const sung = (text: string) => `${NOTE} ${text} ${NOTE}`;

/** A sound in capitals and square brackets, without the label a script gives it or its full stop. */
export function soundLine(text: string): string {
  const bare = text.replace(/^\s*(?:SFX|FX|SOUND(?:\s+EFFECTS?)?)\s*:\s*/i, '').replace(/[\s.]+$/, '').trim();
  return `[${bare.toUpperCase()}]`;
}

/** Every character's cue name, and each word of it, so a name in capitals in action is not taken for a sound. */
export function characterNames(content: JSONContent[]): Set<string> {
  const names = new Set<string>();
  const add = (text: string) => {
    const name = cueName(text);
    if (!name) return;
    names.add(name);
    name.split(/\s+/).forEach((w) => names.add(w));
  };
  const walk = (node: JSONContent) => {
    if (node.type === 'character') add(jsonBlockText(node));
    (node.content ?? []).forEach(walk);
  };
  content.forEach(walk);
  return names;
}

/**
 * Words that name a sound, as their stems: a run of capitals in action is a
 * sound only when it holds one of them ("The PHONE RINGS", "GUNSHOTS",
 * "A DOOR SLAMS"). Writers also put props, places, signs and new characters in
 * capitals, and none of those is a sound, so the list errs on leaving one out.
 */
const SOUND_WORDS = new Set([
  'ALARM', 'APPLAUD', 'APPLAUSE', 'BACKFIRE', 'BANG', 'BARK', 'BEEP', 'BELL', 'BELLOW', 'BLARE', 'BLAST', 'BLEEP',
  'BOOM', 'BUZZ', 'BUZZER', 'CHEER', 'CHIME', 'CHIRP', 'CHUCKLE', 'CLANG', 'CLANK', 'CLAP', 'CLATTER', 'CLICK',
  'CLINK', 'COUGH', 'CRACK', 'CRACKLE', 'CRASH', 'CREAK', 'CROAK', 'CRUNCH', 'CRY', 'DING', 'DRIP', 'DRONE',
  'ECHO', 'EXPLODE', 'EXPLOSION', 'FIRE', 'FOOTSTEP', 'GASP', 'GIGGLE', 'GROAN', 'GROWL', 'GUNFIRE', 'GUNSHOT',
  'GURGLE', 'HISS', 'HONK', 'HOWL', 'HUM', 'JINGLE', 'KNOCK', 'LAUGH', 'LAUGHTER', 'MEOW', 'MOAN', 'MUSIC',
  'POP', 'POUND', 'PURR', 'RATTLE', 'RING', 'RINGTONE', 'ROAR', 'RUMBLE', 'RUSTLE', 'SCRAPE', 'SCRATCH',
  'SCREAM', 'SCREECH', 'SHATTER', 'SHOUT', 'SHRIEK', 'SIGH', 'SING', 'SIREN', 'SIZZLE', 'SKID', 'SLAM', 'SLAP',
  'SMASH', 'SNAP', 'SNEEZE', 'SNORE', 'SOB', 'SONG', 'SPLASH', 'SPUTTER', 'SQUEAK', 'SQUEAL', 'STATIC', 'STOMP',
  'TAP', 'THUD', 'THUMP', 'THUNDER', 'TICK', 'TOLL', 'VIBRATE', 'WAIL', 'WHIMPER', 'WHIR', 'WHIRR', 'WHISTLE',
  'WHOOSH', 'YELL', 'YELP',
]);

/** Sound words that are as often a thing: alone after an article ("The RING glints") they are left out. */
const ALSO_THINGS = new Set(['CRACK', 'DRONE', 'FIRE', 'POP', 'RING', 'TAP']);

/** Labels whose text is shown on screen, not heard: "SUPER: LONDON", "INSERT: THE LETTER". */
const ON_SCREEN = new Set(['SUPER', 'SUPERIMPOSE', 'TITLE', 'TITLES', 'INSERT', 'CARD', 'SIGN', 'CHYRON', 'CAPTION', 'TEXT', 'SUBTITLE', 'SCREEN']);

/** The sound word a word is a form of (RINGS, SLAMMED, CRIES, RINGING), or null. */
export function soundStem(word: string): string | null {
  const w = word.toUpperCase().replace(/[^\p{L}]/gu, '');
  if (SOUND_WORDS.has(w)) return w;
  const stems = [
    w.replace(/IE[SD]$/, 'Y'),
    w.replace(/S$/, ''),
    w.replace(/ES$/, ''),
    w.replace(/D$/, ''),
    w.replace(/(?:ING|ED)$/, ''),
    w.replace(/(?:ING|ED)$/, 'E'),
    w.replace(/([B-DF-HJ-NP-TV-Z])\1(?:ING|ED)$/, '$1'),
  ];
  return stems.find((stem) => stem !== w && SOUND_WORDS.has(stem)) ?? null;
}

export function isSoundWord(word: string): boolean {
  return soundStem(word) !== null;
}

/**
 * True when a run in capitals names a sound. RING, FIRE and POP also turn up in
 * the names of things, so among other words they count only where a sound would
 * put them: "PHONE RING", "GUN FIRE", "LOUD POP", but not "DIAMOND RING", "FIRE
 * ESCAPE", "POP STAR" or "CAN OF POP".
 */
function namesSound(run: string[]): boolean {
  return run.some((word, i) => {
    if (!isSoundWord(word)) return false;
    const w = word.toUpperCase().replace(/[^\p{L}]/gu, '');
    if (run.length === 1) return true;
    if (w === 'RING') return /^(?:PHONE|TELEPHONE|CELLPHONE|CELL|MOBILE|DOORBELL|BELL|ALARM)$/i.test(run[i - 1] ?? '');
    if (w === 'FIRE' || w === 'POP') return i === run.length - 1 && !/^OF$/i.test(run[i - 1] ?? '');
    return true;
  });
}

/** Letters of a word, upper case only, at least `min` of them. */
function capitalised(word: string, min: number): boolean {
  const letters = word.replace(/[^\p{L}]/gu, '');
  return letters.length >= min && !/\p{Ll}/u.test(letters) && /\p{Lu}/u.test(letters);
}

const bareWord = (w: string) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}!?'’-]+$/gu, '');
const withoutPossessive = (w: string) => w.replace(/['’]S$/, '');

/**
 * Sounds written in capitals in a line of action: "The PHONE RINGS." gives
 * "[PHONE RINGS]". A run in capitals is a sound only when it holds a word
 * that names one (SOUND_WORDS). Left out even then: a run with a character's
 * name in it, one that introduces a character ("MAYA PATEL (30s)", "DETECTIVE
 * HOLT, fifties"), a thing that shares its word with a sound ("The RING
 * glints"), anything in quotes (a sign or a line read on screen), and the
 * quoted text or the rest of a sentence after SUPER:, INSERT:, TITLE: and the
 * like.
 */
export function soundsInAction(text: string, names: Set<string> = new Set()): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const sounds: string[] = [];
  let run: string[] = [];
  let before: string | undefined;
  let onScreen = false;
  let quoted = false;
  const close = (next?: string) => {
    while (run.length && !capitalised(run[run.length - 1], 2)) run.pop();
    while (run.length && !capitalised(run[0], 2)) run.shift();
    const clean = run.map(bareWord);
    const sound = namesSound(clean);
    const named = clean.some((w) => names.has(withoutPossessive(w)));
    const introduced = next?.startsWith('(') || isThing(before, clean, next)
      || (/,$/.test(run[run.length - 1] ?? '') && /^\p{Ll}/u.test(next ?? ''));
    if (run.length && sound && !named && !introduced) sounds.push(soundLine(clean.join(' ')));
    run = [];
  };
  words.forEach((word, i) => {
    const endsQuote = (w: string) => /["“”][^\p{L}\p{N}]*$/u.test(w);
    if (!quoted && /^["“]/.test(word)) { close(word); quoted = !(word.length > 1 && endsQuote(word.slice(1))); if (!quoted) onScreen = false; return; }
    if (quoted) { if (endsQuote(word)) { quoted = false; onScreen = false; } return; }
    if (/:$/.test(word) && ON_SCREEN.has(bareWord(word).toUpperCase())) { close(word); onScreen = true; return; }
    if (onScreen) { if (/[.!?]$/.test(word)) onScreen = false; return; }
    if (capitalised(word, 2) || (run.length && capitalised(word, 1))) {
      if (!run.length) before = words[i - 1];
      run.push(word);
      if (/[.!?;:)]$/.test(word)) close(words[i + 1]);
    } else close(word);
  });
  close();
  return sounds;
}

/** "The RING glints", "A DRONE hovers": a word that is also a thing, after an article and before a verb in lower case. */
function isThing(before: string | undefined, run: string[], next: string | undefined): boolean {
  return run.length === 1 && ALSO_THINGS.has(run[0].toUpperCase().replace(/[^\p{L}]/gu, ''))
    && /^(?:a|an|the)$/i.test(before ?? '') && /^\p{Ll}+s[.,;:!?]*$/u.test(next ?? '');
}

/** The sound lines one non-speech element gives, sharing its time. */
export function soundSpeeches(node: JSONContent, start: number, seconds: number, names: Set<string>): Speech[] {
  const text = jsonBlockText(node).replace(/\s+/g, ' ').trim();
  if (!text) return [];
  const id = node.type === 'customElement' ? String(node.attrs?.customTypeId ?? '') : node.type ?? '';
  let lines: string[] = [];
  if (id === 'soundEffect') lines = [soundLine(text)];
  else if (id === 'musicCue') lines = [`[MUSIC: ${soundLine(text.replace(/^\s*(?:MUSIC|MX)\s*:\s*/i, '')).slice(1, -1)}]`];
  else if (id === 'action') lines = soundsInAction(text, names);
  if (!lines.length) return [];
  const each = Math.min(SOUND_SECONDS, seconds / lines.length);
  return lines.map((line, i) => ({ start: start + i * each, seconds: each, speaker: '', text: line, sound: true }));
}
