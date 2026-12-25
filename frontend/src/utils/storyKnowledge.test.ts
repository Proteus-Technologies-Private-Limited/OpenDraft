/** Who knows what: where a character learns an entry, and who speaks of it too soon. */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import type { BibleEntry, Knowing } from './storyBible';
import {
  firstSpokenOf, isTooSoon, knowledgeReport, knowledgeScenes, learnedAt, learnedLabel, type KnowledgeScript,
} from './storyKnowledge';

const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({
  type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }],
});
const scene = (heading: string, uid: string | null, ...lines: Array<[string, string]>): JSONContent[] => [
  T('sceneHeading', heading, uid ? { sceneUid: uid } : undefined),
  ...lines.flatMap(([who, says]) => [T('character', who), T('dialogue', says)]),
];
const script = (id: string, title: string, ...scenes: JSONContent[][]): KnowledgeScript => ({
  id, title, scenes: knowledgeScenes({ type: 'doc', content: scenes.flat() }),
});
const amulet = (...knownBy: Knowing[]): BibleEntry => ({
  id: 'a', name: 'Amulet', kind: 'secret', description: '', links: [], characters: [], knownBy,
});

const PILOT = script('s1', 'Pilot',
  scene('INT. LAB - DAY', 'u1', ['MAYA (V.O.)', 'The amulet is a fake.']),
  scene('EXT. QUAY - DAY', 'u2', ['SAM', 'Nothing here.']));
const SECOND = script('s2', 'Second',
  scene('INT. LAB - DAY', null, ['SAM', 'An amulet?']),
  scene('INT. CAFE - DAY', 'u4', ['MAYA', 'Yes.']));
const SERIES = [PILOT, SECOND];

describe('reading who says what', () => {
  it('reads both sides of dual dialogue and drops a cue’s extension', () => {
    const [only] = knowledgeScenes({ type: 'doc', content: [
      T('sceneHeading', 'INT. LAB - DAY'),
      { type: 'dualDialogue', content: [
        { type: 'dualDialogueColumn', content: [T('character', 'MAYA (O.S.)'), T('parenthetical', '(low)'), T('dialogue', 'Amulet.')] },
        { type: 'dualDialogueColumn', content: [T('character', 'SAM'), T('dialogue', 'What?')] },
      ] },
      T('action', 'The amulet glows.'), T('dialogue', 'Nobody’s line.'),
    ] });
    expect([...only.speech]).toEqual([['MAYA', ['Amulet.']], ['SAM', ['What?']]]);
  });
});

describe('where someone learns it', () => {
  it('is the start when the record names nothing', () => {
    expect(learnedAt({ character: 'MAYA' }, SERIES)).toEqual({ at: 'start' });
  });

  it('finds the script by id, or by title when the ids are another device’s', () => {
    expect(learnedAt({ character: 'M', scriptId: 's2', script: 'Old title' }, SERIES)).toEqual({ at: 'script', script: 1, scene: null });
    expect(learnedAt({ character: 'M', scriptId: 'other', script: 'Second', sceneUid: 'u4' }, SERIES)).toEqual({ at: 'script', script: 1, scene: 1 });
    expect(learnedAt({ character: 'M', scriptId: 'gone', script: 'Gone' }, SERIES)).toEqual({ at: 'missing' });
  });

  it('finds a scene that lost its id by its heading, and says when it is gone', () => {
    const at = (k: Partial<Knowing>) => learnedAt({ character: 'M', ...k }, [PILOT]);
    expect(at({ sceneUid: 'lost', heading: 'EXT. QUAY - DAY' })).toEqual({ at: 'script', script: 0, scene: 1 });
    expect(at({ sceneUid: 'lost', heading: 'EXT. MOON - DAY' })).toEqual({ at: 'missing' });
  });

  it('tells apart two scenes with one heading by their number, and does not guess', () => {
    const twice = script('s', 'Twice', scene('INT. LAB - DAY', null), scene('INT. LAB - DAY', null));
    const at = (number: string) => learnedAt({ character: 'M', heading: 'INT. LAB - DAY', number }, [twice]);
    expect(at('2')).toEqual({ at: 'script', script: 0, scene: 1 });
    expect(at('9')).toEqual({ at: 'missing' });
  });

  it('shows a scene of a script that was not read as it was last seen', () => {
    const unread: KnowledgeScript[] = [{ id: 's1', title: 'Pilot', scenes: null }, SECOND];
    expect(learnedLabel({ character: 'M', scriptId: 's1', script: 'Pilot', sceneUid: 'u2', number: '2', heading: 'EXT. QUAY - DAY' }, unread))
      .toBe('Pilot · 2 EXT. QUAY - DAY');
  });
});

describe('speaking of it too soon', () => {
  const soon = (character: string, k: Partial<Knowing>, scripts = SERIES) => {
    const knowing = { character, ...k };
    return isTooSoon(firstSpokenOf(amulet(knowing), character, scripts), learnedAt(knowing, scripts));
  };
  it('is naming it in an earlier scene or an earlier episode', () => {
    expect(soon('MAYA', { scriptId: 's1', sceneUid: 'u2' })).toBe(true);
    expect(soon('MAYA', { scriptId: 's2' })).toBe(true);
    expect(soon('SAM', { scriptId: 's2', sceneUid: 'u4' })).toBe(true);
  });
  it('is not the scene they learn it in, a later one, or anything known from the start', () => {
    expect(soon('MAYA', { scriptId: 's1', sceneUid: 'u1' })).toBe(false);
    expect(soon('SAM', { scriptId: 's1', sceneUid: 'u2' })).toBe(false);
    expect(soon('MAYA', {})).toBe(false);
    expect(soon('MAYA', { scriptId: 'gone', script: 'Gone' })).toBe(false);
  });
});

describe('the report', () => {
  it('lists who knows each entry, what to check, and who speaks of it unlisted', () => {
    const table = knowledgeReport([{
      entries: [amulet({ character: 'MAYA', scriptId: 's2', script: 'Second' }), { ...amulet(), id: 'b', knownBy: undefined }],
      scripts: SERIES,
    }]);
    expect(table.rows).toEqual([
      ['Amulet', 'Secrets', 'MAYA', 'Second', 'Pilot · 1 INT. LAB - DAY', 'Speaks of it before learning it'],
      ['Amulet', 'Secrets', 'SAM', '', 'Second · 1 INT. LAB - DAY', 'Not listed as knowing it'],
    ]);
    expect(table.summary).toBe('Entries: 1 · To check: 2');
  });
});
