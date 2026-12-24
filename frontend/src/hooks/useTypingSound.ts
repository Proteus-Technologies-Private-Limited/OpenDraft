import { useEffect } from 'react';
import { playUiSound } from '../utils/uiSound';

/** Keys that put text on the page or take it off: the ones a typewriter would sound. */
export function soundsLikeTyping(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'repeat' | 'isComposing'>): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.isComposing) return false;
  return e.key.length === 1 || e.key === 'Enter' || e.key === 'Backspace' || e.key === 'Delete' || e.key === 'Tab';
}

function click(heavy: boolean): void {
  playUiSound((context, now) => {
    const length = Math.floor(context.sampleRate * (heavy ? 0.05 : 0.025));
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
    const source = context.createBufferSource();
    source.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = (heavy ? 900 : 2200) + Math.random() * 400;
    const gain = context.createGain();
    gain.gain.value = heavy ? 0.5 : 0.35;
    source.connect(filter).connect(gain).connect(context.destination);
    source.start(now);
  });
}

/** Plays a soft key click for each key typed into `target` while `on`. */
export function useTypingSound(target: HTMLElement | null | undefined, on: boolean): void {
  useEffect(() => {
    if (!on || !target) return;
    const onKey = (e: KeyboardEvent) => {
      if (soundsLikeTyping(e)) click(e.key === 'Enter');
    };
    target.addEventListener('keydown', onKey);
    return () => target.removeEventListener('keydown', onKey);
  }, [target, on]);
}
