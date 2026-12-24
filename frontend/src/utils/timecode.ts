/**
 * SMPTE timecode: hours:minutes:seconds:frames at a programme's frame rate.
 *
 * 23.976 and 29.97 count 24 and 30 frames to the timecode second but play a
 * thousandth slower, so their non-drop timecode runs behind the clock. Drop-frame
 * 29.97 skips the first two frame numbers of every minute but each tenth to
 * keep up, and is written with a semicolon before the frames.
 */
export interface FrameRate {
  id: string;
  /** Frames counted in a timecode second. */
  nominal: number;
  /** Frames that play in a real second. */
  perSecond: number;
  drop?: boolean;
}

export const FRAME_RATES: readonly FrameRate[] = [
  { id: '23.976', nominal: 24, perSecond: 24000 / 1001 },
  { id: '24', nominal: 24, perSecond: 24 },
  { id: '25', nominal: 25, perSecond: 25 },
  { id: '29.97', nominal: 30, perSecond: 30000 / 1001 },
  { id: '29.97-drop', nominal: 30, perSecond: 30000 / 1001, drop: true },
  { id: '30', nominal: 30, perSecond: 30 },
];

/** Frame numbers dropped in a drop-frame hour cycle: 2 a minute, but not in every tenth. */
const DROPPED = 2;
const FRAMES_PER_MINUTE = 60 * 30 - DROPPED;
const FRAMES_PER_TEN_MINUTES = 10 * 60 * 30 - 9 * DROPPED;

const pad = (n: number) => String(n).padStart(2, '0');

export function formatFrames(frames: number, rate: FrameRate): string {
  let n = Math.max(0, Math.round(frames));
  if (rate.drop) {
    const tens = Math.floor(n / FRAMES_PER_TEN_MINUTES);
    const rest = n % FRAMES_PER_TEN_MINUTES;
    n += 9 * DROPPED * tens + (rest > DROPPED ? DROPPED * Math.floor((rest - DROPPED) / FRAMES_PER_MINUTE) : 0);
  }
  const seconds = Math.floor(n / rate.nominal);
  return `${pad(Math.floor(seconds / 3600) % 24)}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}${rate.drop ? ';' : ':'}${pad(n % rate.nominal)}`;
}

/** The frame a timecode names, or null when it is not one at this rate. */
export function parseTimecode(text: string, rate: FrameRate): number | null {
  const m = text.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[:;.](\d{2})$/);
  if (!m) return null;
  const [h, min, s, f] = m.slice(1).map(Number);
  if (h > 23 || min > 59 || s > 59 || f >= rate.nominal) return null;
  const count = ((h * 60 + min) * 60 + s) * rate.nominal + f;
  if (!rate.drop) return count;
  // The two numbers drop-frame skips name no frame.
  if (min % 10 !== 0 && s === 0 && f < DROPPED) return null;
  const minutes = h * 60 + min;
  return count - DROPPED * (minutes - Math.floor(minutes / 10));
}

/** Seconds into the programme as timecode, counted from the programme's first frame. */
export const formatTimecodeAt = (seconds: number, rate: FrameRate, startFrame = 0): string =>
  formatFrames(startFrame + Math.round(seconds * rate.perSecond), rate);
