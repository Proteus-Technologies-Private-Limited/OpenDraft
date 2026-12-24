import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
// @ts-expect-error — typo-js has no type declarations
import Typo from 'typo-js';
import { collectNames, correctNames, type ScriptName } from './names';

const dictionary = (ext: string) => readFileSync(new URL(`../../../../public/dictionaries/en_US.${ext}`, import.meta.url), 'utf8');
const typo = new Typo('en_US', dictionary('aff'), dictionary('dic'));
const isWord = (word: string): boolean => typo.check(word.replace(/’/g, "'"));
const noDictionary = () => true;

const list = (...names: (string | [string, string])[]): ScriptName[] =>
  names.map((n) => typeof n === 'string' ? { name: n } : { name: n[0], say: n[1] });
const fix = (text: string, names: ScriptName[], known = isWord) => correctNames(text, names, known).text;

describe('correctNames', () => {
  it.each([
    ['Kaylin looks away.', 'Kaelen looks away.', list('Kaelen')],
    ['Marcus and Zylar run.', 'Marcus and Zylah run.', list('Marcus', 'Zylah')],
    ['Revindra opens the door.', 'Ravindra opens the door.', list('Ravindra')],
    ['We meet Theo Dora later.', 'We meet Theodora later.', list('Theodora')],
    ['He waits at Land Fair Station.', 'He waits at Llanfair Station.', list('Llanfair Station')],
    ['She drives to blackwater quay.', 'She drives to Blackwater Quay.', list('Blackwater Quay')],
    ['That is Kaylin’s coat.', 'That is Kaelen’s coat.', list('Kaelen')],
    ['zoe waves.', 'Zoë waves.', list('Zoë')],
    ['Then Burn looks up at Burne.', 'Then Burn looks up at Byrne.', list('Detective Byrne')],
  ])('%s', (heard, expected, names) => expect(fix(heard, names)).toBe(expected));

  it('uses the pronunciation from the profile', () => {
    const names = list(['Siobhan', 'shiv-AWN'], ['Blackwater Quay', 'black-water KEE']);
    expect(fix('Shivon walks in.', names)).toBe('Siobhan walks in.');
    expect(fix('character Shavan', names)).toBe('character Siobhan');
    expect(fix('She drives to blackwater key.', names)).toBe('She drives to Blackwater Quay.');
    expect(fix('Shivon walks in.', list('Siobhan'))).toBe('Shivon walks in.');
  });

  it('leaves ordinary words alone', () => {
    const names = list('Will', 'Mary', 'Marc', 'Rose', 'Guard', 'Art', 'Byrne', 'Siobhan Byrne');
    for (const text of [
      'I will marry you.', 'Marry me.', 'Mark the door.', 'She rose from the bed.', 'The guard falls.', 'Modern art. Burn it all down.',
      'We need to talk about what happened last night.',
    ]) expect(fix(text, names)).toBe(text);
  });

  it('changes a real name only when it sounds the same', () => {
    expect(fix('I met Mark today.', list('Marc'))).toBe('I met Marc today.');
    expect(fix('Sarah waits.', list('Sara'))).toBe('Sara waits.');
    expect(fix('I met Mary today.', list('Marie'))).toBe('I met Mary today.');
    expect(fix('I met Karen today.', list('Kareem'))).toBe('I met Karen today.');
  });

  it('keeps a name the script also has', () => {
    expect(fix('Sarah hugs Sara.', list('Sara', 'Sarah'))).toBe('Sarah hugs Sara.');
  });

  it.each([
    ['We met Dan at the bar.', 'Dana'], ['I saw Tom as he left.', 'Tomas'], ['We called Al and Beth.', 'Alana'],
    ['They put Max in the car.', 'Maxine'], ['She looks at the adora.', 'Theodora'], ['Then Zyl at the door.', 'Zylat'],
  ])('does not swallow the ordinary word in: %s', (text, name) => {
    expect(fix(text, list(name))).toBe(text);
    expect(fix(text, list([name, name]))).toBe(text);
  });

  it('does not take one place for another', () => {
    expect(fix('We drive to Blackwater Bay.', list('Blackwater Quay'))).toBe('We drive to Blackwater Bay.');
    expect(fix('Then Kaelen, wary, turns. Kaelen wary of him.', list('Kaelen Ward'))).toBe('Then Kaelen, wary, turns. Kaelen wary of him.');
  });

  it('does not join words across punctuation', () => {
    expect(fix('Stop the. Adora is here.', list('Theodora'))).toBe('Stop the. Adora is here.');
  });

  it('only trusts capitals inside a sentence without a dictionary', () => {
    const names = list('Marc');
    expect(fix('I met Mark today.', names, noDictionary)).toBe('I met Marc today.');
    expect(fix('Mark my words, mark them.', names, noDictionary)).toBe('Mark my words, mark them.');
  });

  it('lists what it changed, and nothing when it changed nothing', () => {
    expect(correctNames('Kaylin and Zylah.', list('Kaelen', 'Zylah'), isWord).changes).toEqual([{ heard: 'Kaylin', name: 'Kaelen' }]);
    expect(correctNames('Hello there.', list('Kaelen'), isWord)).toEqual({ text: 'Hello there.', changes: [] });
    expect(correctNames('Hello there.', [], isWord)).toEqual({ text: 'Hello there.', changes: [] });
  });
});

describe('collectNames', () => {
  const block = (type: string, text: string) => ({ type, content: [{ type: 'text', text }] });
  const names = (content: object[], rest = {}) => collectNames({ doc: { type: 'doc', content }, ...rest }, isWord);

  it('reads cues and headings, most used first, characters before places', () => {
    expect(names([
      block('sceneHeading', 'INT. LLANFAIR STATION - DAY'),
      block('character', 'AOIFE (V.O.)'),
      block('character', 'KAELEN'), block('character', 'KAELEN (CONT’D)'),
      block('sceneHeading', 'INT. KITCHEN - NIGHT'),
    ]).map((n) => n.name)).toEqual(['Kaelen', 'Aoife', 'Llanfair Station']);
  });

  it('finds cues in dual dialogue and splits shared cues', () => {
    expect(names([
      { type: 'dualDialogue', content: [{ type: 'dualDialogueColumn', content: [block('character', 'ZYLAH/NADIA')] }] },
      block('character', 'GUARD #2'),
    ]).map((n) => n.name)).toEqual(['Zylah', 'Nadia', 'Guard']);
  });

  it('spells a name the way the prose does', () => {
    expect(names([
      block('action', 'DR. MCCOY enters. Dr. McCoy sits.'), block('character', 'DR. MCCOY'), block('character', "O'BRIEN"),
    ]).map((n) => n.name)).toEqual(['Dr. McCoy', "O'Brien"]);
  });

  it('adds profile names and pronunciations', () => {
    expect(names([], {
      characters: [{ name: 'SIOBHAN', pronunciation: 'shiv-AWN' }],
      locations: [{ name: 'LLANFAIR', aliases: ['THE VALLEY'], pronunciation: 'THLAN-vire' }, { name: 'KITCHEN' }],
    })).toEqual([
      { name: 'Siobhan', say: 'shiv-AWN' }, { name: 'Llanfair', say: 'THLAN-vire' }, { name: 'The Valley', say: 'THLAN-vire' },
    ]);
  });
});
