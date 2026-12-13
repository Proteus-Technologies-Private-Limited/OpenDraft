import { describe, it, expect } from 'vitest';
import { soundsLikeTyping } from './useTypingSound';

const key = (k: string, extra: Partial<KeyboardEvent> = {}) =>
  ({ key: k, ctrlKey: false, metaKey: false, altKey: false, repeat: false, isComposing: false, ...extra }) as KeyboardEvent;

describe('typing sounds', () => {
  it('sound for keys that write or erase text', () => {
    for (const k of ['a', 'Z', ' ', '.', 'é', 'Enter', 'Backspace', 'Delete', 'Tab']) expect(soundsLikeTyping(key(k))).toBe(true);
  });

  it('stay quiet for shortcuts, held keys, composition and navigation', () => {
    expect(soundsLikeTyping(key('s', { metaKey: true }))).toBe(false);
    expect(soundsLikeTyping(key('s', { ctrlKey: true }))).toBe(false);
    expect(soundsLikeTyping(key('a', { repeat: true }))).toBe(false);
    expect(soundsLikeTyping(key('a', { isComposing: true }))).toBe(false);
    for (const k of ['ArrowLeft', 'Shift', 'Escape', 'PageDown']) expect(soundsLikeTyping(key(k))).toBe(false);
  });
});
