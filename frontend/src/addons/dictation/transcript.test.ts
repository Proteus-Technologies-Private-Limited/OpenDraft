import { expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from './settings';
import { tidyTranscript, tidiedText } from './transcript';
const names = { hints: ['Siobhan'], correct: (text: string) => text.includes('Shavon')
  ? { text: text.replace('Shavon', 'Siobhan'), changes: [{ heard: 'Shavon', name: 'Siobhan' }] } : { text, changes: [] } };
const on = { ...DEFAULT_SETTINGS, fillers: true, commands: true };

it('leaves fillers in until the writer asks', () => {
  expect(tidyTranscript('Um, she runs.', DEFAULT_SETTINGS, names)).toEqual({ text: 'Um, she runs.', changes: [], removed: [] });
});
it('leaves fillers out, matches names and reports both', () => {
  const tidied = tidyTranscript('Um, Shavon runs.', on, names);
  expect(tidied.text).toBe('Siobhan runs.');
  expect(tidiedText(tidied)).toMatch(/um.*Shavon → Siobhan/);
  expect(tidiedText({ changes: [], removed: [] })).toBe('');
});
it('takes "literal" at its word', () => {
  expect(tidyTranscript('Literal um, she runs.', on, names).text).toBe('Literal um, she runs.');
});
