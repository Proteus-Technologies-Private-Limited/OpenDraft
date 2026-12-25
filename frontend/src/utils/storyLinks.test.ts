import { describe, it, expect } from 'vitest';
import { Schema, type Node as PMNode } from '@tiptap/pm/model';
import type { CharacterProfile } from '../stores/editorStore';
import type { LocationEntry } from '../services/api';
import type { BibleEntry } from './storyBible';
import {
  buildStoryNames, findStoryNames, scenesNamingElement, storyElementByKey, storyNameAt,
  storyNamesSignature, type StoryNames,
} from './storyLinks';

const profile = (name: string, description = '') => ({ name, description }) as CharacterProfile;
const place = (id: string, name: string, aliases: string[] = []) => ({ id, name, aliases }) as LocationEntry;
const entry = (id: string, name: string): BibleEntry => ({ id, name, kind: 'item', description: '', links: [], characters: [] });
const names = (over: Partial<StoryNames>) => buildStoryNames({
  profiles: [], speaking: [], locations: [], headingLocations: [], bible: [], ...over,
});
const found = (text: string, over: Partial<StoryNames>) => findStoryNames(text, names(over)).map((m) => text.slice(m.from, m.to));

const block = { content: 'text*', group: 'block', attrs: { sceneNumber: { default: null } } };
const schema = new Schema({ nodes: {
  doc: { content: 'block+' }, text: { group: 'inline' },
  action: block, sceneHeading: block, character: block, dialogue: block, note: block,
} });
const doc = (...blocks: [string, string][]): PMNode => schema.node('doc', null,
  blocks.map(([type, text]) => schema.node(type, null, text ? [schema.text(text)] : [])));

describe('finding names in text', () => {
  it('finds a one-word name only where it has a capital', () => {
    expect(found('Will said WILL would, and he will.', { profiles: [profile('WILL')] })).toEqual(['Will', 'WILL']);
    expect(found('The house on the hill. The House.', { headingLocations: ['HOUSE'] })).toEqual(['House']);
  });

  it('finds longer names and Story Bible entries in any case', () => {
    expect(found('An old man turns the silver key.', { speaking: ['OLD MAN'], bible: [entry('k', 'Silver Key')] }))
      .toEqual(['old man', 'silver key']);
    expect(found('She drops the amulet.', { bible: [entry('a', 'Amulet')] })).toEqual(['amulet']);
  });

  it('takes whole names only, and the longest one', () => {
    const over = { profiles: [profile('MAYA'), profile('MAYA CHEN')] };
    expect(found('Mayapur. Maya Chen’s bag. Maya waits. Maya, Chen.', over)).toEqual(['Maya Chen', 'Maya', 'Maya']);
  });

  it('matches punctuation, quotes and line breaks inside a name', () => {
    expect(found('Mr. O’Brien and Jean-Luc.', { profiles: [profile("MR. O'BRIEN"), profile('JEAN-LUC')] }))
      .toEqual(['Mr. O’Brien', 'Jean-Luc']);
    expect(found('the silver\nkey', { bible: [entry('k', 'silver key')] })).toEqual(['silver\nkey']);
  });

  it('works in scripts without capitals and with either Turkish i', () => {
    expect(found('राम आता है। रामायण नहीं।', { profiles: [profile('राम')] })).toEqual(['राम']);
    expect(found('Işıl ile İpek.', { profiles: [profile('Işıl'), profile('İpek')] })).toEqual(['Işıl', 'İpek']);
  });

  it('ignores a single letter, and a name with no letters', () => {
    expect(found('A man. I wait. 47.', { speaking: ['A', 'I', '47', '???'] })).toEqual([]);
  });

  it('knows a cue and its profile as one character, and an alias as its location', () => {
    const index = names({
      profiles: [profile('MAYA', 'A thief')], speaking: ['MAYA', 'maya (V.O.)', 'JOE'],
      locations: [place('1', 'MAIN STREET', ['HIGH STREET'])], headingLocations: ['MAIN STREET', 'DOCKS'],
    });
    const [maya] = findStoryNames('Maya', index);
    expect(maya.element.refs).toEqual([{ kind: 'character', name: 'MAYA', profile: profile('MAYA', 'A thief') }]);
    expect(findStoryNames('Joe', index)[0].element.refs[0]).toMatchObject({ kind: 'character', profile: null });
    expect(findStoryNames('high street', index)[0].element.refs[0]).toMatchObject({ kind: 'location', name: 'MAIN STREET' });
    expect(findStoryNames('Docks', index)[0].element.refs[0]).toMatchObject({ kind: 'location', record: null });
  });

  it('puts everything one name stands for on one element', () => {
    const index = names({ locations: [place('1', 'LIGHTHOUSE')], bible: [{ ...entry('b', 'Lighthouse'), kind: 'place' }] });
    const [hit] = findStoryNames('the lighthouse', index);
    expect(hit.element.refs.map((r) => r.kind)).toEqual(['location', 'bible']);
  });
});

describe('names in the script', () => {
  const over = {
    profiles: [profile('MAYA')], locations: [place('1', 'MAIN STREET', ['HIGH STREET'])], bible: [entry('k', 'silver key')],
  };
  const script = doc(
    ['action', 'Maya before the first scene.'],
    ['sceneHeading', 'INT. KITCHEN - DAY'], ['character', 'MAYA (O.S.)'], ['dialogue', 'Where is the silver key?'],
    ['sceneHeading', 'EXT. MAIN STREET - DAY'], ['note', 'Maya should be here'], ['action', 'Rain.'],
    ['sceneHeading', 'INT. CAR - DAY'], ['action', 'High Street slides by. Maya drives.'],
  );
  const index = names(over);
  const scenes = (text: string) => scenesNamingElement(script, findStoryNames(text, index)[0].element, index);

  it('lists the scenes that name an element, at the first place each does', () => {
    expect(scenes('Maya').map((s) => [s.index, s.number, s.heading])).toEqual([[0, '1', 'INT. KITCHEN - DAY'], [2, '3', 'INT. CAR - DAY']]);
    const [first, second] = scenes('Maya').map((s) => script.textBetween(s.pos, s.pos + 4));
    expect([first, second]).toEqual(['MAYA', 'Maya']);
    expect(scenes('silver key').map((s) => s.index)).toEqual([0]);
  });

  it('counts a location under all of its names', () => {
    expect(scenes('Main Street').map((s) => s.index)).toEqual([1, 2]);
    expect(scenes('High Street').map((s) => s.index)).toEqual([1, 2]);
  });

  it('finds the name at a position, its edges included', () => {
    const at = script.child(0).nodeSize + script.child(1).nodeSize + 1;
    for (const pos of [at, at + 2, at + 4]) expect(storyNameAt(script, pos, index)).toMatchObject({ from: at, to: at + 4 });
    expect(storyNameAt(script, at + 6, index)).toBeNull();
    expect(storyNameAt(script, script.content.size + 5, index)).toBeNull();
  });
});

describe('the index', () => {
  it('has the same signature until a name is added, removed or renamed', () => {
    const before = names({ profiles: [profile('MAYA')] });
    expect(storyNamesSignature(names({ profiles: [profile('MAYA', 'Now described')] }))).toBe(storyNamesSignature(before));
    expect(storyNamesSignature(names({ profiles: [profile('MAY')] }))).not.toBe(storyNamesSignature(before));
    // The same word, but now found in any case.
    expect(storyNamesSignature(names({ bible: [entry('m', 'Maya')] }))).not.toBe(storyNamesSignature(before));
    expect(storyElementByKey(before, 'MAYA')?.name).toBe('MAYA');
    expect(storyElementByKey(before, 'JOE')).toBeNull();
  });
});
