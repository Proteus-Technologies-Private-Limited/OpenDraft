/**
 * The front pages of a production draft: cast, sets and revision history, and
 * where they land in the PDF.
 */
import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_PAGE_LAYOUT } from '../stores/editorStore';
import { buildFrontPages, setPlace, type FrontPage, type FrontPageChoice, type FrontPageInput, type FrontPageRow } from './frontPages';
import { drawFrontPages, type FrontPagePen } from './frontPagesPdf';
import { activeTimingOptions } from './scriptTiming';
import { SONG_TITLE_ID } from '../stores/templates/musicalTemplate';
import { savedProfileFields, type CharacterProfile } from '../stores/editorStore';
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
const NONE: FrontPageChoice = { cast: false, songs: false, ranges: false, sets: false, revisions: false };
const only = (key: keyof FrontPageChoice): FrontPageChoice => ({ ...NONE, [key]: true });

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

const song = (title: string) => text('customElement', title, { customTypeId: SONG_TITLE_ID });
const sings = (name: string) => [text('character', name), text('lyrics', 'La la la')];
const act = (title: string) => text('newAct', title);

describe('musical numbers', () => {
  const rows = (content: JSONContent[]) => buildFrontPages(only('songs'), input(content, { pageLabelOf: (i) => `p${i}` }))[0].columns[0].rows;

  it('puts each song under its act, with its own number, its singers and its page', () => {
    expect(rows([
      act('ACT ONE'), scene('SCENE 1'), song('#1 "MORNING"'), ...sings('MARY (singing)'), ...sings('MARY'),
      scene('SCENE 2'), song('#1A "MORNING" (REPRISE)'), ...sings('TOM'), ...sings('MARY & TOM'), ...sings('ALL'),
      act('ACT TWO'), scene('SCENE 1'), song('2. UNDERSCORE'), song('99 RED BALLOONS'),
    ])).toEqual([
      { text: 'ACT ONE', center: true },
      { number: '1', text: '"MORNING"', value: 'MARY', leader: true, page: 'p2' },
      { number: '1A', text: '"MORNING" (REPRISE)', value: 'TOM, MARY, ALL', leader: true, page: 'p8' },
      { text: 'ACT TWO', center: true },
      { number: '2', text: 'UNDERSCORE', value: '', leader: true, page: 'p17' },
      { number: '', text: '99 RED BALLOONS', value: '', leader: true, page: 'p18' },
    ]);
  });

  it('numbers the songs when the script does not', () => {
    expect(rows([song('MORNING'), ...sings('MARY'), song('NIGHT')]).map((r) => [r.number, r.text])).toEqual([['1', 'MORNING'], ['2', 'NIGHT']]);
  });
});

describe('vocal ranges', () => {
  it('lists the singers, then anyone else in the script with a range', () => {
    const profile = (name: string, vocalRange?: string) => ({ ...savedProfileFields({ name, vocalRange }), name }) as CharacterProfile;
    const [page] = buildFrontPages(only('ranges'), input([
      ...says('NARRATOR'), ...says('WAITER'), song('MORNING'), ...sings('ENSEMBLE'), ...sings('MARY AND TOM'), ...sings('ALL'), ...says('MARY'), ...says('TOM'),
    ], { characterProfiles: [profile('MARY', 'Mezzo, G3 to E5'), profile('NARRATOR', 'Baritone'), profile('WAITER'), profile('CUT', 'Tenor')] }));
    expect(page.columns[0].rows).toEqual([
      { text: 'ENSEMBLE' }, { text: 'MARY', value: 'Mezzo, G3 to E5', leader: true }, { text: 'TOM' },
      { text: 'NARRATOR', value: 'Baritone', leader: true },
    ]);
  });
});

it('leaves out a list with nothing in it', () => {
  expect(buildFrontPages({ cast: true, songs: true, ranges: true, sets: true, revisions: true }, input([text('action', 'Rain.')]))).toEqual([]);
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

  const numbers = (rows: FrontPageRow[]) => draw([{ title: 'Musical numbers', columns: [{ rows }] }]);

  it('lines up singers and pages, and runs a long list of singers on at the right', () => {
    const { drawn } = numbers([
      { number: '1', text: 'MORNING', value: 'MARY', leader: true, page: '2' },
      { number: '2', text: 'NIGHT', value: 'MARY, TOM, THE WAITER, THE DOCTOR, THE GHOST', leader: true, page: '14' },
      { number: '3', text: 'A TITLE THAT LEAVES NO ROOM FOR ANYONE', value: 'MARY, TOM', leader: true, page: '20' },
      { number: '4', text: 'UNDERSCORE', value: '', leader: true, page: '31' },
    ]);
    const at = (s: string) => drawn.find((d) => d.text === s)!;
    const end = (d: { text: string; x: number }) => d.x + d.text.length * 6;
    expect(['2', '14', '20', '31'].map((p) => end(at(p)))).toEqual([400, 400, 400, 400]);
    const night = drawn.filter((d) => d.text !== '.' && d.y >= at('NIGHT').y && d.y < at('3.').y && d.x > at('NIGHT').x && d.text !== '14');
    expect(night.length).toBeGreaterThan(1);
    expect(new Set(night.map(end))).toEqual(new Set([end(at('MARY'))]));
    expect(night.map((d) => d.text).join(' ')).toBe('MARY, TOM, THE WAITER, THE DOCTOR, THE GHOST');
    expect(night.every((d) => /^(MARY|THE)/.test(d.text))).toBe(true);
    expect(at('14').y).toBe(at('NIGHT').y);
    // The page goes down with the singers of a title that fills its line, and the dots start at the title's edge.
    expect(at('20').y).toBe(at('MARY, TOM').y);
    expect(at('20').y).toBe(at('A TITLE THAT LEAVES NO ROOM FOR ANYONE').y + 12);
    expect(drawn.some((d) => d.text === '.' && d.y === at('UNDERSCORE').y)).toBe(true);
    const dots = drawn.filter((d) => d.text === '.');
    expect(new Set(dots.map((d) => d.x % 12)).size).toBe(1);
  });

  it('never leaves an act heading at the foot of a sheet', () => {
    for (let songs = 1; songs < 24; songs++) {
      const { drawn } = numbers([
        ...Array.from({ length: songs }, (_, i) => ({ number: `${i}`, text: `SONG ${i}`, value: 'MARY', page: '1' })),
        { text: 'ACT TWO', center: true }, { number: '99', text: 'LAST', value: 'TOM', page: '9' },
      ]);
      const at = (s: string) => drawn.find((d) => d.text === s)!;
      expect(at('ACT TWO').sheet).toBe(at('LAST').sheet);
      expect(drawn.filter((d) => d.text.startsWith('SONG'))).toHaveLength(songs);
    }
  });

  it('keeps a song and all its singers on one sheet', () => {
    const singers = ['MARY', 'TOM', 'THE WAITER', 'THE DOCTOR', 'THE GHOST'];
    for (let songs = 0; songs < 24; songs++) {
      const { drawn } = numbers([
        ...Array.from({ length: songs }, (_, i) => ({ number: `${i}`, text: `SONG ${i}`, value: 'ANN', page: '1' })),
        { number: '99', text: 'A LONG TITLE FOR A SONG', value: singers.join(', '), leader: true, page: '9' },
        { number: '100', text: 'LAST', value: 'ANN', page: '9' },
      ]);
      const from = drawn.findIndex((d) => d.text === '99.');
      const lines = drawn.slice(from, drawn.findIndex((d) => d.text === '100.')).filter((d) => d.text !== 'PILOT' && d.text !== 'MUSICAL NUMBERS');
      expect(singers.every((name) => lines.some((d) => d.text.includes(name)))).toBe(true);
      expect(new Set(lines.map((d) => d.sheet)).size).toBe(1);
    }
  });

  it('still prints a song with more singers than a sheet holds', () => {
    const singers = Array.from({ length: 40 }, (_, i) => `SINGER NUMBER ${i}`);
    const { drawn } = numbers([{ number: '1', text: 'FINALE', value: singers.join(', '), leader: true, page: '9' }]);
    const all = drawn.map((d) => d.text).join(' ');
    expect(singers.every((name) => all.includes(name))).toBe(true);
    expect(Math.max(...drawn.map((d) => d.y))).toBeLessThanOrEqual(area.bottom);
  });
});
