/**
 * The spoken lines of a script as timed events, for a dialogue list.
 *
 * A dialogue list is what a subtitler or a dubbing studio works from: every
 * line in order with where it starts and ends, who says it, whether they are
 * seen, what a translator needs to know, and the text the audience reads on
 * screen. An event is one character's words with one direction, so a speech
 * with a parenthetical in the middle is two events, each with its own note.
 *
 * A screenplay is timed on the runtime estimate (utils/scriptTiming) and an AV
 * script by its rows' durations, as the subtitle export times them. Lines in a
 * row with no duration are listed without a time rather than left out.
 */
import type { JSONContent } from '@tiptap/react';
import { t } from '../i18n';
import { extractAvBodies } from './avDocument';
import { avRowNodes } from './avPdfTable';
import { cleanLanguageTag, languageName } from './languageNames';
import { BREAK_TYPE, jsonBlockLines, jsonBlockText } from './nodeText';
import { cueName } from './scriptStatistics';
import { elementTimeline, type TimingOptions } from './scriptTiming';
import { characterNames, soundLine, soundSpeeches } from './subtitles';

export interface DialogueEvent {
  /** Seconds from the start of the script; null when the line cannot be timed. */
  start: number | null;
  end: number | null;
  /** The scene's number, or the shot's in an AV script. */
  scene: string;
  /** Who speaks; '' for text on screen and for narration with no name. */
  speaker: string;
  /** Text the audience reads, not a line anyone says. */
  onScreenText: boolean;
  /** Heard and not seen: a voice-over, or someone off screen. */
  offScreen: boolean;
  text: string;
  /** What a translator needs to know: the cue's extension, the direction, a song, another voice over it. */
  notes: string[];
  /** The part of `notes` about how the line is heard, not how it is played: "V.O.", "Sung", another voice over it. */
  heard: string[];
  /** The language the line is marked as, when it has one of its own. */
  language: string | null;
  /** Set on what only a post-production script lists: a sound, or a scene heading or act break. */
  kind?: 'sound' | 'heading';
}

/** What to list beside the lines and the text on screen. */
export interface DialogueListOptions {
  /** The sounds the captions for deaf and hard-of-hearing viewers show, as "[PHONE RINGS]". */
  sounds?: boolean;
  /** Scene headings and act breaks. */
  headings?: boolean;
}

const SPOKEN = new Set(['dialogue', 'lyrics', 'avPara']);
const SPEECH_BLOCK = new Set(['character', 'parenthetical', 'dialogue', 'lyrics', 'avPara']);
const NOT_ON_SCREEN = new Set(['titlePage', 'section', 'synopsis', 'castList', 'sceneHeading', 'transition', 'newAct', 'endOfAct', 'showEpisode']);

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** A block with the time it plays, if it has one. */
interface TimedBlock { node: JSONContent; start: number | null; end: number | null }

/** The extensions `cueName` leaves out of a name, "(CONT'D)" aside: "MAYA (V.O.)" gives "V.O.". */
function cueExtensions(cue: string): string[] {
  const name = cueName(cue);
  return [...cue.matchAll(/\(([^)]*)\)/g)]
    .filter((m) => !name.includes(m[0].toUpperCase()) && !/^\s*CONT/i.test(m[1]))
    .map((m) => oneLine(m[1]))
    .filter(Boolean);
}

const UNSEEN = /^(?:V\.?\s*O\b|O\.?\s*S\b|O\.?\s*C\b|OFF\b|PRE-?\s?LAP\b|FILTERED\b)/i;

/** The language a line is marked as: its own, or the one all its words carry. */
function lineLanguage(node: JSONContent): string | null {
  const own = cleanLanguageTag(node.attrs?.lang);
  if (own) return own;
  const tags = new Set((node.content ?? [])
    .filter((child) => child.type !== BREAK_TYPE && child.text?.trim())
    .map((child) => cleanLanguageTag(child.marks?.find((m) => m.type === 'textStyle')?.attrs?.lang)));
  return tags.size === 1 ? [...tags][0] : null;
}

export const HEADING = new Set(['sceneHeading', 'newAct', 'endOfAct']);

/** An event with nobody speaking. */
const silentEvent = (text: string, scene: string, start: number | null, end: number | null): DialogueEvent => ({
  start, end, scene, speaker: '', onScreenText: false, offScreen: false, text, notes: [], heard: [], language: null,
});

/** The speeches in a run of blocks; with `sounds`, an AV cell's sound directions too. */
function speechEvents(blocks: TimedBlock[], scene: string, sounds = false): DialogueEvent[] {
  const events: DialogueEvent[] = [];
  let speaker = '';
  let extensions: string[] = [];
  let direction = '';
  // A line starts where its cue or its direction does: the page gives those time too.
  let from: number | null = null;
  let open: DialogueEvent | null = null;
  let openType = '';
  for (const { node, start, end } of blocks) {
    const type = node.type ?? '';
    const raw = jsonBlockText(node);
    if (type === 'character') {
      speaker = cueName(raw);
      extensions = cueExtensions(raw);
      direction = '';
      from = start;
      open = null;
      continue;
    }
    if (type === 'parenthetical') {
      const said = oneLine(raw).replace(/^\(|\)$/g, '').trim();
      direction = direction && !open ? `${direction}; ${said}` : said;
      if (from === null) from = start;
      open = null;
      continue;
    }
    const text = oneLine(raw);
    if (type === 'avDirection' && sounds && text) {
      events.push({ ...silentEvent(soundLine(text), scene, start, end), kind: 'sound' });
      open = null;
      continue;
    }
    if (!SPOKEN.has(type) || !text) continue;
    const language = lineLanguage(node);
    if (open && openType === type && open.language === language) {
      open.text += ` ${text}`;
      open.end = end;
      continue;
    }
    const heard = [...extensions, type === 'lyrics' ? t('dialogs:dubbing.sung') : ''].filter(Boolean);
    open = {
      start: from ?? start, end, scene, speaker, onScreenText: false,
      offScreen: extensions.some((e) => UNSEEN.test(e)),
      text,
      notes: [...extensions, direction, type === 'lyrics' ? t('dialogs:dubbing.sung') : ''].filter(Boolean),
      heard,
      language,
    };
    openType = type;
    direction = '';
    from = null;
    events.push(open);
  }
  return events;
}

/** Share a stretch of time between blocks by how much each has to say. */
function shareTime(nodes: JSONContent[], start: number, seconds: number): TimedBlock[] {
  const size = (node: JSONContent) => (SPOKEN.has(node.type ?? '') ? oneLine(jsonBlockText(node)).length : 0);
  const total = nodes.reduce((sum, node) => sum + size(node), 0);
  let clock = start;
  return nodes.map((node) => {
    const from = clock;
    clock += total ? seconds * (size(node) / total) : 0;
    return { node, start: from, end: clock };
  });
}

const SCREEN_LABEL = 'SUPER(?:IMPOSED?)?|TITLE(?: CARD)?|CHYRON|CAPTION|ON[- ]SCREEN(?: TEXT)?|LOWER THIRD|INTERTITLE|SUBTITLE';
const SCREEN_TEXT = new RegExp(`(?:^|\\s)(?:${SCREEN_LABEL})\\s*:\\s*(.+)$`);

/**
 * The text a line of action puts on screen: `SUPER: "LONDON, 1944"` gives
 * "LONDON, 1944". The label has to be in capitals, as scripts write it; the
 * text is what is in quotes after it, or the rest of the line.
 */
export function screenText(line: string): string {
  const after = line.match(SCREEN_TEXT)?.[1].trim();
  if (!after) return '';
  const quoted = after.match(/^["“«„]([^"”»]+)["”»]?/);
  return (quoted ? quoted[1] : after).trim();
}

function screenEvent(text: string, scene: string, start: number | null, end: number | null, language: string | null): DialogueEvent {
  return { ...silentEvent(text, scene, start, end), onScreenText: true, language };
}

function screenplayEvents(doc: JSONContent, opts: TimingOptions | undefined, { sounds, headings }: DialogueListOptions): DialogueEvent[] {
  const content = doc.content ?? [];
  const names = sounds ? characterNames(content) : new Set<string>();
  const events: DialogueEvent[] = [];
  let scene = '';
  let scenes = 0;
  let speech: TimedBlock[] = [];
  const flush = () => { events.push(...speechEvents(speech, scene)); speech = []; };
  for (const timing of elementTimeline(doc, opts)) {
    const node = content[timing.index];
    const type = node.type ?? '';
    const start = timing.startSeconds;
    const end = start + timing.seconds;
    if (SPEECH_BLOCK.has(type)) { speech.push({ node, start, end }); continue; }
    flush();
    if (type === 'sceneHeading') {
      scenes++;
      const number = node.attrs?.sceneNumber;
      scene = number != null && String(number).trim() ? String(number) : String(scenes);
    }
    if (HEADING.has(type)) {
      const text = headings ? oneLine(jsonBlockText(node)) : '';
      if (text) events.push({ ...silentEvent(text, scene, start, end), kind: 'heading' });
    } else if (type === 'dualDialogue') {
      events.push(...dualEvents(node, scene, start, timing.seconds));
    } else if (!NOT_ON_SCREEN.has(type)) {
      for (const text of jsonBlockLines(node).map(screenText).filter(Boolean)) {
        events.push(screenEvent(text, scene, start, end, lineLanguage(node)));
      }
      if (sounds) {
        events.push(...soundSpeeches(node, start, timing.seconds, names).map((s): DialogueEvent => (
          { ...silentEvent(s.text, scene, s.start, s.start + s.seconds), kind: 'sound' })));
      }
    }
  }
  flush();
  return events;
}

/** Dual dialogue: both columns play over the same time, and each says whose voice is over it. */
function dualEvents(node: JSONContent, scene: string, start: number, seconds: number): DialogueEvent[] {
  const columns = (node.content ?? []).map((column) => speechEvents(shareTime(column.content ?? [], start, seconds), scene));
  const speakers = columns.map((events) => events[0]?.speaker ?? '');
  return columns.flatMap((events, i) => {
    const others = speakers.filter((name, j) => j !== i && name).join(', ');
    if (!others) return events;
    const overlap = t('dialogs:dubbing.overlap', { name: others });
    return events.map((e) => ({ ...e, notes: [...e.notes, overlap], heard: [...e.heard, overlap] }));
  });
}

function avEvents(doc: JSONContent, sounds?: boolean): DialogueEvent[] {
  const bodies = extractAvBodies(doc);
  const blocks: JSONContent[] = [];
  const walk = (node: JSONContent) => {
    if (node.type === 'avBlock') blocks.push(node);
    else (node.content ?? []).forEach(walk);
  };
  walk(doc);
  if (bodies.length !== blocks.length) return [];
  return bodies.flatMap((body, b) => {
    const cells = avRowNodes(blocks[b]);
    return body.rows.flatMap((row, r) => {
      const timed = row.durationSeconds > 0;
      const scene = row.shot.replace(/\.$/, '');
      const paras = (side: 'video' | 'audio') => cells[r]?.[side]?.content ?? [];
      const onScreen = [...paras('video'), ...paras('audio')].flatMap((node) => {
        const texts = node.type === 'avGraphic'
          ? [screenText(oneLine(jsonBlockText(node))) || oneLine(jsonBlockText(node))]
          : SPEECH_BLOCK.has(node.type ?? '') && paras('audio').includes(node) ? [] : jsonBlockLines(node).map(screenText);
        return texts.filter(Boolean).map((text) => screenEvent(
          text, scene, timed ? row.startSeconds : null, timed ? row.startSeconds + row.durationSeconds : null, lineLanguage(node),
        ));
      });
      const spoken = shareTime(paras('audio'), row.startSeconds, row.durationSeconds)
        .map((block) => (timed ? block : { ...block, start: null, end: null }));
      return [...onScreen, ...speechEvents(spoken, scene, sounds)];
    });
  });
}

/** Every line spoken and every text on screen, in script order; sounds and headings too when they are asked for. */
export function dialogueEvents(doc: JSONContent, opts?: TimingOptions, list: DialogueListOptions = {}): DialogueEvent[] {
  return extractAvBodies(doc).length > 0 ? avEvents(doc, list.sounds) : screenplayEvents(doc, opts, list);
}

/** An event's notes as one cell, with the language it is in when that is not the script's. */
export function eventNotes(event: DialogueEvent, scriptLanguage?: string | null): string {
  const other = event.language && event.language !== scriptLanguage
    ? [t('dialogs:dubbing.inLanguage', { language: languageName(event.language) })] : [];
  return [...event.notes, ...other].join('; ');
}
