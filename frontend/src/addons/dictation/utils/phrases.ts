/** Cuts a stream of microphone audio into phrases, from how likely each frame is to be speech. */

export const SAMPLE_RATE = 16_000;
/** The speech detector reads 32 ms at a time. */
export const FRAME = 512;
const frames = (ms: number) => Math.round((ms * SAMPLE_RATE) / 1000 / FRAME);

const SPEECH = 0.5;
/** Quiet word endings score lower than a word's start. */
const STILL_SPEECH = 0.35;
/** Audio kept from before the first speech, so a soft first consonant is not lost. */
const LEAD_IN = frames(320);
const LEAD_OUT = frames(320);
/** Less speech than this is a cough or a click. */
const MIN_SPEECH = frames(250);
/** Whisper reads 30 seconds at most, so a long phrase takes any small gap, and then none. */
const LONG_PHRASE = frames(20_000);
const SHORT_GAP = frames(200);
const MAX_PHRASE = frames(28_000);

export type PhraseEvent =
  | { kind: 'speech' }
  /** It was not speech after all. */
  | { kind: 'dropped' }
  | { kind: 'phrase'; audio: Float32Array };

export interface PhraseCutter {
  /** One frame, which the cutter keeps, and its speech probability. */
  push(frame: Float32Array, probability: number): PhraseEvent | null;
  /** The microphone is off: end the phrase under way. */
  flush(): PhraseEvent | null;
}

export function createPhraseCutter(pauseMs: number): PhraseCutter {
  const pause = frames(pauseMs);
  let kept: Float32Array[] = [];
  let speaking = false;
  let spoken = 0;
  let quiet = 0;

  const end = (): PhraseEvent => {
    const enough = spoken >= MIN_SPEECH;
    const clip = kept.slice(0, kept.length - Math.max(0, quiet - LEAD_OUT));
    // What follows the clip can still be the lead-in of the next phrase.
    kept = quiet ? kept.slice(-Math.min(LEAD_IN, quiet)) : [];
    speaking = false;
    spoken = quiet = 0;
    if (!enough) return { kind: 'dropped' };
    const audio = new Float32Array(clip.length * FRAME);
    clip.forEach((frame, i) => audio.set(frame, i * FRAME));
    return { kind: 'phrase', audio };
  };

  return {
    push(frame, probability) {
      kept.push(frame);
      if (!speaking) {
        if (probability < SPEECH) {
          if (kept.length > LEAD_IN) kept.shift();
          return null;
        }
        speaking = true;
        spoken = 1;
        return { kind: 'speech' };
      }
      if (probability >= STILL_SPEECH) { spoken++; quiet = 0; } else quiet++;
      const gap = kept.length >= LONG_PHRASE ? Math.min(pause, SHORT_GAP) : pause;
      return quiet >= gap || kept.length >= MAX_PHRASE ? end() : null;
    },
    flush: () => (speaking ? end() : null),
  };
}

/**
 * Turns microphone audio at the device's own rate into 16 kHz frames. Each
 * output sample is the mean of the input it covers, which also filters out
 * most of what 16 kHz cannot carry.
 */
export function createFramer(rate: number): (samples: Float32Array) => Float32Array[] {
  const step = rate / SAMPLE_RATE;
  let frame = new Float32Array(FRAME);
  let filled = 0;
  let sum = 0;
  /** Input samples, counted in fractions, that the current output sample still needs. */
  let need = step;
  return (samples) => {
    const out: Float32Array[] = [];
    for (const sample of samples) {
      let left = 1;
      while (left >= need) {
        sum += sample * need;
        left -= need;
        frame[filled++] = sum / step;
        sum = 0;
        need = step;
        if (filled === FRAME) {
          out.push(frame);
          frame = new Float32Array(FRAME);
          filled = 0;
        }
      }
      sum += sample * left;
      need -= left;
    }
    return out;
  };
}
