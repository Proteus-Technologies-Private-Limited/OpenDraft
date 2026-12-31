import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import type { JSONContent } from '@tiptap/react';
import { dialogueEvents } from './dialogueList';
import {
  formatClock, hasHeadings, parseClock, postProductionDocx, postProductionOutline, postProductionRows, postProductionTiming, readPostScriptSettings,
  savedPostScript, type PostProductionOptions,
} from './postProductionScript';
import type { PodcastSettings } from './podcastExport';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';

const el = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({
  type, content: [{ type: 'text', text }], ...(attrs ? { attrs } : {}),
});
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const timing = DEFAULT_TIMING_OPTIONS;

const script = doc(
  el('newAct', 'ACT ONE'),
  el('sceneHeading', 'INT. DINER - NIGHT'),
  el('action', 'SUPER: “LONDON, 1944”'),
  el('action', 'Maya stirs a pot. The PHONE RINGS.'),
  el('character', "MAYA (V.O.) (CONT'D)"),
  el('parenthetical', '(quietly)'),
  { type: 'dialogue', content: [{ type: 'text', text: 'It was never ' }, { type: 'text', text: 'about the soup.', marks: [{ type: 'bold' }] }] },
  el('character', 'DEV'),
  el('dialogue', '¿Dónde está?', { lang: 'es' }),
  el('lyrics', 'Oh, the river.'),
  el('endOfAct', 'END OF ACT ONE'),
);
const outline = postProductionOutline(script, timing);
const typed = (change: Partial<PodcastSettings> = {}): PodcastSettings => ({ start: '10:00:00', length: '', edits: outline.chapters.map(() => ({})), ...change });
const options: PostProductionOptions = {
  title: 'Soup & Co', episode: 'Series 1, Episode 2', productionId: '10/0580/0001', company: 'Wildcard', language: 'en',
  at: postProductionTiming(outline, typed()).at, total: outline.total, headings: true,
};

describe('clock times', () => {
  it('reads and writes hours, minutes and seconds', () => {
    expect(parseClock('10:00:00')).toBe(36000);
    expect(parseClock(' 0:59:11 ')).toBe(3551);
    for (const bad of ['', '59:11', '10:60:00', '10:00:00:00', 'abc']) expect(parseClock(bad)).toBeNull();
    expect(formatClock(3551.9)).toBe('00:59:11');
  });
});

describe('post-production script rows', () => {
  it('puts speakers and production details in one column, words and sounds in the other', () => {
    expect(postProductionRows(script, timing, options).map((r) => [r.detail, r.words, !!r.bold])).toEqual([
      ['Programme starts', '', true],
      ['ACT ONE', '', true],
      ['INT. DINER - NIGHT', '', true],
      ['On-screen text: LONDON, 1944', '', true],
      ['', '(PHONE RINGS)', false],
      ['MAYA (V.O.)', 'It was never about the soup.', false],
      ['DEV (IN SPANISH)', '¿Dónde está?', false],
      ['DEV (SUNG)', 'Oh, the river.', false],
      ['END OF ACT ONE', '', true],
      ['Programme ends', '', true],
    ]);
  });

  it('leaves the headings out when they are not wanted', () => {
    const details = postProductionRows(script, timing, { ...options, headings: false }).map((r) => r.detail);
    expect(details).not.toContain('INT. DINER - NIGHT');
    expect(details).not.toContain('ACT ONE');
  });

  const column = (...content: JSONContent[]): JSONContent => ({ type: 'dualDialogueColumn', content });
  const dual: JSONContent = { type: 'dualDialogue', content: [
    column(el('character', 'ANA'), el('dialogue', 'Stop right there, Bo.'), el('parenthetical', '(louder)'), el('dialogue', 'Stop!')),
    column(el('character', 'BO (O.S.)'), el('dialogue', 'I am going on.'), el('parenthetical', '(running)'), el('dialogue', 'Goodbye, Ana, goodbye!')),
  ] };

  /** A script on its own estimate. */
  const estimatedRows = (d: JSONContent, opts = timing) => {
    const own = postProductionOutline(d, opts);
    const { at } = postProductionTiming(own, typed({ edits: own.chapters.map(() => ({})) }));
    return postProductionRows(d, opts, { ...options, at, total: own.total });
  };

  it('puts dual dialogue in order of time and says who speaks over whom', () => {
    // Slow enough for each line to start in a second of its own.
    const rows = estimatedRows(doc(dual), { ...timing, pacingMultiplier: 10 });
    const times = rows.map((r) => r.time);
    expect([...times].sort()).toEqual(times);
    expect(rows.slice(1, -1).map((r) => [r.detail, r.words])).toEqual([
      ['ANA (AT THE SAME TIME AS BO)', 'Stop right there, Bo.'],
      ['BO (O.S., AT THE SAME TIME AS ANA)', 'I am going on.'],
      ['BO (O.S., AT THE SAME TIME AS ANA)', 'Goodbye, Ana, goodbye!'],
      ['ANA (AT THE SAME TIME AS BO)', 'Stop!'],
    ]);
  });

  it('leaves omitted scenes out of the grid, the scene times and the running time', () => {
    const omitted = el('sceneHeading', 'OMITTED', { omitted: true });
    const [act, ...rest] = script.content!;
    const cut = doc(act, omitted, ...rest, omitted);
    expect(postProductionRows(cut, timing, options)).toEqual(postProductionRows(script, timing, options));
    expect(postProductionOutline(cut, timing)).toEqual(outline);
    expect(hasHeadings(doc(omitted, el('action', 'Rain.')))).toBe(false);
  });

  it('starts at the given time and never runs backwards', () => {
    const times = postProductionRows(script, timing, options).map((r) => r.time);
    expect(times[0]).toBe('10:00:00');
    expect(times.at(-1)).toBe(formatClock(36000 + outline.total));
    expect([...times].sort()).toEqual(times);
    const both = estimatedRows(doc(...script.content!, dual)).map((r) => r.time);
    expect([...both].sort()).toEqual(both);
  });

  it('fits the times to the running time and to a scene start that was typed', () => {
    const two = doc(...script.content!, el('sceneHeading', 'EXT. STREET - DAY'), el('character', 'DEV'), el('dialogue', 'Wait!'));
    const scenes = postProductionOutline(two, timing);
    const edits = scenes.chapters.map(() => ({}));
    const rows = (change: Partial<PodcastSettings>) => {
      const fitted = postProductionTiming(scenes, { start: '10:00:00', length: '', edits, ...change });
      expect(fitted.ok).toBe(true);
      return postProductionRows(two, timing, { ...options, at: fitted.at, total: scenes.total });
    };
    const start = (list: ReturnType<typeof rows>) => list.find((r) => r.detail === 'EXT. STREET - DAY')!.time;
    expect(rows({ length: '59:11' }).at(-1)!.time).toBe('10:59:11');
    const at = edits.map((_, i) => (i === edits.length - 1 ? { time: '10:20:30' } : {}));
    const both = rows({ length: '0:59:11', edits: at });
    expect(start(both)).toBe('10:20:30');
    expect(both.at(-1)!.time).toBe('10:59:11');
    // The lines before it are stretched, those after follow it.
    expect(both.find((r) => r.words === 'Oh, the river.')!.time > rows({}).find((r) => r.words === 'Oh, the river.')!.time).toBe(true);
    expect(both.find((r) => r.words === 'Wait!')!.time >= '10:20:30').toBe(true);
  });

  it('says which typed time cannot be used', () => {
    expect(postProductionTiming(outline, typed({ start: '10:00' })).problems.start).toBe('format');
    expect(postProductionTiming(outline, typed({ length: 'an hour' })).problems.length).toBe('format');
    expect(postProductionTiming(outline, typed({ length: '0:00' })).ok).toBe(false);
  });

  it('keeps only what was typed, and reads it back', () => {
    const fresh = readPostScriptSettings(undefined, outline, 'Soup');
    expect(fresh.clock.start).toBe('10:00:00');
    expect(savedPostScript(fresh, outline, 'Soup')).toBeUndefined();
    const changed = { fields: { ...fresh.fields, productionId: '10/0580' }, clock: { ...fresh.clock, length: '59:11' } };
    const saved = savedPostScript(changed, outline, 'Soup');
    expect(saved).toEqual({ productionId: '10/0580', length: '59:11' });
    expect(readPostScriptSettings(saved, outline, 'Soup')).toEqual(changed);
  });

  it('lists an AV script by its rows, with its sound directions, and a row with no duration without a time', () => {
    const cell = (side: string, ...content: JSONContent[]): JSONContent => ({ type: 'avCell', attrs: { side }, content });
    const row = (duration: string | null, ...audio: JSONContent[]): JSONContent => ({
      type: 'avRow', attrs: { duration }, content: [cell('video', el('avPara', 'A street.')), cell('audio', ...audio)],
    });
    const av = doc({ type: 'avBlock', content: [
      row('0:10', el('avDirection', 'SFX: RAIN'), el('character', 'HOST'), el('avPara', 'Welcome.')),
      row(null, el('avPara', 'And goodbye.')),
    ] });
    // A heading between AV blocks is not listed, so there is nothing to choose.
    expect(hasHeadings(doc(el('sceneHeading', 'INT. STUDIO - DAY'), ...av.content!))).toBe(false);
    expect(hasHeadings(script)).toBe(true);
    expect(postProductionRows(av, timing, options).slice(1, -1).map((r) => [r.time, r.detail, r.words])).toEqual([
      ['10:00:00', '', '(RAIN)'],
      ['10:00:00', 'HOST', 'Welcome.'],
      ['', '', 'And goodbye.'],
    ]);
  });

  it('leaves the dialogue list as it was: no sounds or headings', () => {
    expect(dialogueEvents(script, timing).some((e) => e.kind)).toBe(false);
  });
});

describe('the Word document', () => {
  it('names the programme on every page, repeats the column heads and keeps dialogue in one weight', async () => {
    const zip = await JSZip.loadAsync(await (await postProductionDocx(script, timing, options, { width: 8.27, height: 11.69, rtl: false })).arrayBuffer());
    const xml = await zip.file('word/document.xml')!.async('string');
    const headers = await Promise.all(zip.file(/word\/header\d+\.xml/).map((f) => f.async('string')));
    expect(headers.length).toBeGreaterThan(0);
    for (const header of headers) {
      expect(header).toContain('Soup &amp; Co – Series 1, Episode 2 – 10/0580/0001');
      expect(header).toContain('PAGE');
    }
    expect(xml).toContain('<w:tblHeader/>');
    const runOf = (text: string) => xml.split('<w:r>').find((r) => r.includes(text))!;
    expect(runOf('It was never about the soup.')).not.toContain('<w:b/>');
    expect(runOf('INT. DINER - NIGHT')).toContain('<w:b/>');
    // The front page says what the times are.
    expect(xml).toContain('Times are estimated from the script.');
  });
});
