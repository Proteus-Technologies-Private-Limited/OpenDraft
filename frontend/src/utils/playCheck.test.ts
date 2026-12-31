import { beforeEach, describe, expect, it } from 'vitest';
import { getSchema, type JSONContent } from '@tiptap/core';
import { testExtensions } from '../test/screenplaySchema';
import { buildTemplateHints } from '../editor/pagination';
import { DEFAULT_PAGE_LAYOUT, type PageLayout } from '../stores/editorStore';
import { MUSICAL_TEMPLATE } from '../stores/templates/musicalTemplate';
import { STAGE_PAGE_LAYOUT, STAGE_PLAY_TEMPLATE } from '../stores/templates/stagePlayTemplate';
import type { FormattingTemplate } from '../stores/formattingTypes';
import type { UploadScript } from './uploadCheck';
import { EMPTY_CALL, asksForAnything, checkPlay, loadPlayCall, playFacts, playWriter, readLimit, savePlayCall, type PlayCall, type PlayMeasured } from './playCheck';

const schema = getSchema(testExtensions);
const LAYOUT: PageLayout = { ...DEFAULT_PAGE_LAYOUT, ...STAGE_PAGE_LAYOUT };

const block = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, ...(attrs ? { attrs } : {}), content: text ? [{ type: 'text', text }] : [] });
const front = (id: string, text: string) => block('customElement', text, { customTypeId: id, customLabel: id });
const speech = (name: string, line: string) => [block('character', name), block('dialogue', line)];
const CAST = [front('frontMatterHeading', 'CHARACTERS'), block('castList', 'ANNA, 30s. A baker.'), block('castList', 'THE DOCTOR / THE GHOST, any age.'), front('placeAndTime', 'PLACE: A kitchen.')];
const SCENE = [block('newAct', 'ACT I'), block('sceneHeading', 'SCENE 1')];
const TITLE = [
  block('titlePage', 'Yeast', { field: 'title', tpTitle: 'Yeast', tpWrittenBy: 'Jane Doe', tpContact: 'jane@example.com\nLondon' }),
  block('titlePage', 'by Jane Doe', { field: 'author' }),
];
const lines = (count: number) => Array.from({ length: count }, (_, i) => speech(i % 2 ? 'THE DOCTOR' : 'ANNA', `Line ${i}.`)).flat();

function play(content: JSONContent[], over: Partial<UploadScript> = {}, template: FormattingTemplate = STAGE_PLAY_TEMPLATE) {
  const doc = schema.nodeFromJSON({ type: 'doc', content });
  const script: UploadScript = {
    doc, title: 'Yeast', layout: LAYOUT, hints: buildTemplateHints(template), footnotes: null, font: 'Courier Prime', template, titlePage: true, ...over,
  };
  return { script, json: doc.toJSON() as JSONContent };
}
const facts = (content: JSONContent[]) => { const { script, json } = play(content); return playFacts(script, json); };
const MEASURED: PlayMeasured = { minutes: 10, pages: 10, actors: 3, synopsis: 100, timed: false };
const NOBODY = { author: '', contact: '' };

function check(call: Partial<PlayCall>, { measured = {}, content = [...CAST, ...SCENE, ...lines(4)], over = {}, project = NOBODY }: {
  measured?: Partial<PlayMeasured>; content?: JSONContent[]; over?: Partial<UploadScript>; project?: typeof NOBODY;
} = {}) {
  const { script, json } = play(content, over);
  return checkPlay(script, json, { ...EMPTY_CALL, ...call }, { ...MEASURED, ...measured }, playFacts(script, json).characterPage, playWriter(json, project));
}
const levels = (...args: Parameters<typeof check>) => check(...args).map(({ id, level }) => `${id}:${level}`);

describe('what the play has', () => {
  it('counts the play\'s own pages, not the title page or the character page', () => {
    const body = [...SCENE, ...lines(60)];
    const alone = facts(body);
    expect(alone.pages).toBeGreaterThan(2);
    expect(facts([...CAST, ...body])).toMatchObject({ pages: alone.pages, minutes: alone.minutes });
    expect(facts([...TITLE, ...CAST, ...body])).toMatchObject({ pages: alone.pages, minutes: alone.minutes });
  });

  it('counts an actor for each line of the character page, and each speaker without one', () => {
    expect(facts([...CAST, ...SCENE, ...lines(1)])).toMatchObject({ actors: 2, characterPage: 'written' });
    expect(facts([...SCENE, ...lines(2), ...speech('BO', 'Hm.')])).toMatchObject({ actors: 3, characterPage: 'none' });
  });

  it('knows a new play\'s example names from the writer\'s own', () => {
    for (const template of [STAGE_PLAY_TEMPLATE, MUSICAL_TEMPLATE]) {
      const { script, json } = play([...template.starterDocument!, ...speech('BO', 'Hm.')] as JSONContent[], {}, template);
      expect(playFacts(script, json).characterPage).toBe('example');
    }
  });

  it('copes with an empty play and one that is only a character page', () => {
    expect(facts([block('action', '')])).toEqual({ minutes: 0, pages: 1, actors: 0, characterPage: 'none' });
    expect(facts(CAST)).toMatchObject({ minutes: 0, pages: 0, actors: 2 });
  });
});

describe('play check', () => {
  it('checks only what the call asks for', () => {
    expect(check({})).toEqual([]);
    expect(asksForAnything(EMPTY_CALL)).toBe(false);
    expect(asksForAnything({ ...EMPTY_CALL, pages: { min: null, max: 1 } })).toBe(true);
  });

  it('takes the ends of a range, and a range with one end', () => {
    const at = (actors: number, min: number | null, max: number | null) => levels({ actors: { min, max } }, { measured: { actors } })[0];
    expect([1, 2, 4, 5].map((n) => at(n, 2, 4))).toEqual(['actors:fix', 'actors:ok', 'actors:ok', 'actors:fix']);
    expect([at(9, 4, null), at(3, 4, null), at(8, null, 8), at(9, null, 8)]).toEqual(['actors:ok', 'actors:fix', 'actors:ok', 'actors:fix']);
    expect(check({ actors: { min: 4, max: 2 } })[0]).toMatchObject({ level: 'ok', range: { min: 2, max: 4 } });
  });

  it('is less sure of an estimated running time near the limit than of a timed one', () => {
    const at = (minutes: number, timed: boolean) => levels({ minutes: { min: null, max: 10 } }, { measured: { minutes, timed } })[0];
    expect([at(10, false), at(11, false), at(12, false), at(11, true)]).toEqual(['minutes:ok', 'minutes:advice', 'minutes:fix', 'minutes:fix']);
  });

  it('asks for a synopsis and a character page where the call does', () => {
    const synopsis = { min: 150, max: 300 };
    expect(levels({ synopsis }, { measured: { synopsis: 0 } })).toEqual(['noSynopsis:fix']);
    expect(levels({ synopsis }, { measured: { synopsis: 149 } })).toEqual(['synopsis:fix']);
    expect(levels({ characterPage: true })).toEqual(['characterPage:ok']);
    expect(levels({ characterPage: true }, { content: SCENE })).toEqual(['noCharacterPage:fix']);
  });
});

describe('the writer\'s name', () => {
  const content = [...TITLE, ...CAST, ...SCENE, ...lines(4)];

  it('is allowed on the title page only when the call says so', () => {
    expect(levels({ name: 'titlePage' }, { content })).toEqual(['nameOk:ok']);
    expect(levels({ name: 'nowhere' }, { content })).toEqual(['writerTitlePage:fix']);
    expect(levels({ name: 'nowhere' }, { content, over: { titlePage: false } })).toEqual(['nameOk:ok']);
  });

  it('takes a city in the address for the writer\'s only on a line of its own', () => {
    const named = [block('titlePage', 'London Yeast', { field: 'title', tpTitle: 'London Yeast', tpContact: 'London' }), ...SCENE, ...lines(2)];
    expect(levels({ name: 'nowhere' }, { content: named })).toEqual(['nameOk:ok']);
    for (const field of ['contact', 'notes']) {
      const address = [named[0], block('titlePage', 'London', { field }), ...named.slice(1)];
      expect(levels({ name: 'nowhere' }, { content: address }), field).toEqual(['writerTitlePage:fix']);
    }
  });

  it('is found in the header, by surname or through the title', () => {
    const header = (left: string, title = 'Yeast') => levels({ name: 'titlePage' },
      { content, over: { title, layout: { ...LAYOUT, headerContent: { left, center: '', right: '{page}' } } } });
    expect(header('Doe / YEAST')).toEqual(['writerHeader:fix']);
    expect(header('{title}', 'Yeast - Jane Doe')).toEqual(['writerHeader:fix']);
    expect(header('{title}')).toEqual(['nameOk:ok']);
    expect(header('/ {title}')).toEqual(['nameOk:ok']);
    expect(header('Doe Hunting')).toEqual(['nameOk:ok']);
  });

  it('is found in the script with its pages, but a city in the address is not', () => {
    expect(levels({ name: 'titlePage' }, { content: [...content, block('action', 'London.')] })).toEqual(['nameOk:ok']);
    const found = check({ name: 'titlePage' }, { content: [...content, block('sceneHeading', 'SCENE 2'), block('action', 'Copyright JANE DOE.')] });
    expect(found).toEqual([{ id: 'writerScript', level: 'fix', pages: [3] }]);
  });

  it('comes from the project as well, and says when there is none', () => {
    const bare = [...SCENE, ...speech('ANNA', 'Sam Roe wrote this.')];
    expect(levels({ name: 'nowhere' }, { content: bare, project: { author: 'Sam Roe', contact: '' } })).toEqual(['writerScript:fix']);
    expect(levels({ name: 'nowhere' }, { content: bare })).toEqual(['writerUnknown:advice']);
  });
});

describe('the limits kept on the device', () => {
  beforeEach(() => localStorage.clear());

  it('come back as typed, and as empty when what is stored cannot be read', () => {
    const call: PlayCall = { ...EMPTY_CALL, actors: { min: 2, max: 8 }, characterPage: true, name: 'nowhere' };
    savePlayCall(call);
    expect(loadPlayCall()).toEqual(call);
    localStorage.setItem('opendraft:playCall', '{"actors":{"min":"x","max":-3},"name":"sometimes"}');
    expect(loadPlayCall()).toEqual(EMPTY_CALL);
    localStorage.setItem('opendraft:playCall', '{');
    expect(loadPlayCall()).toEqual(EMPTY_CALL);
  });

  it('are whole numbers from 1', () => {
    expect(['', '0', '-2', 'a', '7', '7.9'].map(readLimit)).toEqual([null, null, null, null, 7, 7]);
  });
});
