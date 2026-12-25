const RATE = 16_000;
/** Whisper hears 30 seconds at a time and drops the rest. */
const MAX = 29 * RATE;
/** How far back from there to look for a pause to cut at. */
const LOOK_BACK = 10 * RATE;
const FRAME = RATE / 5;

/** Cut 16 kHz speech into parts short enough for Whisper, each at the quietest moment near its end. */
export function speechParts(audio: Float32Array): Float32Array[] {
  const parts: Float32Array[] = [];
  let from = 0;
  while (audio.length - from > MAX) {
    let cut = from + MAX;
    let quietest = Infinity;
    for (let at = from + MAX - LOOK_BACK; at + FRAME <= from + MAX; at += FRAME / 2) {
      let energy = 0;
      for (let i = at; i < at + FRAME; i++) energy += audio[i] * audio[i];
      if (energy < quietest) { quietest = energy; cut = at + FRAME / 2; }
    }
    parts.push(audio.slice(from, cut));
    from = cut;
  }
  parts.push(audio.slice(from));
  return parts;
}
