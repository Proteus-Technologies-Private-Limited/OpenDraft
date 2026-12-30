import { expect, it } from 'vitest';
import { hasTypedText } from './draftText';

it('saves only what the writer typed', () => {
  expect(hasTypedText('new', 'old', 'old')).toBe(true);
  expect(hasTypedText('', 'old', 'old')).toBe(true);
  expect(hasTypedText('old', 'old', 'old')).toBe(false);
});

it('leaves a change made elsewhere alone unless the writer typed too', () => {
  expect(hasTypedText('old', 'old', 'from the phone')).toBe(false);
  expect(hasTypedText('typed', 'old', 'from the phone')).toBe(true);
  expect(hasTypedText('from the phone', 'old', 'from the phone')).toBe(false);
});
