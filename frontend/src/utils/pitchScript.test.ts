/**
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') { testWindow.atob = atob; testWindow.btoa = btoa; }

const {
  draftPitchScript, mergePitchScripts, pitchScriptReport, pitchTiming, readPitchScript, splitWriters, withoutSpeaker, READING_SIZE,
} = await import('./pitchScript');
const { pitchDocumentPdf } = await import('./pitchDocument');
const { coveragePdf, coverageDocx } = await import('./scriptCoverageExport');
const { extractPdfPages } = await import('./pdfImport');

const series = { world: 'The World', tone: 'The Tone', seasonOne: 'Season One', laterSeasons: 'Later Seasons' };
const draftText = {
  opening: (title: string) => `This is ${title}.`, cover: 'Cover', story: 'The Story', glance: 'At a Glance', characters: 'Characters',
  castingLine: (who: string) => `Think of: ${who}`, series, writer: 'About the writer',
};
const details = {
  title: 'Night Watch', author: 'Ann Lee & Bo Cruz', genre: 'Drama', logline: 'A comet slows down.', comparables: '',
  synopsis: 'Maya watches the sky.', bio: 'We met at sea.', contact: '', representation: '',
};
const content = {
  details, length: '3 pages',
  characters: [
    { name: 'Rosa', role: 'Lead', age: '40', castingLine: 'Columbo', description: 'An astronomer.', imageUrl: null },
    { name: 'Sam', role: '', age: '', description: 'Her brother.', imageUrl: null },
  ],
  series: { world: 'A drowned city.', tone: '', seasonOne: 'The water rises.', laterSeasons: 'The water falls.' },
};
const labels = {
  heading: 'Pitch to Read Aloud', title: 'Title', length: 'Length', lengthValue: (time: string, pace: number) => `${time} at ${pace} words a minute`,
  speakers: 'Who speaks', speaker: (n: number) => `Speaker ${n}`, slide: (name: string) => `Slide: ${name}`,
};
const about = { title: 'Night Watch', author: details.author };
const words = (n: number) => Array.from({ length: n }, () => 'word').join(' ');
const turn = (id: string, speaker: string, text: string, slide = '') => ({ id, speaker, text, slide });
const two = [{ id: 's1', name: 'Ann' }, { id: 's2', name: '' }];
const pdfText = async (bytes: Uint8Array) => (await extractPdfPages(bytes.slice().buffer as ArrayBuffer))
  .map((p) => p.lines.map((l) => l.segments.map((s) => s.text).join(' ')).join('\n'));
const page = { width: 8.5, height: 11 };
const pdfOptions = { page, language: 'en', rtl: false, tagged: true, pageLabel: (n: number, t: number) => `${n} of ${t}`, listSize: READING_SIZE };

describe('pitch to read aloud', () => {
  it.each([['two', 2], ['five', 5]])('drafts a cue for each page of the pitch, in the order the Pitch Document prints them, with %s characters', async (_, count) => {
    const characters = ['Rosa', 'Sam', 'Kim', 'Lee', 'Dee'].slice(0, count).map((name) => ({ ...content.characters[0], name }));
    const script = draftPitchScript({ ...content, characters }, draftText);
    const cues = script.turns.map((t) => t.slide).filter(Boolean);
    expect(cues).toEqual([
      'Cover', 'The Story', 'The World', 'At a Glance', 'Characters', ...(count > 4 ? ['Characters'] : []),
      'Season One', 'Later Seasons', 'About the writer',
    ]);
    if (count > 4) expect(script.turns.filter((t) => t.slide === 'Characters').map((t) => t.text.split('\n')[0])).toEqual(['Rosa', 'Dee']);
    const pages = await pdfText(await pitchDocumentPdf({ ...content, characters }, {
      ...draftText, writtenBy: (a) => a, logline: 'Logline', synopsis: 'Synopsis', genre: 'Genre', length: 'Length', comparables: 'Comparable titles',
      contact: 'Contact', representation: 'Representation', page: (n, t) => `${n} of ${t}`,
    }, async () => null));
    expect(pages).toHaveLength(cues.length);
    cues.slice(1).forEach((cue, i) => expect(pages[i + 1]).toContain(cue));
  });

  it('shares the parts between the writers in turn', () => {
    const script = draftPitchScript(content, draftText);
    expect(script.speakers.map((s) => s.name)).toEqual(['Ann Lee', 'Bo Cruz']);
    expect(script.turns.slice(0, 3).map((t) => t.speaker)).toEqual(['s1', 's2', 's1']);
    const rosa = script.turns.find((t) => t.slide === 'Characters');
    expect(rosa?.text).toBe('Rosa\nThink of: Columbo\nAn astronomer.');
    expect(draftPitchScript({ ...content, details: { ...details, author: '' } }, draftText).speakers).toEqual([{ id: 's1', name: '' }]);
  });

  it('tells writers apart without splitting a name', () => {
    expect(splitWriters('Ann Lee, Bo Cruz and Cy Day')).toEqual(['Ann Lee', 'Bo Cruz', 'Cy Day']);
    expect(splitWriters('Sam Ford, Jr. / Sandy Anderson')).toEqual(['Sam Ford, Jr.', 'Sandy Anderson']);
  });

  it('times each part at the pace, leaving out notes in brackets', () => {
    const timing = pitchTiming({
      speakers: two, pace: 120, minutes: null,
      turns: [turn('t1', 's1', words(120)), turn('t2', 's2', `[hold for a laugh] ${words(60)}`), turn('t3', 's1', words(20))],
    });
    expect(timing.turns.map((t) => t.start)).toEqual([0, 60, 90]);
    expect(timing.total).toBe(100);
    expect(timing.speakers).toEqual({ s1: 70, s2: 30 });
  });

  it('gives a removed speaker’s parts to the first of the others, and keeps the last speaker', () => {
    const script = { speakers: two, pace: 120, minutes: null, turns: [turn('t1', 's2', 'Hi.')] };
    const one = withoutSpeaker(script, 's2');
    expect(one.turns[0].speaker).toBe('s1');
    expect(withoutSpeaker(one, 's1')).toBe(one);
  });

  it('reads back what the script keeps, and survives anything else', () => {
    const script = draftPitchScript(content, draftText);
    expect(readPitchScript(JSON.parse(JSON.stringify(script)))).toEqual(script);
    for (const bad of [undefined, null, 'x', [], {}, { speakers: [] }, { speakers: [null] }]) expect(readPitchScript(bad)).toBeNull();
    const mended = readPitchScript({ speakers: [{ id: 's1' }], turns: [{ id: 't1', speaker: 's9' }, { id: 't1' }, 7], pace: 0, minutes: -1 });
    expect(mended).toEqual({ speakers: [{ id: 's1', name: '' }], turns: [turn('t1', 's1', '')], pace: 140, minutes: null });
  });

  it('prints a heading at each change of slide, and each part under who says it and when', () => {
    const report = pitchScriptReport({
      speakers: two, pace: 120, minutes: null,
      turns: [turn('t1', 's1', words(120)), turn('t2', 's2', 'Hello.', 'Map'), turn('t3', 's1', ''), turn('t4', 's1', '', 'Photo')],
    }, about, labels);
    expect(report.lists?.map((l) => [l.heading, l.list.map((c) => c.name)])).toEqual([
      ['', ['Ann · 0:00']], ['Slide: Map', ['Speaker 2 · 1:00']], ['Slide: Photo', []],
    ]);
    expect(report.facts).toEqual([
      { label: 'Title', value: 'Night Watch' },
      { label: 'Length', value: '1:01 at 120 words a minute' }, { label: 'Who speaks', value: 'Ann 1:00 · Speaker 2 0:01' },
    ]);
    const alone = pitchScriptReport({ speakers: [two[0]], pace: 120, minutes: null, turns: [turn('t1', 's1', 'Hi.')] }, about, labels);
    expect(alone.facts.map((f) => f.label)).toEqual(['Title', 'Length']);
    expect(alone.lists?.[0].list[0].name).toBe('0:00');
  });

  it('saves as a PDF and a Word document', async () => {
    const report = pitchScriptReport(draftPitchScript(content, draftText), about, labels);
    const text = (await pdfText(await coveragePdf(report, pdfOptions))).join('\n');
    for (const part of ['Pitch to Read Aloud', 'Slide: The World', 'A drowned city.', 'Bo Cruz · 0:']) expect(text).toContain(part);
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(await (await coverageDocx(report, pdfOptions)).arrayBuffer());
    const xml = await zip.file('word/document.xml')!.async('string');
    expect(xml).toContain('Slide: The World');
    expect(xml).toContain(`<w:sz w:val="${READING_SIZE * 2}"/>`);
  });

  describe('with two writers', () => {
    const base = { speakers: two, pace: 120, minutes: null, turns: [turn('a', 's1', 'One.'), turn('b', 's2', 'Two.'), turn('c', 's1', 'Three.')] };
    const texts = (script: typeof base) => script.turns.map((t) => t.text);

    it('keeps the parts, speakers and settings each of them changed', () => {
      const merged = mergePitchScripts(base,
        { ...base, minutes: 10 as unknown as null, turns: base.turns.map((t) => (t.id === 'c' ? { ...t, text: 'Mine.' } : t)) },
        { ...base, pace: 150, speakers: [two[0], { id: 's2', name: 'Bo' }], turns: base.turns.map((t) => (t.id === 'a' ? { ...t, text: 'Theirs.' } : t)) });
      expect(texts(merged as typeof base)).toEqual(['Theirs.', 'Two.', 'Mine.']);
      expect(merged).toMatchObject({ pace: 150, minutes: 10, speakers: [{ name: 'Ann' }, { name: 'Bo' }] });
    });

    it('keeps parts both added, and an order one of them changed', () => {
      const [a, b, c] = base.turns;
      const mine = { ...base, turns: [c, a, b, turn('m', 's1', 'Mine.')] };
      const theirs = { ...base, turns: [a, turn('t', 's1', 'Theirs.'), b, c] };
      expect(texts(mergePitchScripts(base, mine, theirs) as typeof base)).toEqual(['Three.', 'One.', 'Theirs.', 'Two.', 'Mine.']);
      expect(texts(mergePitchScripts(base, theirs, mine) as typeof base)).toEqual(['Three.', 'One.', 'Theirs.', 'Two.', 'Mine.']);
    });

    it('takes out what either removed, but never words the other has just changed', () => {
      const [a, b, c] = base.turns;
      const edited = { ...base, turns: [{ ...a, text: 'Edited.' }, b, c] };
      const removed = { ...base, turns: [c] };
      expect(texts(mergePitchScripts(base, edited, removed) as typeof base)).toEqual(['Edited.', 'Three.']);
      expect(texts(mergePitchScripts(base, removed, edited) as typeof base)).toEqual(['Edited.', 'Three.']);
    });

    it('leaves no part without a speaker, and never no speakers', () => {
      const without = mergePitchScripts(base, { ...base, turns: [...base.turns, turn('m', 's2', 'Mine.')] }, withoutSpeaker(base, 's2'));
      expect(without.speakers).toEqual([two[0]]);
      expect(without.turns.every((t) => t.speaker === 's1')).toBe(true);
      const crossed = mergePitchScripts(base, withoutSpeaker(base, 's1'), withoutSpeaker(base, 's2'));
      expect(crossed.speakers).toEqual([two[0]]);
      expect(crossed.turns.every((t) => t.speaker === 's1')).toBe(true);
    });
  });
});
