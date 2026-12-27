/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import type { JSONContent } from '@tiptap/react';

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') { testWindow.atob = atob; testWindow.btoa = btoa; }

const { guideCharacters, guideKept, guideProperties, guideStories, guideTexts, guideWorld, startsInGuide, writersGuide } = await import('./writersGuide');
const { coverageDocx, coveragePdf } = await import('./scriptCoverageExport');
const { newBibleEntry } = await import('./storyBible');
const { extractPdfPages } = await import('./pdfImport');

const el = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });
const episode = (profiles: unknown, ...cues: string[]): JSONContent => ({
  type: 'doc', _characterProfiles: profiles,
  content: [el('sceneHeading', 'INT. LAB - DAY'), ...cues.flatMap((name) => [el('character', name), el('dialogue', 'A line.')])],
} as JSONContent);
const scripts = [{ id: 's1', title: 'Pilot' }, { id: 's2', title: 'The Leap' }];
const board = [
  { id: 'a', kind: 'storyline', name: 'A Story', color: '#111' }, { id: 'b', kind: 'storyline', name: 'Romance', color: '#222' },
  { id: 'e1', kind: 'episode', title: '', stage: 'script', script_id: 's1' }, { id: 'e2', kind: 'episode', title: 'Later', stage: 'story', script_id: '' },
  { id: 'e1:a', kind: 'beat', text: 'Sam wakes up\nas a pilot.' },
];
const content = {
  title: 'Leap', author: 'A. Writer', genre: '', date: '27 December 2026', texts: guideTexts(null), characters: [], world: [], stories: [],
  roleLabel: (role: string) => role,
};

describe('writers’ guide', () => {
  it('puts a character’s profile together from every episode, the last one to fill in a detail winning', () => {
    const characters = guideCharacters([
      episode(JSON.stringify([
        { name: 'SAM', role: 'Lead', description: '<p>A <b>physicist</b>.</p>', speechPattern: 'Short sentences.' }, { name: 'WAITER' },
      ]), 'AL', 'SAM'),
      episode([{ name: 'Al', role: 'Supporting', verbalTics: 'Says “buddy”.' }, { name: 'Sam', description: '', speechPattern: 'Asks questions.' },
        { name: 'GUARD', role: 'Day Player' }, null], 'SAM'),
    ]);
    expect(characters.map((c) => c.name)).toEqual(['SAM', 'Al', 'GUARD']);
    expect(characters[0]).toMatchObject({ role: 'Lead', description: 'A physicist.', speechPattern: 'Asks questions.' });
    expect(characters.map(startsInGuide)).toEqual([true, true, false]);
  });

  it('lists the season from the board, and the scripts by title without one', () => {
    expect(guideStories(board, scripts, scripts)).toEqual([
      { name: '1. Pilot · Script', about: 'A Story: Sam wakes up as a pilot.' }, { name: '2. Later · Story', about: '' },
    ]);
    expect(guideStories(undefined, scripts, scripts)).toEqual([{ name: '1. Pilot', about: '' }, { name: '2. The Leap', about: '' }]);
  });

  it('leaves secrets and research out until they are asked for', () => {
    const world = guideWorld([newBibleEntry('Who sent him', 'secret'), newBibleEntry('The Chamber', 'place'), newBibleEntry('String theory', 'research')]);
    expect(world.map((g) => [g.label, g.starts])).toEqual([['Places', true], ['Secrets', false], ['Research', false]]);
  });

  it('has only the parts with something in them, dos and don’ts as bullets', () => {
    const guide = writersGuide({ ...content, texts: { ...content.texts, tone: 'Warm.\n\nNever cruel.', donts: '- Kill the dog\n• Explain the leap\n\n' } });
    expect(guide.lists).toEqual([
      { heading: 'The Tone', list: [{ name: '', about: 'Warm.' }, { name: '', about: 'Never cruel.' }] },
      { heading: 'Don’t', list: [{ name: '', about: '• Kill the dog' }, { name: '', about: '• Explain the leap' }] },
    ]);
    expect(guide.facts.map((f) => f.label)).not.toContain('Genre');
    expect(writersGuide(content).lists).toEqual([]);
  });

  it('notices a server that dropped a page', () => {
    const sent = { formula: 'A leap, a problem.', dos: '' };
    expect(guideKept(sent, guideProperties(sent))).toBe(true);
    expect(guideKept({ dos: '' }, {})).toBe(true);
    expect(guideKept(sent, { series_tone: 'Warm.' })).toBe(false);
  });

  it('prints as a PDF and opens in Word, with no empty line where a paragraph has no name', async () => {
    const guide = writersGuide({
      ...content,
      texts: { ...content.texts, format: 'An hour, in five acts.' },
      characters: guideCharacters([episode([{ name: 'SAM', role: 'Lead', description: 'A physicist.', sampleDialogue: 'Oh boy.' }])]),
      world: guideWorld([{ ...newBibleEntry('The Chamber', 'place'), description: 'Blue light.', details: { climate: 'Cold' } }]),
      stories: guideStories(board, scripts, scripts),
    });
    const options = { page: { width: 8.5, height: 11 }, language: 'en', rtl: false };
    const pdf = await coveragePdf(guide, { ...options, tagged: true, pageLabel: (n, total) => `${n} of ${total}` });
    const text = (await extractPdfPages(pdf.slice().buffer as ArrayBuffer))
      .flatMap((p) => p.lines.map((l) => l.segments.map((s) => s.text).join(' '))).join('\n');
    expect(text).toMatch(/Writers’ Guide[\s\S]*Leap[\s\S]*An hour, in five acts\.[\s\S]*SAM · Lead[\s\S]*Sample Dialogue: Oh boy\.[\s\S]*Places[\s\S]*Climate and landscape: Cold[\s\S]*1\. Pilot · Script[\s\S]*A Story: Sam wakes/);
    const xml = await (await JSZip.loadAsync(await (await coverageDocx(guide, options)).arrayBuffer())).file('word/document.xml')!.async('string');
    expect(xml).toContain('An hour, in five acts.');
    expect(xml).not.toMatch(/<w:t(?: [^>]*)?(?:\/>|><\/w:t>)/);
  });
});
