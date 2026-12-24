/**
 * Short sounds the app makes itself (a key click, the end of a sprint), all
 * through one AudioContext.
 */

let context: AudioContext | null = null;

/** Schedules a sound on the shared context with `build`, which gets the time to start at. */
export function playUiSound(build: (context: AudioContext, now: number) => void): void {
  // A sound is never worth an error while writing: a context the browser will
  // not start, or has closed, just stays quiet.
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    context ??= new Ctor();
    if (context.state === 'suspended') context.resume().catch(() => {});
    build(context, context.currentTime);
  } catch {
    // Let the failed context go, so the browser does not keep its audio device.
    context?.close().catch(() => {});
    context = null;
  }
}

/**
 * Opens the context from a click. Browsers only allow sound that a click or a
 * key press started, and a timer's end is neither.
 */
export function unlockUiSound(): void {
  playUiSound(() => {});
}

/** Three soft rising notes: time is up. */
export function playChime(): void {
  playUiSound((ctx, now) => {
    [659.25, 783.99, 1046.5].forEach((frequency, i) => {
      const start = now + i * 0.22;
      const tone = ctx.createOscillator();
      tone.type = 'sine';
      tone.frequency.value = frequency;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.3, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.9);
      tone.connect(gain).connect(ctx.destination);
      tone.start(start);
      tone.stop(start + 0.95);
    });
  });
}
