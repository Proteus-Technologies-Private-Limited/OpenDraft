import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import { testSchema } from '../test/screenplaySchema';
import { SYSTEM_TEMPLATES } from '../stores/formattingTemplateStore';
import { ONE_HOUR_DRAMA_TEMPLATE } from '../stores/templates/oneHourDramaTemplate';
import { exportFountain } from './fountainExporter';
import { hasSceneLines, newScriptContent, outlineToScript, readOutline } from './treatmentToScript';

const text = (t: string): JSONContent[] => t.split('\n').flatMap((line, i): JSONContent[] =>
  [...(i ? [{ type: 'hardBreak' }] : []), { type: 'text', text: line }]);
const h = (level: number, t: string): JSONContent => ({ type: 'heading', attrs: { level }, content: text(t) });
const p = (t: string): JSONContent => ({ type: 'paragraph', content: t ? text(t) : [] });
const list = (type: string, ...items: JSONContent[][]): JSONContent =>
  ({ type, content: items.map((content) => ({ type: 'listItem', content })) });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });

const read = (d: JSONContent, headingsAreScenes = false) => readOutline(d, { headingsAreScenes })
  .map((part) => [part.kind, part.heading, ...part.lines]);

describe('reading an outline', () => {
  it('takes acts and scene headings in any style, and the text under a scene as its synopsis', () => {
    expect(read(doc(
      h(1, 'TEASER'), p('INT. DINER - NIGHT'), p('Maya waits.'), p(''), p('Nobody comes.'),
      h(1, 'Act One: The Letter'), h(2, 'Ext. Street - Day'), p('It arrives.'),
    ))).toEqual([
      ['act', 'TEASER'], ['scene', 'INT. DINER - NIGHT', 'Maya waits.', 'Nobody comes.'],
      ['act', 'Act One: The Letter'], ['scene', 'Ext. Street - Day', 'It arrives.'],
    ]);
  });

  it('splits a description run on after the heading', () => {
    expect(read(doc(p('INT. ST. MARY\'S CHURCH - DAY. Maya lights a candle.')))).toEqual([['scene', 'INT. ST. MARY\'S CHURCH - DAY', 'Maya lights a candle.']]);
    expect(read(doc(p('INT. BANK - NIGHT — The crew finds the vault already open.')))).toEqual([['scene', 'INT. BANK - NIGHT', 'The crew finds the vault already open.']]);
    expect(read(doc(p('INT. BANK - NIGHT\nThe vault is open.')))).toEqual([['scene', 'INT. BANK - NIGHT', 'The vault is open.']]);
    expect(read(doc(p('INT. MAYA\'S KITCHEN. She finds the letter under the bread bin and reads it twice before she sits down.'))))
      .toEqual([['scene', 'INT. MAYA\'S KITCHEN', 'She finds the letter under the bread bin and reads it twice before she sits down.']]);
  });

  it('splits a short description too', () => {
    for (const [heading, rest, gap = '. '] of [
      ["INT. MAYA'S KITCHEN", 'She finds the letter.'],
      ["Int. Maya's kitchen", 'She finds the letter.'],
      ['INT. HOUSE - DAY 2', 'She waits.'],
      ['Int. House - Day 2', 'She waits.'],
      ['INT. KITCHEN - DAY', 'Maya burns toast.', ' - '],
      ['Int. Kitchen - Day', 'Maya burns toast.', ' - '],
      ['INT. HOUSE - DAY - LATER', 'She waits.'],
      ['Int. House - Day - Later', 'She waits.'],
      ['INT. DR. SMITH\'S OFFICE', 'Ana sits. She waits.'],
      ['I/E. VAN', 'Rain.'],
      ['Int. St. Mary\'s Church', 'She lights a candle.'],
      ['INT. ST. MARY\'S CHURCH', 'She lights a candle.'],
      ['Int. Dr. Smith\'s office', 'Ana sits.'],
      ['Int. Car', 'She drives.'],
      ['INT. HOTEL - Room 12 corridor', 'She runs.'],
      ['INT. KITCHEN', 'Maya burns toast.', ' - '],
      ['INT. KITCHEN - DAY', 'Maya burns toast. Ben laughs.', ' - '],
      ['INT. BANK - NIGHT', 'the crew finds the vault open', ' - '],
    ]) {
      expect(read(doc(p(heading + gap + rest)))).toEqual([['scene', heading, rest]]);
    }
  });

  it('keeps what belongs to the heading', () => {
    for (const heading of ['INT. ST. MARY\'S CHURCH - DAY', 'Int. St. Mary\'s Church - Day', 'INT. LOBBY - The Old Grand Hotel - DAY', 'INT. HARBOUR. Old Quay - NIGHT',
      'Int. House - Day - Later', 'INT. HOUSE - DAY 2', 'Int. Kitchen',
      'Int. St. Mary\'s Church', 'INT. St. Mary\'s Church', 'INT. ST. MARY\'S CHURCH', 'Int. Dr. Smith\'s Office', 'Int. Mr. Lee\'s Shop', 'Ext. Mt. Hood Lodge Entrance',
      'Int. Mrs. Bell\'s Front Room', 'Ext. The Old St. James Hotel', 'Int./Ext. Dr. Smith\'s Car', 'INT. HOTEL - Room 12 corridor', 'INT. HOUSE - DAY - LATER', 'INT. HOUSE - NIGHT (1987)', 'INT./EXT. CAR - DAY', 'I/E. VAN - NIGHT - FLASHBACK', 'EST. HARBOUR - DAWN']) {
      expect(read(doc(p(heading)))).toEqual([['scene', heading]]);
    }
  });

  it('drops outline numbers and bullets from headings, and keeps lists in a synopsis', () => {
    expect(read(doc(
      p('12A. INT. LAB - DAY'),
      list('bulletList', [p('She lies.')], [p('He knows.'), list('orderedList', [p('From Ana')])]),
      list('orderedList', [p('EXT. ROOF - NIGHT')]),
    ))).toEqual([
      ['scene', 'INT. LAB - DAY', '• She lies.', '• He knows.', '  1. From Ana'],
      ['scene', 'EXT. ROOF - NIGHT'],
    ]);
  });

  it('does not take prose for a scene or an act', () => {
    const prose = ['Interior lives are what she writes.', 'Extra guards arrive.', 'Act One ends with a kiss.', 'Tagging along, Ben sees it.', 'Tag-team wrestling starts.', 'Tag—you are it.', 'Est. 1950, the shop is failing.'];
    expect(read(doc(p('INT. SHOP - DAY'), ...prose.map(p)))).toEqual([['scene', 'INT. SHOP - DAY', ...prose]]);
  });

  it('takes an act with a title after a dash', () => {
    for (const act of ['ACT ONE - THE LETTER', 'ACT ONE — The Letter', 'ACT TWO—THE STORM', 'Teaser – Harbour']) {
      expect(read(doc(p(act)))).toEqual([['act', act]]);
    }
  });

  it('makes an act of a Heading 1 with scenes under it, in any language, and a section of one without', () => {
    expect(read(doc(
      h(1, 'Personajes'), p('Ana, 40.'), h(1, 'Primer acto'), h(2, 'La carta'), p('Todo cambia.'), p('INT. CASA - DÍA'), p('Ana lee.'),
    ))).toEqual([
      ['section', 'Personajes', 'Ana, 40.'], ['act', 'Primer acto'], ['section', 'La carta', 'Todo cambia.'], ['scene', 'INT. CASA - DÍA', 'Ana lee.'],
    ]);
  });

  it('keeps a sub-heading under a scene in its synopsis', () => {
    expect(read(doc(h(2, 'INT. BAR - NIGHT'), h(3, 'The turn'), p('He pays.'), h(2, 'Later')))).toEqual([
      ['scene', 'INT. BAR - NIGHT', 'The turn', 'He pays.'], ['section', 'Later'],
    ]);
  });

  it('makes scenes of named headings only when asked, and only of the lowest', () => {
    const outline = doc(
      h(1, 'Logline'), p('A heist.'), h(1, 'Act One'), h(2, 'The Plan'), h(3, 'Maya recruits Ben'), p('In a bar.'), h(3, 'The map'), h(2, 'The Heist'), p('It goes wrong.'),
    );
    expect(hasSceneLines(outline)).toBe(false);
    expect(read(outline).filter(([kind]) => kind === 'scene')).toEqual([]);
    expect(read(outline, true)).toEqual([
      ['section', 'Logline', 'A heist.'], ['act', 'Act One'], ['section', 'The Plan'],
      ['scene', 'Maya recruits Ben', 'In a bar.'], ['scene', 'The map'], ['scene', 'The Heist', 'It goes wrong.'],
    ]);
    expect(read(doc(h(1, 'The Plan'), p('One.'), h(1, 'The Heist')), true)).toEqual([['scene', 'The Plan', 'One.'], ['scene', 'The Heist']]);
    expect(read(doc(h(1, 'Primer acto'), h(2, 'La carta')), true)).toEqual([['act', 'Primer acto'], ['scene', 'La carta']]);
  });
});

describe('building the script', () => {
  const outline = doc(
    p('A family drama.'), h(1, 'TEASER'), p('Fast.'), p('INT. DINER - NIGHT'), p('Maya waits.'), p('Nobody comes.'),
    h(1, 'ACT ONE: The Letter'), p('EXT. STREET - DAY'),
  );
  const parts = readOutline(outline, { headingsAreScenes: false });

  it('keeps every word, and closes acts the way the format does', () => {
    expect(outlineToScript(parts, ONE_HOUR_DRAMA_TEMPLATE).content!.map((n) => [n.type, n.content?.[0].text ?? '', ...(n.attrs?.synopsis ? [n.attrs.synopsis] : [])])).toEqual([
      ['note', 'A family drama.'],
      ['newAct', 'TEASER'], ['note', 'Fast.'],
      ['sceneHeading', 'INT. DINER - NIGHT', 'Maya waits.\nNobody comes.'], ['action', ''],
      ['endOfAct', 'END OF TEASER'],
      ['newAct', 'ACT ONE: The Letter'], ['sceneHeading', 'EXT. STREET - DAY'], ['action', ''],
      ['endOfAct', 'END OF ACT ONE'],
    ]);
  });

  it('leaves the closing markers to an outline that has its own', () => {
    const own = readOutline(doc(h(1, 'ACT ONE'), p('INT. A - DAY'), p('END OF ACT ONE'), h(1, 'ACT TWO')), { headingsAreScenes: false });
    expect(outlineToScript(own, ONE_HOUR_DRAMA_TEMPLATE).content!.filter((n) => n.type === 'endOfAct')).toHaveLength(1);
  });

  it('is a valid script in every built-in format', () => {
    for (const template of [null, ...Object.values(SYSTEM_TEMPLATES)]) {
      const content = newScriptContent(parts, template);
      expect(() => testSchema.nodeFromJSON({ type: 'doc', content: content.content }).check()).not.toThrow();
    }
    expect(newScriptContent(parts, ONE_HOUR_DRAMA_TEMPLATE)._templateId).toBe(ONE_HOUR_DRAMA_TEMPLATE.id);
    expect(newScriptContent(parts, null)._templateId).toBeNull();
  });

  it('carries a template of the writer\'s own with the script', () => {
    const own = { ...ONE_HOUR_DRAMA_TEMPLATE, id: 'mine', category: 'user' as const, sceneLetters: true };
    expect(newScriptContent(parts, own)).toMatchObject({ _templateId: 'mine', _templateSnapshot: { id: 'mine' }, _sceneLetters: true });
  });

  it('exports its synopses to Fountain', () => {
    expect(exportFountain(outlineToScript(parts, null))).toContain('= Maya waits.\n= Nobody comes.');
  });
});
