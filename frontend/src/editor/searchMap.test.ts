/**
 * Find limited to where it should look: one kind of element, and one
 * character's lines.
 */
import { describe, it, expect } from 'vitest';
import { block, doc, pmDoc } from '../test/screenplaySchema';
import { findAllMatches, scriptElements, scriptSpeakers } from './searchMap';

const script = pmDoc(doc(
  block('sceneHeading', 'INT. HARBOUR - NIGHT'),
  block('action', 'Maya waits by the harbour.'),
  block('character', 'MAYA'),
  block('dialogue', 'The harbour is empty.'),
  block('character', 'SAM (V.O.)'),
  block('parenthetical', '(at the harbour)'),
  block('dialogue', 'Not for long.'),
  block('action', 'A light on the harbour.'),
  block('character', 'MAYA (CONT’D)'),
  block('dialogue', 'Harbour lights.'),
  {
    type: 'dualDialogue',
    content: [
      { type: 'dualDialogueColumn', content: [block('character', 'SAM'), block('dialogue', 'Harbour!')] },
      { type: 'dualDialogueColumn', content: [block('character', 'MAYA'), block('dialogue', 'Harbour?')] },
    ],
  },
));
const textAt = (m: { from: number; to: number }) => script.textBetween(m.from, m.to);
const blockOf = (m: { from: number }) => script.resolve(m.from).parent.textContent;

describe('find within a kind of element', () => {
  it('finds everywhere by default', () => {
    expect(findAllMatches(script, 'harbour', false, false)).toHaveLength(8);
  });

  it('keeps to one element', () => {
    const inAction = findAllMatches(script, 'harbour', false, false, { element: 'action', speaker: null });
    expect(inAction.map(blockOf)).toEqual(['Maya waits by the harbour.', 'A light on the harbour.']);
    expect(findAllMatches(script, 'harbour', false, false, { element: 'sceneHeading', speaker: null }).map(textAt)).toEqual(['HARBOUR']);
  });

  it('keeps to one character’s dialogue, whatever the cue’s extension, in dual dialogue too', () => {
    const maya = findAllMatches(script, 'harbour', false, false, { element: 'dialogue', speaker: 'MAYA' });
    expect(maya.map(blockOf)).toEqual(['The harbour is empty.', 'Harbour lights.', 'Harbour?']);
    const sam = findAllMatches(script, 'harbour', false, false, { element: 'dialogue', speaker: 'SAM' });
    expect(sam.map(blockOf)).toEqual(['Harbour!']);
  });

  it('takes all of a character’s lines, parentheticals included, when no element is chosen', () => {
    const sam = findAllMatches(script, 'harbour', false, false, { element: null, speaker: 'SAM' });
    expect(sam.map(blockOf)).toEqual(['(at the harbour)', 'Harbour!']);
  });

  it('offers the script’s elements and speakers', () => {
    expect(scriptElements(script)).toEqual(['sceneHeading', 'action', 'character', 'dialogue', 'parenthetical']);
    expect(scriptSpeakers(script)).toEqual(['MAYA', 'SAM']);
  });
});
