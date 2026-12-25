/**
 * Table Read recorded: every line rendered in its cast voice, with the pause
 * Table Read leaves after it, handed on as plain samples.
 *
 * The recording is streamed to a sink a line at a time, so a two-hour script
 * never sits in memory as raw audio; whoever owns the sink decides how to
 * encode it. The time each line starts and ends in its part is kept, so the
 * recording can drive a talking book whose text highlights in step with it.
 */
import type { ReadLine } from './script';
import type { ReadVoicing } from './player';
import { LineNotReadError, MAX_SKIPPED_IN_A_ROW } from './types';

/** One rate for every clip, whatever each provider sent: plenty for speech. */
export const RECORDING_RATE = 24000;

/** A line's place in its part's audio, in seconds. */
export interface TimedLine {
  line: ReadLine;
  begin: number;
  end: number;
}

/** One stretch of audio: the whole read, or one scene of it. */
export interface RecordedPart {
  /** Scene number of the part's first line; -1 before the first scene heading. */
  sceneIndex: number;
  /** Seconds. */
  duration: number;
  lines: TimedLine[];
}

/** Where the samples go: mono, {@link RECORDING_RATE}, one part after another. */
export interface RecordingSink {
  startPart(sceneIndex: number, sampleRate: number): void | Promise<void>;
  samples(chunk: Float32Array, signal: AbortSignal): void | Promise<void>;
  endPart(): void | Promise<void>;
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
  /** 'read': one part for everything. 'scenes': a new part at each scene. */
  split: 'read' | 'scenes';
  sink: RecordingSink;
  signal: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  /** A line the voice would not read as written: it is left out and the recording goes on, unless it is the third in a row. */
  onSkip?: (line: ReadLine) => void;
  /** For tests: stands in for the platform's decoder. */
  decode?: (bytes: ArrayBuffer) => Promise<Float32Array>;
}

/**
 * Every line of the read, one request at a time (a speech server on the
 * writer's own machine usually has a single worker), passed on as it arrives.
 */
export async function recordRead(voicing: ReadVoicing, opts: RecordOptions): Promise<RecordedPart[]> {
  const { engine, lines } = voicing;
  if (!engine.render) throw new CannotRecordError();
  const { sink, signal } = opts;
  const decode = opts.decode ?? decodeMono;
  const parts: RecordedPart[] = [];
  let part: { sceneIndex: number; samples: number; lines: TimedLine[] } | null = null;

  const endPart = async () => {
    if (!part) return;
    await sink.endPart();
    parts.push({ sceneIndex: part.sceneIndex, duration: part.samples / RECORDING_RATE, lines: part.lines });
    part = null;
  };

  let skippedInARow = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    signal.throwIfAborted();
    opts.onProgress?.(i, lines.length);
    if (part && opts.split === 'scenes' && line.sceneIndex !== part.sceneIndex) await endPart();
    if (!part) {
      await sink.startPart(line.sceneIndex, RECORDING_RATE);
      part = { sceneIndex: line.sceneIndex, samples: 0, lines: [] };
    }
    let bytes: ArrayBuffer;
    try {
      bytes = await engine.render(line.spoken, {
        voiceId: voicing.voiceFor(line),
        style: voicing.styleFor(line),
        direction: voicing.directionFor(line),
        signal,
      });
    } catch (err) {
      if (signal.aborted || !(err instanceof LineNotReadError)) throw err;
      // Several in a row is not about one line: stop, as playback does, rather than pay for every
      // line and save an empty file.
      if (++skippedInARow >= MAX_SKIPPED_IN_A_ROW) throw err;
      opts.onSkip?.(line);
      continue;
    }
    skippedInARow = 0;
    const samples = await decode(bytes);
    signal.throwIfAborted();
    const begin = part.samples / RECORDING_RATE;
    await sink.samples(samples, signal);
    part.samples += samples.length;
    part.lines.push({ line, begin, end: part.samples / RECORDING_RATE });
    const gap = new Float32Array(Math.round((voicing.pauseAfter(line) / 1000) * RECORDING_RATE));
    await sink.samples(gap, signal);
    part.samples += gap.length;
  }
  await endPart();
  opts.onProgress?.(lines.length, lines.length);
  return parts;
}
