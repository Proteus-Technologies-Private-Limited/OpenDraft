/**
 * MP3 encoding for Table Read exports, fed a line at a time.
 *
 * The only module that knows which encoder is used, so it can be replaced
 * (another library, a worker, a plugin) without touching the export. The
 * encoder is LAME's JavaScript port, `@breezystack/lamejs` (LGPL-3.0): it is
 * loaded on demand into a chunk of its own, used unmodified, and credited in
 * THIRD-PARTY-NOTICES.md.
 */

export interface Mp3Stream {
  /** Encode more audio. Yields to the page between blocks, and stops when `signal` aborts. */
  push(samples: Float32Array, signal?: AbortSignal): Promise<void>;
  /** The whole MP3. The stream cannot be used after this. */
  finish(): Uint8Array;
}

/** Samples per block: about 0.4 s at 24 kHz, so the page never waits long for the encoder. */
const BLOCK = 1152 * 8;

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** A mono MP3 encoder at `rate`. */
export async function createMp3Stream(rate: number, kbps = 64): Promise<Mp3Stream> {
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const encoder = new Mp3Encoder(1, rate, kbps);
  const parts: Uint8Array[] = [];
  const pcm = new Int16Array(BLOCK);
  return {
    async push(samples, signal) {
      for (let i = 0; i < samples.length; i += BLOCK) {
        signal?.throwIfAborted();
        const n = Math.min(BLOCK, samples.length - i);
        for (let k = 0; k < n; k++) {
          const x = Math.max(-1, Math.min(1, samples[i + k]));
          pcm[k] = x < 0 ? x * 0x8000 : x * 0x7fff;
        }
        const out = encoder.encodeBuffer(n === BLOCK ? pcm : pcm.subarray(0, n));
        if (out.length) parts.push(out.slice());
        if (i + BLOCK < samples.length) await nextTask();
      }
    },
    finish() {
      const tail = encoder.flush();
      if (tail.length) parts.push(tail.slice());
      const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let o = 0;
      for (const p of parts) { bytes.set(p, o); o += p.length; }
      parts.length = 0;
      return bytes;
    },
  };
}
