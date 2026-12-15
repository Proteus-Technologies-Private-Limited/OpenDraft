/**
 * Run Lines: rehearse one part while Table Read reads the others.
 *
 * The writer (or an actor) picks a character. The read skips that
 * character's lines and stops at each of their speeches until they have said
 * it: they press Next, or, with listening on, the read moves on by itself once
 * they have spoken and gone quiet. Their lines can be shown in full, as first
 * letters only, or hidden, so they can be learnt.
 *
 * Listening only measures how loud the microphone is. No speech recognition
 * runs, nothing is recorded, and nothing leaves the device.
 */
import { getOS, isTauri } from '../platform';
import { characterKey } from '../../utils/nodeText';
import type { ReadLine } from './script';
import type { RehearsalMask } from '../../stores/voiceSettingsStore';


/** The character whose line this is, cues included; null for the narrator's lines. */
export function lineOwner(line: ReadLine): string | null {
  if (line.speaker) return line.speaker;
  if (line.kind === 'character' && line.cue) return characterKey(line.cue) || null;
  return null;
}

/**
 * The last index of the speech that starts at `start`: the run of lines that
 * all belong to `who` (cue, parentheticals and dialogue read as one turn).
 */
export function turnEnd(lines: readonly ReadLine[], start: number, who: string): number {
  let end = start;
  while (end + 1 < lines.length && lineOwner(lines[end + 1]) === who) end++;
  return end;
}

/** Characters with something to say, most lines first, then in script order. */
export function rehearsalCharacters(lines: readonly ReadLine[]): string[] {
  const counts = new Map<string, number>();
  for (const l of lines) {
    if (l.speaker && (l.kind === 'dialogue' || l.kind === 'lyrics')) {
      counts.set(l.speaker, (counts.get(l.speaker) ?? 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

/**
 * A line as it should be shown to someone learning it: in full, as the first
 * letter of each word with the rest blanked, or blanked entirely. Spaces and
 * punctuation are kept, so the shape of the line stays readable.
 */
export function maskLine(text: string, mask: RehearsalMask): string {
  if (mask === 'show') return text;
  return text.replace(/[\p{L}\p{N}\p{M}]+/gu, (word) => {
    const letters = Array.from(word);
    if (mask === 'hidden') return '_'.repeat(letters.length);
    return letters[0] + '_'.repeat(letters.length - 1);
  });
}

/** Document ranges of the rehearsed character's dialogue, to hide in the script. */
export function ownedRanges(lines: readonly ReadLine[], who: string): { from: number; to: number }[] {
  return lines
    .filter((l) => (l.kind === 'dialogue' || l.kind === 'lyrics') && l.speaker === who)
    .map((l) => ({ from: l.from, to: l.to }));
}

/** Whether this device can listen for the rehearsed lines. */
export function listeningSupported(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  // WebKitGTK in the Linux app offers no microphone to the page.
  if (isTauri() && getOS() === 'linux') return false;
  // The Android app has no microphone permission for the page (Dictation
  // uses the system recogniser there instead).
  if (isTauri() && getOS() === 'android') return false;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return !!navigator.mediaDevices?.getUserMedia && !!Ctx;
}

export interface SpeechEndOptions {
  /** RMS level (0–1) above which the microphone counts as speech. */
  threshold: number;
  /** Speech must last this long before it counts, so a cough or click doesn't. */
  minSpeechMs: number;
  /** Quiet this long after speech means the line is done. */
  silenceMs: number;
}

export const SPEECH_END_DEFAULTS: SpeechEndOptions = { threshold: 0.03, minSpeechMs: 350, silenceMs: 1200 };

/**
 * Decides when someone has said their line, from microphone levels alone.
 * Feed it a level and a timestamp for each audio frame; it returns true once
 * there has been enough speech followed by enough quiet.
 */
export function speechEndDetector(opts: SpeechEndOptions = SPEECH_END_DEFAULTS) {
  let speechStart: number | null = null;
  let spoke = 0;
  let quietSince: number | null = null;
  return (level: number, now: number): boolean => {
    if (level >= opts.threshold) {
      if (speechStart === null) speechStart = now;
      quietSince = null;
      return false;
    }
    if (speechStart !== null) {
      spoke += now - speechStart;
      speechStart = null;
    }
    if (spoke < opts.minSpeechMs) return false;
    if (quietSince === null) quietSince = now;
    return now - quietSince >= opts.silenceMs;
  };
}

/** Root-mean-square level of one frame of samples centred on 128 (getByteTimeDomainData). */
export function frameLevel(samples: Uint8Array): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = (samples[i] - 128) / 128;
    sum += v * v;
  }
  return Math.sqrt(sum / samples.length);
}

/**
 * Resolve once the microphone has heard a line said and then quiet, or when
 * `signal` aborts. The microphone is released either way. Rejects when the
 * microphone can't be opened (no permission, no device).
 */
export async function listenForLine(signal: AbortSignal, opts: SpeechEndOptions = SPEECH_END_DEFAULTS): Promise<void> {
  if (signal.aborted) return;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
  });
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  let context: AudioContext;
  try {
    context = new Ctx();
  } catch (err) {
    for (const track of stream.getTracks()) track.stop();
    throw err;
  }
  const release = () => {
    for (const track of stream.getTracks()) track.stop();
    void context.close().catch(() => {});
  };
  // Made outside a click, so WebKit may start it suspended.
  if (context.state === 'suspended') await context.resume().catch(() => {});
  if (signal.aborted) { release(); return; }
  try {
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const done = speechEndDetector(opts);
    await new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        if (signal.aborted) { clearInterval(timer); resolve(); return; }
        analyser.getByteTimeDomainData(samples);
        if (done(frameLevel(samples), performance.now())) { clearInterval(timer); resolve(); }
      }, 50);
      signal.addEventListener('abort', () => { clearInterval(timer); resolve(); }, { once: true });
    });
  } finally {
    release();
  }
}
