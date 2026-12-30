import { afterEach, describe, expect, it } from 'vitest';
import { getSchema, type JSONContent } from '@tiptap/core';
import { block, doc as jsonDoc, testExtensions } from '../test/screenplaySchema';
import { ElementNumbers } from '../editor/extensions/ElementNumbers';
import { useEditorStore } from '../stores/editorStore';
import { actionLineFindings, countImages } from './actionLines';
import { actionLinesHealthOptions, actionLinesSwitch } from './actionLinesInput';
import { analyzeScriptHealth } from './scriptHealth';
import { healthFindingMessage } from './scriptReports';

const schema = getSchema([...testExtensions, ElementNumbers]);
const document = (...nodes: JSONContent[]) => schema.nodeFromJSON(jsonDoc(...nodes));
const found = (...nodes: JSONContent[]) => actionLineFindings(document(...nodes)).map(({ check, reference }) => [check, reference]);
const action = (text: string) => found(block('action', text));

describe('begins to', () => {
  it.each([
    ['Ana begins to run.', 'begins to run'],
    ['Ana starts running.', 'starts running'],
    ['It started to rain.', 'started to rain'],
    ['They begin slowly to climb.', 'begin slowly to climb'],
  ])('finds it in %j', (text, phrase) => {
    expect(action(text)).toEqual([['beginsTo', phrase]]);
  });

  it.each([
    'Ana starts to his feet.', 'Ana starts to the door.', 'The dog starts towards her.', 'The meeting begins.',
    'Ana starts something.', 'Ana begins morning prayers.', 'The car starts.',
    // It never gets done, so "begins" is what happens.
    'Ana begins to speak, but stops.', 'Ana begins to drink when the phone rings.', 'Ana begins to answer...',
    'Ana starts to rise -- the door slams.', 'Ana begins to stand. Stops.', 'Ana begins to stand. Then she freezes.',
    'A sign: "The show begins to run at 8".', 'A sign: “It starts to rain”.',
  ])('leaves %j alone', (text) => {
    expect(action(text)).toEqual([]);
  });

  it('leaves dialogue alone', () => {
    expect(found(block('character', 'ANA'), block('dialogue', 'It begins to hurt. Do we see him?'))).toEqual([]);
  });
});

describe('we see', () => {
  it.each([
    ['We see a gun.', 'We see'], ['Behind her, we hear glass break.', 'we hear'], ['Now we can just see the house.', 'we can just see'],
  ])('finds it in %j', (text, phrase) => {
    expect(action(text)).toEqual([['weSee', phrase]]);
  });

  it.each(['Ana sees a gun.', 'The answer we need.', 'A poster: "WE SEE YOU".'])('leaves %j alone', (text) => {
    expect(action(text)).toEqual([]);
  });
});

describe('a bare beat', () => {
  it('finds it as a parenthetical, inside dialogue and as an action line', () => {
    expect(found(block('character', 'ANA'), block('parenthetical', '(beat)'), block('dialogue', 'Fine. (a long pause) Go.'), block('action', 'She waits. A beat. He leaves.')))
      .toEqual([['bareBeat', '(beat)'], ['bareBeat', '(a long pause)'], ['bareBeat', 'A beat.']]);
  });

  it('leaves a beat that says something, and other uses of the word', () => {
    expect(found(block('character', 'ANA'), block('parenthetical', '(beat; takes the gun)'), block('dialogue', 'We beat them.'),
      block('action', 'The drummer keeps the beat. A beat as she reads it.'))).toEqual([]);
  });
});

describe('the past tense', () => {
  it('is found once a sentence, in the action only', () => {
    expect(found(block('action', 'Ana walked in and sat. She looks up. Bo “was here” is on the wall. The door closed itself.'),
      block('character', 'ANA'), block('dialogue', 'He was here.'))).toEqual([['pastTense', 'walked'], ['pastTense', 'closed']]);
  });
});

describe('a character whose name is also a verb', () => {
  const pastIn = (doc: ReturnType<typeof document>, characters: { name: string }[] = []) =>
    actionLineFindings(doc, { characters }).filter(({ check }) => check === 'pastTense').map(({ reference }) => reference);

  it('is known by the cues', () => {
    const doc = document(block('action', 'Drew up the ladder. Drew walked off.'), block('character', 'DREW (V.O.)'), block('dialogue', 'Hi.'));
    expect(pastIn(doc)).toEqual(['walked']);
  });

  it('is known by the profiles', () => {
    const doc = document(block('action', 'Rose the baker waits.'));
    expect(pastIn(doc)).toEqual(['Rose']);
    expect(pastIn(doc, [{ name: 'Rose Hart' }])).toEqual([]);
  });
});

describe('many images in one paragraph', () => {
  const crowded = 'A torch lights the cave. Six soldiers wade through the black water with their shields raised. Bats burst from the ceiling. '
    + 'The old king watches from a throne of bones. Behind the throne, a child holds a lamp. Rain runs down the far wall.';

  it('reports the paragraph once, with about how many', () => {
    expect(actionLineFindings(document(block('action', crowded)))).toMatchObject([{ check: 'manyImages', images: 6, excerpt: crowded }]);
  });

  it('counts a sentence about the same person once', () => {
    expect(countImages('Ana climbs the wall. She drops to the roof. Runs. Grabs the ladder. Then she kicks it away. Ana smiles.')).toBe(1);
  });

  it('does not split at a title or an initial', () => {
    expect(countImages('Dr. Hall opens the case. Mr. J. Smith looks in.')).toBe(2);
  });

  it('leaves a short, quick paragraph alone', () => {
    expect(action('A desk. A lamp. A gun. A phone off the hook.')).toEqual([]);
  });
});

describe('what is read', () => {
  it('points at the words, past a line break', () => {
    const doc = document({ type: 'action', content: [{ type: 'text', text: 'Rain.' }, { type: 'hardBreak' }, { type: 'text', text: 'Ana begins to run. Bo follows.' }] });
    const [finding] = actionLineFindings(doc);
    expect(doc.textBetween(finding.position, finding.position + 13)).toBe('begins to run');
    expect(finding.excerpt).toBe('Ana begins to run.');
  });
});

describe('in Script Health', () => {
  const script = document(block('sceneHeading', 'INT. BAR - NIGHT'), block('action', 'Ana begins to run.'));
  const options = { numbering: {}, sceneNumbersVisible: true, dialogueChecks: true, notes: [] };
  afterEach(() => {
    localStorage.clear();
    useEditorStore.setState({ scriptProfile: { ...useEditorStore.getState().scriptProfile, language: undefined } });
  });

  it('gives the finding its scene and a message that names the words', () => {
    const [finding, ...rest] = analyzeScriptHealth(script, { ...options, actionLines: { characters: [] } });
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ check: 'beginsTo', scene: 'INT. BAR - NIGHT', sceneNumber: '1', excerpt: 'Ana begins to run.' });
    expect(healthFindingMessage(finding)).toContain('“begins to run”');
    expect(analyzeScriptHealth(script, options)).toEqual([]);
  });

  it('is off until the writer turns it on, and remembers', () => {
    expect(actionLinesHealthOptions(script, {})).toEqual({});
    actionLinesSwitch.set(true);
    expect(actionLinesHealthOptions(script, {})).toEqual({ actionLines: { characters: [] } });
    actionLinesSwitch.set(false);
    expect(actionLinesSwitch.isOn()).toBe(false);
  });

  it('runs only on English scripts for the screen', () => {
    expect(actionLinesHealthOptions(script, { scriptTypeGroup: 'TV' }, true)).toEqual({ actionLines: { characters: [] } });
    for (const scriptTypeGroup of ['Audio', 'Stage', 'Prose', 'Comics', 'AV', 'Outline']) {
      expect(actionLinesHealthOptions(script, { scriptTypeGroup }, true)).toEqual({});
    }
    useEditorStore.setState({ scriptProfile: { ...useEditorStore.getState().scriptProfile, language: 'fr' } });
    expect(actionLinesHealthOptions(script, {}, true)).toEqual({});
  });
});
