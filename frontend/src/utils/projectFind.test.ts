/** Find in Every Script counts the matches Find & Replace counts, so a hit opens in its place. */
import { describe, expect, it } from 'vitest';
import { block, doc, pmDoc } from '../test/screenplaySchema';
import { findAllMatches, matchStarts } from '../editor/searchMap';
import { useProjectFindStore } from '../stores/projectFindStore';
import { findInLines, hitIndex, scriptLines } from './projectFind';

const ask = (term: string, matchCase = false, wholeWord = false) => ({ term, matchCase, wholeWord });

const script = doc(
  block('action', 'Fade in on the harbour.'),
  block('sceneHeading', 'INT. HARBOUR OFFICE - NIGHT'),
  { type: 'action', content: [{ type: 'text', text: 'The har' }, { type: 'text', text: 'bour', marks: [{ type: 'bold' }] }, { type: 'hardBreak' }, { type: 'text', text: 'sleeps.' }] },
  block('character', 'MAYA (V.O.)'),
  block('dialogue', 'Harbour, harbour.'),
  { type: 'action' },
  { type: 'dualDialogue', content: [
    { type: 'dualDialogueColumn', content: [block('character', 'SAM'), block('dialogue', 'Harbour!')] },
    { type: 'dualDialogueColumn', content: [block('character', 'MAYA'), block('dialogue', 'Harbour?')] },
  ] },
  block('dialogue', 'Harbour, then.'),
  { type: 'customElement', attrs: { customTypeId: 'panel', customLabel: 'Panel' }, content: [{ type: 'text', text: 'A harbour at dawn.' }] },
);

describe('find in a saved script', () => {
  it('says which scene, element and speaker each hit is in', () => {
    const hits = findInLines(scriptLines(script), ask('harbour'));
    expect(hits.map((h) => [h.line.scene, h.line.customLabel ?? h.line.element, h.line.speaker, h.offset])).toEqual([
      ['', 'action', '', 15],
      ['INT. HARBOUR OFFICE - NIGHT', 'sceneHeading', '', 5],
      ['INT. HARBOUR OFFICE - NIGHT', 'action', '', 4],
      ['INT. HARBOUR OFFICE - NIGHT', 'dialogue', 'MAYA', 0],
      ['INT. HARBOUR OFFICE - NIGHT', 'dialogue', 'MAYA', 9],
      ['INT. HARBOUR OFFICE - NIGHT', 'dialogue', 'SAM', 0],
      ['INT. HARBOUR OFFICE - NIGHT', 'dialogue', 'MAYA', 0],
      ['INT. HARBOUR OFFICE - NIGHT', 'dialogue', '', 0],
      ['INT. HARBOUR OFFICE - NIGHT', 'Panel', '', 2],
    ]);
  });

  it('finds what Find & Replace finds in the open script, in the same order', () => {
    const open = pmDoc(script);
    for (const query of [ask('harbour'), ask('Harbour', true), ask('har', false, true), ask('a'), ask('harboursleeps')]) {
      const hits = findInLines(scriptLines(script), query);
      const matches = findAllMatches(open, query.term, query.matchCase, query.wholeWord);
      expect(hits.map((h) => [h.line.text, h.offset])).toEqual(matches.map((m) => {
        const at = open.resolve(m.from);
        return [at.parent.textContent, at.parentOffset];
      }));
      hits.forEach((h) => expect(hitIndex(open, matches, { index: h.index, text: h.line.text, offset: h.offset })).toBe(h.index));
    }
  });

  it('reads a script with nothing in it', () => {
    expect(scriptLines(null)).toEqual([]);
    expect(findInLines(scriptLines(doc()), ask('a'))).toEqual([]);
    expect(findInLines(scriptLines(script), ask(''))).toEqual([]);
  });
});

describe('landing on a hit in a script changed since', () => {
  const matchesIn = (d: ReturnType<typeof pmDoc>) => findAllMatches(d, 'harbour', false, false);

  it('follows the line to where it is now', () => {
    const now = pmDoc(doc(block('action', 'New harbour.'), block('action', 'Old harbour.')));
    expect(hitIndex(now, matchesIn(now), { index: 0, text: 'Old harbour.', offset: 4 })).toBe(1);
  });

  it('takes the match in its place when the line is gone, and none when there is none', () => {
    const now = pmDoc(doc(block('action', 'New harbour.')));
    expect(hitIndex(now, matchesIn(now), { index: 3, text: 'Old harbour.', offset: 4 })).toBe(0);
    expect(hitIndex(now, [], { index: 3, text: 'Old harbour.', offset: 4 })).toBe(-1);
  });

  it('is forgotten when another script opens instead', () => {
    const store = useProjectFindStore.getState();
    const landing = { ...ask('harbour'), index: 0, text: 'x', offset: 0, scriptId: 'ep2', ready: false };
    store.setLanding(landing);
    store.scriptLoaded('ep2');
    expect(useProjectFindStore.getState().landing?.ready).toBe(true);
    store.setLanding(landing);
    store.scriptLoaded('ep5');
    expect(useProjectFindStore.getState().landing).toBeNull();
  });

  it('is dropped when its script could not be opened, unless it is there already', () => {
    const store = useProjectFindStore.getState();
    const landing = { ...ask('harbour'), index: 0, text: 'x', offset: 0, scriptId: 'ep2', ready: false };
    store.setLanding(landing);
    store.dropLanding('ep3');
    expect(useProjectFindStore.getState().landing).not.toBeNull();
    store.dropLanding('ep2');
    expect(useProjectFindStore.getState().landing).toBeNull();
    store.setLanding(landing);
    store.scriptLoaded('ep2');
    store.dropLanding('ep2');
    expect(useProjectFindStore.getState().landing?.ready).toBe(true);
    expect(useProjectFindStore.getState().loaded).toBe('ep2');
    store.setLanding(null);
  });
});

describe('matching', () => {
  it('finds whole words in scripts beyond a-z', () => {
    expect(matchStarts('кот, котёнок, кот', 'кот', false, true)).toEqual([0, 14]);
    expect(matchStarts('Le café, la cafétéria', 'café', false, true)).toEqual([3]);
    expect(matchStarts('कमल कमला', 'कमल', false, true)).toEqual([0]);
  });

  it('takes a whole term that starts or ends with punctuation', () => {
    expect(matchStarts('MAYA (V.O.) and John’s', '(V.O.)', false, true)).toEqual([5]);
    expect(matchStarts('MAYA (V.O.) and John’s', '’s', false, true)).toEqual([20]);
  });

  it('keeps its place after a letter that grows in lower case', () => {
    expect(matchStarts('İİ İstanbul liman', 'liman', false, false)).toEqual([12]);
    expect(findAllMatches(pmDoc(doc(block('action', 'İİ liman'))), 'liman', false, false)).toEqual([{ from: 4, to: 9 }]);
  });
});
