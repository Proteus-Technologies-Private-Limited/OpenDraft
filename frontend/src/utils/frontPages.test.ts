/**
 * The front pages of a production draft: cast, sets and revision history, and
 * where they land in the PDF.
 */
import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_PAGE_LAYOUT } from '../stores/editorStore';
import { buildFrontPages, setPlace, type FrontPage, type FrontPageInput } from './frontPages';
import { drawFrontPages, type FrontPagePen } from './frontPagesPdf';
import { activeTimingOptions } from './scriptTiming';
import { DEFAULT_SMARTTYPE_LISTS } from './smartTypeLists';
import { newContact } from './productionContacts';

const text = (type: string, value: string, attrs: Record<string, unknown> = {}): JSONContent =>
  ({ type, attrs, content: value ? [{ type: 'text', text: value }] : [] });
const scene = (heading: string, attrs = {}) => text('sceneHeading', heading, attrs);
const says = (name: string, line = 'Hello.') => [text('character', name), text('dialogue', line)];

const input = (content: JSONContent[], more: Partial<FrontPageInput> = {}): FrontPageInput => ({
  doc: { type: 'doc', content }, contacts: [], characterProfiles: [], tags: [],
  timing: activeTimingOptions(DEFAULT_PAGE_LAYOUT), headingWords: DEFAULT_SMARTTYPE_LISTS,
  revisionHistory: [], revisedPages: [], language: 'en-US', ...more,
});
const cast = (role: string, name: string) => ({ ...newContact('cast', role), name });
const only = (key: 'cast' | 'sets' | 'revisions') => ({ cast: false, sets: false, revisions: false, [key]: true });

describe('cast list', () => {
  it('lists speaking parts in order, then the silent ones, with their actors', () => {
    const [page] = buildFrontPages(only('cast'), input([
      scene('INT. BAR - NIGHT'), text('action', 'REX the dog sleeps.'), ...says('MAYA (V.O.)'), ...says('BARTENDER'),
      scene('EXT. STREET - DAY'), ...says('MAYA'),
    ], { contacts: [cast('Maya', 'Ana Ruiz'), cast('REX', 'Biscuit'), cast('GHOST', 'Nobody Here')] }));
    expect(page.columns[0].rows).toEqual([
      { text: 'MAYA', value: 'Ana Ruiz', leader: true },
      { text: 'BARTENDER' },
      { text: 'REX', value: 'Biscuit', leader: true },
    ]);
  });

  it('names everyone who shares a part', () => {
    const [page] = buildFrontPages(only('cast'), input([scene('INT. BAR - NIGHT'), ...says('BABY')],
      { contacts: [cast('BABY', 'Kit Lee'), cast('BABY', 'Sam Lee'), cast('BABY', '')] }));
    expect(page.columns[0].rows[0].value).toBe('Kit Lee / Sam Lee');
  });
});

describe('one part under several cues', () => {
  const names = (content: JSONContent[], more: Partial<FrontPageInput> = {}) =>
    buildFrontPages(only('cast'), input(content, more))[0].columns[0].rows;

  it('is listed once, by the first name found, whatever is in brackets', () => {
    expect(names([scene('INT. BAR - NIGHT'), ...says('MAYA'), ...says('MAYA (ON RADIO)'), ...says('MAYA (VO)'), ...says('LEO (VO)'), ...says('LEO')],
      { contacts: [cast('MAYA', 'Ana Ruiz')] })).toEqual([
      { text: 'MAYA', value: 'Ana Ruiz', leader: true }, { text: 'LEO (VO)' },
    ]);
  });

  it('is not listed again among the silent parts', () => {
    expect(names([scene('INT. BAR - NIGHT'), text('action', 'MAYA waits with REX.'), scene('INT. CAR - DAY'), ...says('MAYA (ON RADIO)')],
      { contacts: [cast('MAYA', 'Ana Ruiz'), cast('REX', 'Biscuit'), cast('REX (DOG)', 'Biscuit')] })).toEqual([
      { text: 'MAYA (ON RADIO)', value: 'Ana Ruiz', leader: true }, { text: 'REX', value: 'Biscuit', leader: true },
    ]);
  });
});

describe('set list', () => {
  const rows = (pages: FrontPage[]) => pages[0].columns.map((c) => [c.heading, ...c.rows.map((r) => (r.indent ? `> ${r.text}` : r.text))]);

  it('splits interiors from exteriors and puts rooms under their set', () => {
    expect(rows(buildFrontPages(only('sets'), input([
      scene('INT. MAPLE HOUSE - KITCHEN - NIGHT'), scene('EXT. MAPLE HOUSE - CONTINUOUS'),
      scene('INT. BAR - DAY'), scene('INT. MAPLE HOUSE - HALL - DAY'), scene('INT. MAPLE HOUSE - KITCHEN - DAY'),
      scene('INT./EXT. CAR - DAY'), scene('OMITTED', { omitted: true }), scene('THE VOID'),
    ])))).toEqual([
      ['Interiors', 'MAPLE HOUSE', '> KITCHEN', '> HALL', 'BAR', 'CAR'],
      ['Exteriors', 'MAPLE HOUSE', 'CAR'],
      ['Other sets', 'THE VOID'],
    ]);
  });

  it('reads the forms a heading comes in', () => {
    const place = (heading: string, words: FrontPageInput['headingWords'] = DEFAULT_SMARTTYPE_LISTS) => {
      const p = setPlace(heading, words);
      return p && [p.interior ? 'I' : '', p.exterior ? 'E' : '', p.set, p.part].join('|');
    };
    expect(place('INT. KITCHEN - NIGHT - CONTINUOUS')).toBe('I||KITCHEN|');
    expect(place('INT. KITCHEN - DAY (1973)')).toBe('I||KITCHEN|');
    expect(place('I/E. CAR - DAY')).toBe('I|E|CAR|');
    expect(place('EST. SKYLINE - DAWN')).toBe('|E|SKYLINE|');
    expect(place('EXT. FARM – BARN – DAY')).toBe('|E|FARM|BARN');
    expect(place('FLASHBACK INT. HOUSE - DAY')).toBe('I||HOUSE|');
    const own = { ...DEFAULT_SMARTTYPE_LISTS, scenePrefixes: [...DEFAULT_SMARTTYPE_LISTS.scenePrefixes, 'FLASHBACK ', 'DREAM '] };
    expect(place('FLASHBACK INT. HOUSE - DAY', own)).toBe('I||HOUSE|');
    expect(place('FLASHBACK DREAM EXT. HOUSE - DAY', own)).toBe('|E|HOUSE|');
    expect(place('FLASHBACK HOUSE - DAY', own)).toBe('||HOUSE|');
    expect(place('INT. ')).toBeNull();
    expect(place('INT. CAVE - NOON', { ...DEFAULT_SMARTTYPE_LISTS, times: ['NOON'] })).toBe('I||CAVE|');
  });
});

describe('revision history', () => {
  it('lists each colour once, oldest first, with its date and pages', () => {
    const [page] = buildFrontPages(only('revisions'), input([scene('INT. BAR - DAY')], {
      revisionHistory: [
        { color: 'Pink', date: '2026-12-10T12:00:00Z' }, { color: 'White', date: '' }, { color: 'Blue', date: '2026-12-01T12:00:00Z' },
      ],
      revisedPages: [{ label: '3', colors: ['Blue', 'Pink'] }, { label: '4', colors: ['Blue'] }, { label: '4A', colors: ['Blue'] }],
    }));
    expect(page.columns[0].rows).toEqual([
      { text: 'White', value: undefined, bold: true },
      { text: 'Blue', value: '12/1/2026', bold: true }, { text: 'Pages: 3-4, 4A', indent: true },
      { text: 'Pink', value: '12/10/2026', bold: true }, { text: 'Pages: 3', indent: true },
    ]);
  });
});

it('leaves out a list with nothing in it', () => {
  expect(buildFrontPages({ cast: true, sets: true, revisions: true }, input([text('action', 'Rain.')]))).toEqual([]);
});

describe('drawing', () => {
  const area = { left: 100, right: 400, top: 72, bottom: 72 + 12 * 14, lineHeight: 12 };
  const draw = (pages: FrontPage[]) => {
    const drawn: Array<{ text: string; x: number; y: number; sheet: number }> = [];
    let sheet = 1;
    const pen: FrontPagePen = {
      measure: (s) => s.length * 6, draw: (s, x, y) => { drawn.push({ text: s, x, y, sheet }); },
      tag: (_role, paint) => paint(), newSheet: () => { sheet++; },
    };
    return { sheets: drawFrontPages(pages, 'Pilot', area, pen), drawn, sheet };
  };

  it('runs on to further sheets without losing a row, and repeats the heading', () => {
    const names = Array.from({ length: 25 }, (_, i) => `NAME ${i}`);
    const { sheets, sheet, drawn } = draw([{ title: 'Cast list', columns: [{ rows: names.map((n) => ({ text: n })) }] }]);
    expect(sheets).toBe(3);
    expect(sheet).toBe(3);
    expect(drawn.filter((d) => d.text.startsWith('NAME')).map((d) => d.text)).toEqual(names);
    expect(drawn.filter((d) => d.text === 'CAST LIST').map((d) => d.sheet)).toEqual([1, 2, 3]);
    expect(Math.max(...drawn.map((d) => d.y))).toBeLessThanOrEqual(area.bottom);
  });

  it('puts the actor at the right edge, or under a name too long to share the line', () => {
    const { drawn } = draw([{ title: 'Cast list', columns: [{ rows: [
      { text: 'MAYA', value: 'Ana', leader: true }, { text: 'X'.repeat(40), value: 'Longname Actor', leader: true },
    ] }] }]);
    const at = (s: string) => drawn.find((d) => d.text === s)!;
    expect(at('Ana').x + 18).toBe(area.right);
    expect(at('Ana').y).toBe(at('MAYA').y);
    expect(at('Longname Actor').y).toBe(at('X'.repeat(40)).y + 12);
    const dots = drawn.filter((d) => d.text === '.');
    expect(dots.length).toBeGreaterThan(5);
    expect(dots.every((d) => d.y === at('MAYA').y && d.x > at('MAYA').x + 24 && d.x < at('Ana').x)).toBe(true);
  });

  it('keeps every line inside its column', () => {
    const { drawn } = draw([{ title: 'Set list', columns: [
      { heading: 'Interiors', rows: [{ text: 'THE VERY LONG NAME OF A HOUSE' }, { text: 'Y'.repeat(60), indent: true }] },
      { heading: 'Exteriors', rows: [{ text: 'STREET' }] },
    ] }]);
    const second = drawn.find((d) => d.text === 'Exteriors')!.x;
    expect(drawn.filter((d) => d.y > 108 && d.x < second).every((d) => d.x + d.text.length * 6 <= second)).toBe(true);
    expect(drawn.filter((d) => /^Y+$/.test(d.text)).map((d) => d.text).join('')).toBe('Y'.repeat(60));
  });
});
