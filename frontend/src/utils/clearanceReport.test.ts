/** Clearance List: what is found to check, in which section, and what is left alone. */
import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { clearanceParts, clearanceReport } from './clearanceReport';
import { BUILT_IN_REPORTS, reportToCsv, type ReportInput } from './scriptReports';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { readingLanguage } from './documentLanguage';
import { SONG_TITLE_ID } from '../stores/templates/musicalTemplate';

const el = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, attrs, content: [{ type: 'text', text }] });
/** A script from lines: ">" a heading, "@NAME: words" a speech, anything else description. */
const script = (...lines: string[]): JSONContent => ({
  type: 'doc',
  content: lines.flatMap((line) => {
    if (line.startsWith('>')) return [el('sceneHeading', line.slice(1))];
    const speech = /^@([^:]+): (.*)$/.exec(line);
    return speech ? [el('character', speech[1]), el('dialogue', speech[2])] : [el('action', line)];
  }),
});
const input = (doc: JSONContent, more: Partial<ReportInput> = {}): ReportInput =>
  ({ doc, characterProfiles: [], tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS, ...more });
/** "Section|Item|Kind|Scenes" for each row. */
const list = (doc: JSONContent, more?: Partial<ReportInput>) => clearanceReport(input(doc, more)).rows.map((r) => r.slice(0, 4).join('|'));
/** "Item|Kind" of one section. */
const section = (part: string, ...lines: string[]) => clearanceReport(input(script(...lines), { part })).rows.map((r) => r.slice(0, 2).join('|'));

const NOIR = script(
  '>INT. MARLOWE\'S DINER - KITCHEN - NIGHT',
  'JACK MERCER (40), a private eye, drops his Zippo on the counter. A neon sign reads "EAT HERE". The Coke machine hums.',
  '@JACK: I used to work for Dr. Alan Webb at Mercy Hospital. Before that, the FBI.',
  '@WAITRESS: Sarah says you owe her a Budweiser. Call 310-555-0142.',
  '@SARAH: My name is Sarah Kowalski. Tuesday I leave for Chicago.',
  '>INT. HALLWAY - NIGHT',
  'MARGARET HOLLIS (60s) waits by a Ford pickup, license plate 7ABC123. "Moon River" plays on the jukebox.',
  'BANG! Jack runs. SARAH SCREAMS. She throws her iPhone at 1420 Sunset Boulevard.',
  '@JACK: Have you seen "The Third Man"? Go to www.webbclinic.com or ask Chicago.',
);

describe('clearance list', () => {
  it('sorts what it finds into the sections of a clearance report', () => {
    expect(list(NOIR)).toEqual([
      'Characters|JACK||1, 2',
      'Characters|JACK MERCER||1',
      'Characters|MARGARET HOLLIS||2',
      'Characters|SARAH||1, 2',
      'Characters|SARAH KOWALSKI||1',
      'In dialogue|310-555-0142|Phone number|1',
      'In dialogue|Budweiser|Product or brand|1',
      'In dialogue|Chicago||1, 2',
      'In dialogue|Dr. Alan Webb|Person|1',
      'In dialogue|FBI|Business or organization|1',
      'In dialogue|Mercy Hospital|Business or organization|1',
      'In dialogue|The Third Man|Title or sign|2',
      'In dialogue|www.webbclinic.com|Web or email address|2',
      'In description|1420 Sunset Boulevard|Address|2',
      'In description|7ABC123|License plate|2',
      'In description|Coke|Product or brand|1',
      'In description|EAT HERE|Title or sign|1',
      'In description|Ford|Product or brand|2',
      'In description|iPhone|Product or brand|2',
      'In description|Zippo|Product or brand|1',
      "Locations|MARLOWE'S DINER|Business or organization|1",
      'Music|Moon River|Song or piece|2',
    ]);
  });

  it('says that nothing is cleared, and names what it left out', () => {
    const table = clearanceReport(input(NOIR));
    expect(table.summary).toBe('Characters: 5 · In dialogue: 8 · In description: 7 · Locations: 1 · Music: 1 · All of it is still to check');
    expect(table.notes).toHaveLength(3);
    expect(table.notes![0]).toContain('not a clearance');
    expect(table.notes![1]).toContain('WAITRESS');
    expect(table.notes![2]).toContain('HALLWAY');
  });

  it('gives the sentence an item comes from, its pages and the writer\'s notes', () => {
    const doc = script('>INT. BAR - DAY', 'It rains. He opens a Heineken slowly. He sits.', '@ANN: Hello.');
    const table = clearanceReport(input(doc, {
      pages: ['1', '2', '2A', '3'],
      tags: [{ id: 'a', categoryId: 'props', name: 'Heineken', text: 'Heineken', notes: '<p>Label seen</p>' } as never],
      characterProfiles: [{ name: 'ANN', description: '<p>A dentist in Boston</p>' } as never],
    }));
    expect(table.columns).toEqual(['Section', 'Item', 'Kind', 'Scene Numbers', 'Pages', 'In the script', 'Notes']);
    expect(table.rows).toContainEqual(['In description', 'Heineken', 'Product or brand', '1', '2', 'He opens a Heineken slowly.', 'Label seen']);
    expect(table.rows).toContainEqual(['Characters', 'ANN', '', '1', '2A', '', 'A dentist in Boston']);
  });

  it('can be narrowed to one section', () => {
    expect(clearanceParts(input(NOIR)).map((p) => p.id)).toEqual(['characters', 'dialogue', 'description', 'locations', 'music']);
    const table = clearanceReport(input(NOIR, { part: 'music' }));
    expect(table.title).toBe('Clearance List · Music');
    expect(table.columns[0]).toBe('Item');
    expect(table.rows.map((r) => r[0])).toEqual(['Moon River']);
    expect(table.notes).toHaveLength(1);
  });

  it('is in the list of reports and exports as CSV', () => {
    const report = BUILT_IN_REPORTS.find((r) => r.id === 'clearance')!;
    expect(reportToCsv(report.build(input(NOIR)))).toContain('Mercy Hospital,Business or organization');
  });

  it('is empty for an empty script', () => {
    expect(list({ type: 'doc', content: [] })).toEqual([]);
  });
});

describe('names in the text', () => {
  const said = (text: string) => section('dialogue', '>INT. ROOM - DAY', `@JACK: ${text}`);
  const seen = (text: string) => section('description', '>INT. ROOM - DAY', '@JACK: Hi.', '@SARAH: Hi.', text);

  it('leaves the capital of a sentence\'s first word alone', () => {
    expect(said('Nobody knows. Running helps. Maybe Tuesday. Yes, Mom. Paint it.')).toEqual([]);
    // Until the script uses it as a name elsewhere.
    expect(said('Detroit? I hate Detroit.')).toEqual(['Detroit|']);
  });

  it('keeps a sentence\'s first word out of the name after it', () => {
    expect(said('When Alan Webb calls, run. Tell Kenny. Burger King is shut, the burger was cold.')).toEqual(['Alan Webb|', 'Burger King|Business or organization', 'Kenny|']);
  });

  it('knows businesses, places and people by the words around them', () => {
    expect(said('Meet Mr. Soames at Horizon Savings and Loan near Harlan County, or at the Bank of Ohio, in Tulsa.'))
      .toEqual(['Bank of Ohio|', 'Harlan County|Place', 'Horizon Savings and Loan|Business or organization', 'Mr. Soames|Person', 'Tulsa|Place']);
    expect(said('I fly American Airlines, Oceanic Flight 815.')).toEqual(['American Airlines|Business or organization', 'Oceanic Flight 815|Flight']);
  });

  it('tells a brand from the word or the name it is spelled like', () => {
    expect(said('Apple pie. Harrison Ford stole my Ford. Target him. Pass the kleenex.')).toEqual(['Ford|Product or brand', 'Harrison Ford|', 'kleenex|Product or brand']);
  });

  it('does not list the cast again, or words a description stresses', () => {
    expect(seen('Jack KNOCKS. LEAD Sarah out. Sarah\'s Honda ROARS. THE DOOR SLAMS. The Old Man nods to Jack.')).toEqual(['Honda|Product or brand']);
    expect(seen('They pass JOE\'S DINER.')).toEqual(["JOE'S DINER|Business or organization"]);
  });

  it('reads signs and titles in quotation marks, but not speech', () => {
    expect(seen('A sign: "Welcome to Dry Gulch!" On the desk, "The Long Goodbye" lies open.')).toEqual(['The Long Goodbye|Title or sign', 'Welcome to Dry Gulch!|Title or sign']);
    expect(seen('"Come in," she said. "Now." He shrugged. "Why not?"')).toEqual([]);
  });

  it('finds phone numbers, web addresses and handles, and leaves dates and times', () => {
    expect(said('Call (212) 555-0199 or 555-2368, or write to jo@webb.org, or @joewebb.')).toEqual(['(212) 555-0199|Phone number', '@joewebb|Web or email address', '555-2368|Phone number', 'jo@webb.org|Web or email address']);
    expect(said('It was 1998-2004, at 10:30, for 100 000 dollars.')).toEqual([]);
  });
});

describe('characters, locations and music', () => {
  it('reads shared cues, brackets and ages as the character they name', () => {
    expect(section('characters', '>INT. ROOM - DAY', '@EDWARD: One.', '@WILL: Two.', '@EDWARD AND WILL: Three.', '@YOUNG EDWARD: Four.', '@WILL (PRELAP): Five.', '@COP #2: Six.', '@WILL\'S DATE: Seven.'))
      .toEqual(['EDWARD|', 'WILL|']);
  });

  it('lists the sets that have a name, whichever part of the heading it is in', () => {
    expect(section('locations', '>INT. MALL - APPLE STORE - DAY', '>EXT. ASHTON RIVER - DAY', '>INT. ANN\'S KITCHEN - DAY', '@ANN: Hi.')).toEqual(['APPLE STORE|Business or organization', 'ASHTON RIVER|Place']);
  });

  it('leaves out an omitted scene, and who was only listed in it', () => {
    const doc = script('>INT. MALL - APPLE STORE - DAY', '@ANN: Hi.');
    doc.content!.push(el('sceneHeading', 'OMITTED', { omitted: true, sceneNumber: '2', sceneDetails: { present: ['ANN', 'PEDRO RUIZ'] } }));
    const table = clearanceReport(input(doc));
    expect(table.rows.map((r) => r.slice(0, 4).join('|'))).toEqual(['Characters|ANN||1', 'Locations|APPLE STORE|Business or organization|1']);
    expect(table.notes!.join(' ')).not.toContain('OMITTED');
  });

  it('lists songs, lyrics and Music tags', () => {
    const doc = script('>INT. ROOM - DAY');
    doc.content!.push(el('character', 'ANN'), el('lyrics', 'Fly me to the moon'), {
      type: 'action', content: [{ type: 'text', text: 'Slow waltz', marks: [{ type: 'productionTag', attrs: { tagId: 'm' } }] }],
    });
    const tags = [{ id: 'm', categoryId: 'music', name: 'Slow waltz', text: 'Slow waltz' } as never];
    expect(list(doc, { part: 'music', tags })).toEqual(['Fly me to the moon|Lyrics|1|Fly me to the moon', 'Slow waltz|Music tag|1|Slow waltz']);
  });

  it('lists a musical\'s songs by title, without their lyrics', () => {
    const doc = script('>INT. ROOM - DAY');
    doc.content!.push(el('customElement', 'Open Road', { customTypeId: SONG_TITLE_ID }), el('character', 'ANN'), el('lyrics', 'I am leaving Tulsa'));
    expect(clearanceReport(input(doc, { part: 'music' })).rows.map((r) => r[0])).toEqual(['Open Road']);
  });
});

describe('scripts in other languages', () => {
  it('finds names without the English word lists', () => {
    const doc = script('>INT. CASA - DÍA', 'Un anuncio de Coca-Cola. Ana mira a Pedro Ruiz.', '@ANA: Vamos a Sevilla.');
    expect(list(doc, { language: 'es' })).toEqual(['Characters|ANA||1', 'In dialogue|Sevilla||1', 'In description|Coca-Cola|Product or brand|1', 'In description|Pedro Ruiz||1', 'Locations|CASA - DÍA||1']);
  });

  it('says so where a capital does not mark a name', () => {
    const doc = script('>INT. HAUS - TAG', 'Der Hund und die Katze. Tel. 030-555-0142.');
    const table = clearanceReport(input(doc, { language: 'de' }));
    expect(table.rows.map((r) => r[1])).toEqual(['030-555-0142', 'HAUS - TAG']);
    expect(table.notes!.some((n) => n.includes('were not looked for'))).toBe(true);
  });

  it('reads a German script as German when no language is set', () => {
    const doc = script('>INT. HAUS - TAG', 'Der Hund liegt auf dem Boden und die Katze ist nicht da.', '@ANNA: Ich habe auch noch einen Brief, und wir sind mit dem Zug da.');
    const table = clearanceReport(input(doc, { language: readingLanguage(doc, null) }));
    expect(table.rows.map((r) => r[1])).toEqual(['ANNA', 'HAUS - TAG']);
    expect(table.notes!.some((n) => n.includes('were not looked for'))).toBe(true);
  });

  it('says so in a script without capitals that has a Latin word in it', () => {
    const doc = script('>INT. घर - DAY', 'राम TV देखता है और सीता उसके साथ बैठी है।', '@राम: यह मेरा घर है।');
    expect(clearanceReport(input(doc, { language: 'hi' })).notes!.some((n) => n.includes('were not looked for'))).toBe(true);
    const english = script('>INT. HOUSE - DAY', 'Sam watches TV in Boston. A card reads घर.');
    expect(clearanceReport(input(english)).notes!.some((n) => n.includes('were not looked for'))).toBe(false);
  });
});
