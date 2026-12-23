/**
 * Table Read recorded to a file: every line rendered in its cast voice, with
 * the pause Table Read leaves after it, and encoded as MP3 as it is read.
 *
 * Only one line's samples are held at a time: each line goes straight into
 * the MP3 encoder of its part (the whole read, or its scene for a talking
 * book), so a two-hour script costs its encoded size, not its raw audio. The
 * time each line starts and ends is kept, so the recording can drive a
 * talking book whose text highlights in step with it (utils/talkingBookEpub).
 */
import type { ReadLine } from './script';
import type { ReadVoicing } from './player';
import { createMp3Stream, type Mp3Stream } from './mp3Encoder';

/** One rate for every clip, whatever each provider sent: plenty for speech. */
export const RECORDING_RATE = 24000;

/** A line's place in its part's audio, in seconds. */
export interface TimedLine {
  line: ReadLine;
  begin: number;
  end: number;
}

/** One MP3: the whole read, or one scene of it. */
export interface RecordedPart {
  /** Scene number of the part's first line; -1 before the first scene heading. */
  sceneIndex: number;
  audio: Uint8Array;
  /** Seconds. */
  duration: number;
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
  if (buffer.numberOfChannels === 1) return buffer.getChannelData(0);
  const out = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] += ch[i] / buffer.numberOfChannels;
  }
  return out;
}

export interface RecordOptions {
  /** 'read': one MP3 for everything. 'scenes': a new MP3 at each scene. */
  split: 'read' | 'scenes';
  signal: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  /** For tests: stand in for the platform's decoder and the MP3 encoder. */
  decode?: (bytes: ArrayBuffer) => Promise<Float32Array>;
  encoder?: (rate: number) => Promise<Mp3Stream>;
}

/**
 * Every line of the read, one request at a time (a speech server on the
 * writer's own machine usually has a single worker), encoded as it arrives.
 */
export async function recordRead(voicing: ReadVoicing, opts: RecordOptions): Promise<RecordedPart[]> {
  const { engine, lines } = voicing;
  if (!engine.render) throw new CannotRecordError();
  const decode = opts.decode ?? decodeMono;
  const encoder = opts.encoder ?? createMp3Stream;
  const parts: RecordedPart[] = [];
  let part: { sceneIndex: number; stream: Mp3Stream; samples: number; lines: TimedLine[] } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    opts.signal.throwIfAborted();
    opts.onProgress?.(i, lines.length);
    if (part && opts.split === 'scenes' && line.sceneIndex !== part.sceneIndex) {
      parts.push(finish(part));
      part = null;
    }
    part ??= { sceneIndex: line.sceneIndex, stream: await encoder(RECORDING_RATE), samples: 0, lines: [] };
    const bytes = await engine.render(line.spoken, {
      voiceId: voicing.voiceFor(line),
      style: voicing.styleFor(line),
      signal: opts.signal,
    });
    const samples = await decode(bytes);
    const begin = part.samples / RECORDING_RATE;
    await part.stream.push(samples, opts.signal);
    part.samples += samples.length;
    part.lines.push({ line, begin, end: part.samples / RECORDING_RATE });
    const gap = new Float32Array(Math.round((voicing.pauseAfter(line) / 1000) * RECORDING_RATE));
    await part.stream.push(gap, opts.signal);
    part.samples += gap.length;
  }
  if (part) parts.push(finish(part));
  opts.onProgress?.(lines.length, lines.length);
  return parts;
}

function finish(part: { sceneIndex: number; stream: Mp3Stream; samples: number; lines: TimedLine[] }): RecordedPart {
  return { sceneIndex: part.sceneIndex, audio: part.stream.finish(), duration: part.samples / RECORDING_RATE, lines: part.lines };
}
