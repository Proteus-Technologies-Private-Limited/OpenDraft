/**
 * File → Export → Subtitles (.srt / .vtt).
 *
 * Every spoken line as a timed caption, ready for a subtitle editor or a
 * video timeline. An AV script is timed by its rows' durations; a screenplay
 * by the runtime estimate (utils/scriptTiming), so its captions are a first
 * draft to be synced to the cut.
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

/** The usual broadcast limits: two lines of 42 characters. */
const LINE_LENGTH = 42;
const LINES_PER_CUE = 2;

const SPOKEN = new Set(['dialogue', 'lyrics', 'avPara']);
const SPEECH_BLOCK = new Set(['character', 'parenthetical', 'dialogue', 'lyrics']);

interface Speech {
  start: number;
  seconds: number;
  speaker: string;
  text: string;
}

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
  const lines = wrapSubtitleText(speech.text);
  const groups: string[][] = [];
  for (let i = 0; i < lines.length; i += LINES_PER_CUE) groups.push(lines.slice(i, i + LINES_PER_CUE));
  const total = groups.reduce((sum, g) => sum + g.join(' ').length, 0);
  let clock = speech.start;
  return groups.map((g, i) => {
    const end = i === groups.length - 1 ? speech.start + speech.seconds : clock + speech.seconds * (g.join(' ').length / total);
    const cue = { start: clock, end, speaker: speech.speaker, lines: g };
    clock = end;
    return cue;
  });
}

/** Spoken text in one AV audio cell, a run per speaker. */
function audioRuns(cell: JSONContent | null): Array<{ speaker: string; text: string }> {
  const runs: Array<{ speaker: string; text: string }> = [];
  let speaker = '';
  for (const para of cell?.content ?? []) {
    if (para.type === 'character') { speaker = cueName(jsonBlockText(para)); continue; }
    if (!SPOKEN.has(para.type ?? '')) continue;
    const text = jsonBlockText(para).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const last = runs[runs.length - 1];
    if (last && last.speaker === speaker) last.text += ` ${text}`;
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
function avSpeeches(doc: JSONContent): Speech[] {
  const bodies = extractAvBodies(doc);
  const blocks = avBlocks(doc);
  if (bodies.length !== blocks.length) return [];
  return bodies.flatMap((body, b) => {
    const cells = avRowNodes(blocks[b]);
    return body.rows.flatMap((row, r) => {
      if (!(row.durationSeconds > 0)) return [];
      const runs = audioRuns(cells[r]?.audio ?? null);
      const chars = runs.reduce((sum, run) => sum + run.text.length, 0);
      let clock = row.startSeconds;
      return runs.map((run) => {
        const seconds = row.durationSeconds * (run.text.length / chars);
        const speech = { start: clock, seconds, speaker: run.speaker, text: run.text };
        clock += seconds;
        return speech;
      });
    });
  });
}

/** A screenplay's speeches: each cue and what follows it, over the time they take on the page. */
function screenplaySpeeches(doc: JSONContent, opts?: TimingOptions): Speech[] {
  const content = doc.content ?? [];
  const speeches: Speech[] = [];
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
        const text = column.filter((c) => SPOKEN.has(c.type)).map((c) => c.text.trim()).filter(Boolean).join(' ');
        if (text) speeches.push({ start: timing.startSeconds + i * half, seconds: half, speaker, text });
      });
      continue;
    }
    if (!SPEECH_BLOCK.has(type)) { open = null; continue; }
    if (type === 'character' || !open) {
      open = { start: timing.startSeconds, seconds: timing.seconds, speaker: type === 'character' ? cueName(jsonBlockText(node)) : '', text: '' };
      speeches.push(open);
      if (type === 'character') continue;
    }
    open.seconds = end - open.start;
    if (SPOKEN.has(type)) open.text = `${open.text} ${jsonBlockText(node)}`.replace(/\s+/g, ' ').trim();
  }
  return speeches.filter((s) => s.text);
}

/** Every caption in the script, in order. */
export function subtitleCues(doc: JSONContent, opts?: TimingOptions): SubtitleCue[] {
  const av = extractAvBodies(doc).length > 0;
  return (av ? avSpeeches(doc) : screenplaySpeeches(doc, opts)).flatMap(cuesOf);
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

export async function downloadSubtitles(doc: JSONContent, title: string, format: SubtitleFormat): Promise<void> {
  const cues = subtitleCues(doc);
  if (!cues.length) throw new Error(t('messages:export.subtitlesEmpty'));
  const { sanitizeExportFilename } = await import('./exportFilename');
  const { saveFile } = await import('./fileOps');
  await saveFile(formatSubtitles(cues, format), `${sanitizeExportFilename(title)}.${format}`,
    [{ name: format === 'srt' ? 'SubRip' : 'WebVTT', extensions: [format] }]);
}
