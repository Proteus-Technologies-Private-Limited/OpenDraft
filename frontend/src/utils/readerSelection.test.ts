import { describe, expect, it } from 'vitest';
import { trimmedQuote } from './readerSelection';

describe('trimmedQuote', () => {
  it('drops the space around the words and says where they start', () => {
    expect(trimmedQuote('Not here. Not now.', 9, 18)).toEqual({ text: 'Not now.', start: 10 });
    expect(trimmedQuote('Not here.', 3, 4)).toBeNull();
    expect(trimmedQuote('Not here.', 2, 2)).toBeNull();
  });

  it('stops at the length the server takes, never inside a character', () => {
    expect(trimmedQuote('a'.repeat(600), 0, 600)?.text).toHaveLength(500);
    expect(trimmedQuote(`${'a'.repeat(499)}😀b`, 0, 502)?.text).toBe('a'.repeat(499));
  });
});
