import { expect, it, vi } from 'vitest';
import { removeFillers } from './fillers';
const clean = (text: string, language = 'en', keep: string[] = []) => removeFillers(text, language, keep).text;

it.each([
  ['Um, she runs.', 'She runs.'],
  ['She, um, runs.', 'She runs.'],
  ['She um runs.', 'She runs.'],
  ['She uh, runs, erm.', 'She runs.'],
  ['Eggs, uh milk.', 'Eggs, milk.'],
  ["No, um, I won't.", "No, I won't."],
  ["No, um, uh, I won't.", "No, I won't."],
  ['When he left, um, she cried.', 'When he left, she cried.'],
  ['When he left um, she cried.', 'When he left, she cried.'],
  ['She opens the, uh, door.', 'She opens the door.'],
  ['She opens the, uh door.', 'She opens the door.'],
  ['I’m, um, late.', 'I’m late.'],
  ['The drum, um — stops.', 'The drum — stops.'],
  ['A bum uh waits.', 'A bum waits.'],
  ['Um, uh, the door opens.', 'The door opens.'],
  ['She, um, uh, runs.', 'She runs.'],
  ['She runs. Um. He stops. Uhh, they wait.', 'She runs. He stops. They wait.'],
  ["It's... um... a door.", "It's... a door."],
  ["It's um... a door.", "It's... a door."],
  ['A door — um — opens.', 'A door — opens.'],
  ['"Um, no," he says.', '"No," he says.'],
  ['um new scene', 'new scene'],
  ['character, um, Sarah', 'character Sarah'],
  ['Um, iPhone rings.', 'iPhone rings.'],
])('leaves the filler out of %j', (heard, wanted) => expect(clean(heard)).toBe(wanted));

it.each([
  'Uh-huh.', 'Uh huh, sure.', 'Uh-oh.', 'Uh oh, he saw us.', 'Uh uh.', 'Um hmm.', 'Um?', 'Um.', 'Uh, um...',
  'They rush her to the ER.', "Get 'er done.", 'Get ’er done.', "Tell 'um.", 'To err is human.',
  'Hmm, ah, oh.', 'He was, like, you know, tall.', 'The umbrella hummed.', 'He said "um" twice.', 'Dr. Um waits.', 'We met Um there.', 'That that had had.',
])('keeps every word of %j', (heard) => expect(removeFillers(heard, 'en')).toEqual({ text: heard, removed: [] }));

it('keeps a word that is a name in the script', () => {
  expect(clean('Um, sits down.', 'en', ['Detective Um'])).toBe('Um, sits down.');
});

it.each([
  ['de', 'Ähm, er kommt um drei.', 'Er kommt um drei.'],
  ['fr', 'Elle, euh, court.', 'Elle court.'],
  ['es', 'Ehm, ella corre, ¿eh?', 'Ella corre, ¿eh?'],
  ['it', 'Lei, ehm, corre.', 'Lei corre.'],
  ['pt', 'Um homem, ahn, corre.', 'Um homem, corre.'],
  ['pl', 'Ona, yyy, biegnie.', 'Ona biegnie.'],
  ['ja', 'えーと、彼女は走る。', '彼女は走る。'],
  ['ja', '彼女は、えっと、走る。', '彼女は、走る。'],
  ['ja', 'えっと思った。', 'えっと思った。'],
  ['ja', 'あの人は走る。', 'あの人は走る。'],
])('knows the fillers of %s: %j', (language, heard, wanted) => expect(clean(heard, language)).toBe(wanted));

it('says what it left out, and leaves an unlisted language alone', () => {
  expect(removeFillers('Um, she, uh, runs.', 'en').removed).toEqual(['um', 'uh']);
  expect(clean('Um, she runs.', 'nl')).toBe('Um, she runs.');
});

it('uses no lookbehind, which Safari before 16.4 cannot read', () => {
  const Native = RegExp;
  const built: string[] = [];
  vi.stubGlobal('RegExp', class extends Native {
    constructor(source: string | RegExp, flags?: string) { super(source, flags); built.push(String(source)); }
  });
  try { expect(clean('She, um, runs.')).toBe('She runs.'); } finally { vi.unstubAllGlobals(); }
  expect(built.length).toBeGreaterThan(0);
  expect(built.filter((source) => /\(\?<[=!]/.test(source))).toEqual([]);
});
