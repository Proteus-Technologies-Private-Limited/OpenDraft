/**
 * Table Read recorded to a file: every line rendered in its cast voice, laid
 * end to end with the pause a read leaves between lines, and encoded as MP3.
 *
 * The timing of each line is kept, so the same recording can drive a talking
 * book whose text highlights in step with the audio (utils/talkingBookEpub).
 */
import type { ReadLine } from './script';
import type { ReadVoicing } from './player';

/** One rate for every clip, whatever each provider sent: plenty for speech. */
export const RECORDING_RATE = 24000;

/** Silence after a line, in seconds; longer after a heading, as a reader would leave. */
const PAUSE_AFTER_LINE = 0.4;
const PAUSE_AFTER_HEADING = 0.9;

export interface RenderedLine {
  line: ReadLine;
  samples: Float32Array;
}

/** A line's place in the recording, in seconds. */
export interface TimedLine {
  line: ReadLine;
  begin: number;
  end: number;
}

export interface Recording {
  samples: Float32Array;
  rate: number;
  lines: TimedLine[];
}

/** Thrown when the engine reading the script cannot record (the platform's own voices). */
export class CannotRecordError extends Error {
  constructor() {
    super('These voices cannot be recorded.');
    this.name = 'CannotRecordError';
  }
}

/** Any audio the platform can decode, as mono samples at {@link RECORDING_RATE}. */
async function decodeMono(bytes: ArrayBuffer): Promise<Float32Array> {
  // An offline context resamples whatever it decodes to its own rate.
  const ctx = new OfflineAudioContext(1, 1, RECORDING_RATE);
  const buffer = await ctx.decodeAudioData(bytes);
  if (buffer.numberOfChannels === 1) return buffer.getChannelData(0).slice();
  const out = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] += ch[i] / buffer.numberOfChannels;
  }
  return out;
}

/**
 * Every line of the read as audio, one request at a time: a speech server on
 * the writer's own machine usually has a single worker.
 */
export async function renderLines(
  voicing: ReadVoicing,
  opts: { signal: AbortSignal; onProgress?: (done: number, total: number) => void },
  decode: (bytes: ArrayBuffer) => Promise<Float32Array> = decodeMono,
): Promise<RenderedLine[]> {
  const { engine, lines } = voicing;
  if (!engine.render) throw new CannotRecordError();
  const out: RenderedLine[] = [];
  for (const line of lines) {
    opts.signal.throwIfAborted();
    opts.onProgress?.(out.length, lines.length);
    const bytes = await engine.render(line.spoken, {
      voiceId: voicing.voiceFor(line),
      style: voicing.styleFor(line),
      signal: opts.signal,
    });
    out.push({ line, samples: await decode(bytes) });
  }
  opts.onProgress?.(out.length, lines.length);
  return out;
}

const pauseAfter = (line: ReadLine) =>
  line.kind === 'sceneHeading' || line.kind === 'heading' ? PAUSE_AFTER_HEADING : PAUSE_AFTER_LINE;

/** The rendered lines as one recording, with a pause after each and the time every line starts and ends. */
export function layOut(rendered: RenderedLine[], rate = RECORDING_RATE): Recording {
  const gaps = rendered.map((r) => Math.round(pauseAfter(r.line) * rate));
  const total = rendered.reduce((n, r, i) => n + r.samples.length + gaps[i], 0);
  const samples = new Float32Array(total);
  const lines: TimedLine[] = [];
  let at = 0;
  rendered.forEach((r, i) => {
    samples.set(r.samples, at);
    lines.push({ line: r.line, begin: at / rate, end: (at + r.samples.length) / rate });
    at += r.samples.length + gaps[i];
  });
  return { samples, rate, lines };
}

/** The part of a recording that holds `lines` and the pause after them, timed from its own start. */
export function slice(rec: Recording, lines: TimedLine[]): Recording {
  if (!lines.length) return { samples: new Float32Array(0), rate: rec.rate, lines: [] };
  const from = Math.round(lines[0].begin * rec.rate);
  const last = lines[lines.length - 1];
  const to = Math.min(rec.samples.length, Math.round((last.end + pauseAfter(last.line)) * rec.rate));
  const offset = from / rec.rate;
  return {
    samples: rec.samples.subarray(from, to),
    rate: rec.rate,
    lines: lines.map((l) => ({ line: l.line, begin: l.begin - offset, end: l.end - offset })),
  };
}

/** Mono MP3, the audio format every e-book reader and player takes. */
export async function encodeMp3(samples: Float32Array, rate = RECORDING_RATE, kbps = 64): Promise<Uint8Array> {
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const encoder = new Mp3Encoder(1, rate, kbps);
  const parts: Uint8Array[] = [];
  const BLOCK = 1152 * 16;
  const pcm = new Int16Array(BLOCK);
  for (let i = 0; i < samples.length; i += BLOCK) {
    const n = Math.min(BLOCK, samples.length - i);
    for (let k = 0; k < n; k++) {
      const x = Math.max(-1, Math.min(1, samples[i + k]));
      pcm[k] = x < 0 ? x * 0x8000 : x * 0x7fff;
    }
    const out = encoder.encodeBuffer(n === BLOCK ? pcm : pcm.subarray(0, n));
    if (out.length) parts.push(out.slice());
  }
  const tail = encoder.flush();
  if (tail.length) parts.push(tail.slice());
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { bytes.set(p, o); o += p.length; }
  return bytes;
}

export interface RecordedChapter {
  title: string;
  recording: Recording;
}

/**
 * The recording cut into one chapter per scene. `sceneTitles[n]` names scene
 * n; lines before the first scene heading form an opening chapter named
 * `openingTitle`.
 */
export function chaptersOf(rec: Recording, sceneTitles: string[], openingTitle: string, sceneLabel: (n: number) => string): RecordedChapter[] {
  const groups: TimedLine[][] = [];
  let current = Number.NaN;
  for (const l of rec.lines) {
    if (l.line.sceneIndex !== current) {
      groups.push([]);
      current = l.line.sceneIndex;
    }
    groups[groups.length - 1].push(l);
  }
  return groups.map((lines) => {
    const n = lines[0].line.sceneIndex;
    const title = n < 0 ? openingTitle : sceneTitles[n]?.trim() || sceneLabel(n + 1);
    return { title, recording: slice(rec, lines) };
  });
}
