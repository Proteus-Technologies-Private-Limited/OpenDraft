import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import type { JSONContent } from '@tiptap/react';
import { sheetsToXlsx } from './avSpreadsheet';
import { dialogueEvents, screenText } from './dialogueList';
import { dialogueListToDapt, dubbingSheets, glossaryEntries, otherNames, writtenForm, type DubbingOptions, type DubbingScript } from './dubbingPack';
import { DEFAULT_TIMING_OPTIONS, computeSceneTiming } from './scriptTiming';
import { FRAME_RATES, formatFrames, formatTimecodeAt, parseTimecode } from './timecode';

const el = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({
  type, content: [{ type: 'text', text }], ...(attrs ? { attrs } : {}),
});
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const opts = DEFAULT_TIMING_OPTIONS;
const rate = (id: string) => FRAME_RATES.find((r) => r.id === id)!;

const script = doc(
  el('sceneHeading', "INT. McKENNA'S DINER - NIGHT"),
  el('action', 'SUPER: “LONDON, 1944”'),
  el('action', 'McKenna stirs a pot.'),
  el('character', 'MCKENNA (V.O.)'),
  el('parenthetical', '(quietly)'),
  el('dialogue', 'It was never about the soup. It was Globex & me.'),
  el('parenthetical', '(beat)'),
  el('dialogue', 'Never.'),
  el('sceneHeading', 'EXT. STREET - DAY', { sceneNumber: '12A' }),
  el('character', "DEV (CONT'D)"),
  el('dialogue', '¿Dónde está?', { lang: 'es' }),
  el('lyrics', 'Oh, the river.'),
  el('dialogue', 'Ask Globex. I hate Globex.'),
);

const input = (d: JSONContent, extra: Partial<DubbingScript> = {}): DubbingScript => ({
  doc: d, characterProfiles: [], tags: [], tagCategories: [], timing: opts, locations: [], ...extra,
});
const options: DubbingOptions = {
  title: 'Soup & Co', language: 'en', target: 'fr', rate: rate('25'), startFrame: 25 * 3600,
  dialogueList: true, glossary: true, asRecorded: true,
};

describe('timecode', () => {
  it('counts frames at the programme rate', () => {
    expect(formatTimecodeAt(1.5, rate('24'))).toBe('00:00:01:12');
    expect(formatTimecodeAt(61.04, rate('25'), 25 * 3600)).toBe('01:01:01:01');
    // An hour of 23.976 runs 3.6 seconds short on its own timecode.
    expect(formatTimecodeAt(3600, rate('23.976'))).toBe('00:59:56:10');
  });

  it('skips two frame numbers a minute in drop-frame, but not each tenth', () => {
    const drop = rate('29.97-drop');
    expect(formatFrames(1799, drop)).toBe('00:00:59;29');
    expect(formatFrames(1800, drop)).toBe('00:01:00;02');
    expect(formatFrames(17982, drop)).toBe('00:10:00;00');
    expect(formatTimecodeAt(3600, drop)).toBe('01:00:00;00');
  });

  it('reads back every timecode it writes', () => {
    for (const r of FRAME_RATES) {
      for (let f = 0; f < 120_000; f += 7) expect(parseTimecode(formatFrames(f, r), r)).toBe(f);
    }
  });

  it('refuses what is not a timecode at the rate', () => {
    for (const bad of ['', '1:00', '01:00:00:25', '01:60:00:00', '24:00:00:00', 'abc']) expect(parseTimecode(bad, rate('25'))).toBeNull();
    expect(parseTimecode('00:01:00;00', rate('29.97-drop'))).toBeNull();
  });
});

describe('dialogue list', () => {
  it('lists each line with its speaker, scene and notes, a new event at each direction', () => {
    const events = dialogueEvents(script, opts);
    expect(events.map((e) => [e.scene, e.speaker, e.text, e.offScreen, e.notes])).toEqual([
      ['1', '', 'LONDON, 1944', false, []],
      ['1', 'MCKENNA', 'It was never about the soup. It was Globex & me.', true, ['V.O.', 'quietly']],
      ['1', 'MCKENNA', 'Never.', true, ['V.O.', 'beat']],
      ['12A', 'DEV', '¿Dónde está?', false, []],
      ['12A', 'DEV', 'Oh, the river.', false, ['Sung']],
      ['12A', 'DEV', 'Ask Globex. I hate Globex.', false, []],
    ]);
    expect(events[0].onScreenText).toBe(true);
    expect(events[3].language).toBe('es');
    for (let i = 1; i < events.length; i++) expect(events[i].start!).toBeGreaterThanOrEqual(events[i - 1].end! - 1e-9);
    expect(events[5].end).toBeCloseTo(computeSceneTiming(script, opts).totalSeconds, 0);
  });

  it('gives dual dialogue the same time and names the other voice', () => {
    const column = (...content: JSONContent[]): JSONContent => ({ type: 'dualDialogueColumn', content });
    const [a, b] = dialogueEvents(doc({ type: 'dualDialogue', content: [
      column(el('character', 'ANA'), el('dialogue', 'Stop!')), column(el('character', 'BO'), el('dialogue', 'Go on!')),
    ] }), opts);
    expect([a.start, a.end]).toEqual([b.start, b.end]);
    expect(a.end!).toBeGreaterThan(a.start!);
    expect([a.notes, b.notes]).toEqual([['At the same time as BO'], ['At the same time as ANA']]);
  });

  it('times an AV script by its rows and keeps a line whose row has no duration', () => {
    const cell = (side: string, ...content: JSONContent[]): JSONContent => ({ type: 'avCell', attrs: { side }, content });
    const row = (duration: string | null, video: JSONContent, ...audio: JSONContent[]): JSONContent => ({
      type: 'avRow', attrs: { duration }, content: [cell('video', video), cell('audio', ...audio)],
    });
    const events = dialogueEvents(doc({ type: 'avBlock', content: [
      row('0:05', el('avGraphic', 'The harbour'), el('character', 'NARRATOR'), el('dialogue', 'The harbour wakes.')),
      row(null, el('avPara', 'Wide.'), el('avPara', 'Never timed.')),
    ] }), opts);
    expect(events.map((e) => [e.start, e.end, e.scene, e.speaker, e.text])).toEqual([
      [0, 5, '1', '', 'The harbour'],
      [0, 5, '1', 'NARRATOR', 'The harbour wakes.'],
      [null, null, '2', '', 'Never timed.'],
    ]);
  });

  it('reads the text a line of action puts on screen', () => {
    expect(screenText('Black. SUPER: "Two years later" over rain.')).toBe('Two years later');
    expect(screenText('TITLE CARD: THE END')).toBe('THE END');
    expect(screenText('Her job title: plumber.')).toBe('');
  });
});

describe('names glossary', () => {
  it('lists characters, places and names said aloud, with what the profiles know', () => {
    const profile = { name: 'MCKENNA', gender: 'Female', role: 'Lead', age: '40', description: '<p>A cook.</p>', pronunciation: 'muh-KEN-uh' };
    const place = { name: 'STREET', aliases: [], pronunciation: 'street', fullName: 'Baker Street', description: '' };
    const entries = glossaryEntries(input(script, {
      characterProfiles: [profile as never], locations: [place as never],
    }), dialogueEvents(script, opts), 'en');
    expect(entries.map((e) => [e.kind, e.name, e.first])).toEqual([
      ['person', 'McKenna', '1'], ['person', 'DEV', '12A'],
      ['place', "McKENNA'S DINER", '1'], ['place', 'STREET', '12A'],
      ['other', 'Globex', '1'],
    ]);
    expect(entries[0]).toMatchObject({ gender: 'Female', say: 'muh-KEN-uh', notes: 'Lead; 40; A cook.' });
    expect(entries[3]).toMatchObject({ say: 'street', notes: 'Baker Street' });
  });

  it('keeps out sentence starts, ordinary words, single mentions, weekdays and characters', () => {
    const lines = [
      'Hello. Did Mom call? Then Mom left. My mom always does.', 'I said NOT now. It is NOT fair. Do not.',
      'Call the FBI. Then the FBI came.', 'See you Monday. No, on Monday.', 'Only Initech, once.',
      'We met Mr. Chen and Maya. Yes, Mr. Chen and Maya.', 'At the Bank of Ohio. That Bank of Ohio.',
    ];
    expect(otherNames(lines, new Set(['MAYA']), 'en')).toEqual(['Bank of Ohio', 'FBI', 'Mr Chen']);
    expect(otherNames(['Northern Star owns it. Northern Star wins.', 'Then Globex. Globex sued. Yes. Yes.'], new Set(), 'en')).toEqual(['Globex', 'Northern Star']);
    expect(otherNames(['Das Haus. Das Haus.'], new Set(), 'de')).toEqual([]);
  });

  it('writes a name the way the script does', () => {
    expect(writtenForm('ANA', 'ANA waits. Banana. Ana sits.')).toBe('Ana');
    expect(writtenForm('GUARD', 'The guard sleeps.')).toBe('GUARD');
  });
});

describe('dubbing pack', () => {
  it('has a sheet for each part, with columns to fill in for the dub', () => {
    const sheets = dubbingSheets(input(script), options);
    expect(sheets.map((s) => s.name)).toEqual(['About', 'Dialogue list', 'Names glossary', 'As-recorded script']);
    expect(sheets[1].grid[1]).toEqual(['1', expect.stringMatching(/^01:00:/), expect.stringMatching(/^01:00:/), '1', 'On-screen text', '', 'LONDON, 1944', '']);
    expect(sheets[1].grid[4].at(-1)).toBe('In Spanish');
    expect(sheets[3].grid[0]).toEqual(['#', 'In', 'Out', 'Character', 'Original dialogue', 'Translation (French)', 'As recorded (French)', 'Notes']);
    expect(sheets.every((s) => s.grid.every((r) => r.length === s.grid[0].length))).toBe(true);
    expect(dubbingSheets(input(script), { ...options, glossary: false, asRecorded: false }).length).toBe(2);
  });

  it('writes a workbook with a sheet for each, named once', async () => {
    const zip = await JSZip.loadAsync(await (await sheetsToXlsx([
      { name: 'List', grid: [['A'], ['1 < 2']] }, { name: 'list', grid: [['B']] },
    ])).arrayBuffer());
    expect(await zip.file('xl/workbook.xml')!.async('string')).toMatch(/name="List".*name="list 2"/);
    expect(await zip.file('xl/worksheets/sheet1.xml')!.async('string')).toContain('1 &lt; 2');
  });

  it('writes the dialogue list as a DAPT original-language transcript', () => {
    const xml = dialogueListToDapt(dialogueEvents(script, opts), { title: 'Soup & Co', language: 'en' });
    expect(xml).toContain('daptm:scriptType="originalTranscript"');
    expect(xml).toContain('daptm:scriptRepresents="audio.dialogue visual.text"');
    expect(xml).toContain('<ttm:title>Soup &amp; Co</ttm:title>');
    expect(xml).toContain('<ttm:agent type="character" xml:id="character1"><ttm:name type="alias">MCKENNA</ttm:name></ttm:agent>');
    expect(xml).toMatch(/daptm:represents="audio.dialogue" ttm:agent="character1" daptm:onScreen="OFF"/);
    expect(xml).toContain('<p xml:lang="es" daptm:langSrc="es">¿Dónde está?</p>');
    expect(xml).toContain('<ttm:desc daptm:descType="x-note">quietly</ttm:desc>');
  });
});
