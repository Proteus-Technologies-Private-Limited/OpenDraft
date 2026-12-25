import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import {
  chapterTitle, chapterWarnings, chaptersJson, chaptersText, episodeChapters, episodeOutline, episodeTiming, formatClock,
  parseClock, readPodcastSettings, savedPodcast, transcriptFile, transcriptSpeeches, type PodcastSettings,
} from './podcastExport';
import { DEFAULT_TIMING_OPTIONS as opts } from './scriptTiming';

const el = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({
  type, content: [{ type: 'text', text }], ...(attrs ? { attrs } : {}),
});
const cue = (id: string, text: string) => el('customElement', text, { customTypeId: id });
const scene = (heading: string, line: string, seconds = 60) => [
  el('sceneHeading', heading, { timingOverride: seconds }), el('character', 'HOST'), el('dialogue', line),
];
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const episode = doc(...scene('SCENE 1: THE LIGHTHOUSE', 'Welcome back.'), ...scene('SCENE 2', 'Up we go.', 120), ...scene('SCENE 3', 'Goodnight.'));

const settings = (change: Partial<PodcastSettings> = {}, chapters = 3): PodcastSettings =>
  ({ start: '', length: '', edits: Array.from({ length: chapters }, () => ({})), ...change });

describe('podcast chapters', () => {
  it('titles a chapter from its scene heading', () => {
    expect(chapterTitle('SCENE 1: THE LIGHTHOUSE')).toBe('The Lighthouse');
    expect(chapterTitle('SCENE 12. INT. KEEPER\'S ROOM - NIGHT')).toBe('Keeper\'s Room. Night');
    expect(chapterTitle('SCENE 1')).toBe('Scene 1');
    expect(chapterTitle('Interview with NASA')).toBe('Interview with NASA');
    expect(chapterTitle('SCENERY')).toBe('Scenery');
  });

  it('starts a chapter at each scene, on the runtime estimate', () => {
    const { chapters, total } = episodeOutline(episode, opts);
    expect(chapters.map((c) => [c.title, Math.round(c.estimate)])).toEqual([['The Lighthouse', 0], ['Scene 2', 60], ['Scene 3', 180]]);
    expect(total).toBeCloseTo(240, 5);
  });

  it('gives what is heard before the first scene a chapter, but not the show\'s title', () => {
    const titled = episodeOutline(doc(el('showEpisode', 'THE SHOW'), ...episode.content!), opts);
    expect(titled.chapters.map((c) => c.title)).toEqual(['The Lighthouse', 'Scene 2', 'Scene 3']);
    expect(titled.chapters[0].estimate).toBe(0);
    const cold = episodeOutline(doc(cue('musicCue', 'MUSIC: THEME.'), ...episode.content!), opts);
    expect(cold.chapters.map((c) => c.title)).toEqual(['Introduction', 'The Lighthouse', 'Scene 2', 'Scene 3']);
    expect(cold.chapters[1].estimate).toBeGreaterThan(0);
  });

  it('uses the acts of a script with no scenes', () => {
    const acts = doc(el('newAct', 'PART ONE'), el('dialogue', 'One.'), el('newAct', 'PART TWO'), el('dialogue', 'Two.'));
    expect(episodeOutline(acts, opts).chapters.map((c) => c.title)).toEqual(['Part One', 'Part Two']);
    expect(episodeOutline(doc(), opts)).toEqual({ chapters: [], total: 0 });
  });

  it('writes a list for the description and the Podcasting 2.0 file', () => {
    const outline = episodeOutline(episode, opts);
    const s = settings({ edits: [{ title: 'Hello' }, {}, {}] });
    const chapters = episodeChapters(outline, s, episodeTiming(outline, s).at);
    expect(chaptersText(chapters)).toBe('00:00:00 Hello\n00:01:00 Scene 2\n00:03:00 Scene 3');
    expect(JSON.parse(chaptersJson(chapters, 'Episode 1'))).toEqual({
      version: '1.2.0', title: 'Episode 1',
      chapters: [{ startTime: 0, title: 'Hello' }, { startTime: 60, title: 'Scene 2' }, { startTime: 180, title: 'Scene 3' }],
    });
  });

  it('joins a chapter left out to the one before, and warns about what apps refuse', () => {
    const outline = episodeOutline(episode, opts);
    const s = settings({ edits: [{ skip: true }, { skip: true }, {}] });
    const chapters = episodeChapters(outline, s, episodeTiming(outline, s).at);
    expect(chapters.map((c) => c.title)).toEqual(['The Lighthouse', 'Scene 3']);
    expect(chapterWarnings(chapters)).toEqual(['few']);
    expect(chapterWarnings([0, 29, 90].map((start) => ({ start, title: 'x' })))).toEqual(['close']);
    expect(chapterWarnings([0, 30, 60].map((start) => ({ start, title: 'x' })))).toEqual([]);
  });
});

describe('fitting the estimate to the recording', () => {
  const outline = episodeOutline(episode, opts);
  const times = (s: PodcastSettings) => episodeChapters(outline, s, episodeTiming(outline, s).at).map((c) => Math.round(c.start));

  it('spreads the finished length, and shifts for what plays before the script', () => {
    expect(times(settings({ length: '8:00' }))).toEqual([0, 120, 360]);
    expect(times(settings({ start: '0:30' }))).toEqual([0, 90, 210]);
    expect(times(settings({ start: '1:00', length: '9:00' }))).toEqual([0, 180, 420]);
  });

  it('fits the rest between the chapter times typed', () => {
    const s = settings({ edits: [{}, {}, { time: '6:00' }] });
    expect(times(s)).toEqual([0, 120, 360]);
    // Past the last known time the script runs as estimated.
    expect(episodeTiming(outline, s).at(240)).toBeCloseTo(420, 5);
  });

  it('points at a time it cannot use and leaves it out', () => {
    const bad = episodeTiming(outline, settings({ length: '1:00', edits: [{}, { time: 'soon' }, { time: '4:00' }] }));
    expect(bad.problems).toEqual({ start: undefined, length: 'order', chapters: [undefined, 'format', undefined] });
    expect(bad.ok).toBe(false);
    expect(episodeTiming(outline, settings({ edits: [{}, { time: '3:00' }, { time: '2:00' }] })).problems.chapters[2]).toBe('order');
    expect(episodeTiming(outline, settings()).ok).toBe(true);
  });

  it('reads and writes clock times', () => {
    expect(['4:05', '1:02:30', '75:00', '0:01.5'].map(parseClock)).toEqual([245, 3750, 4500, 1.5]);
    expect(['90', '1:75', '1:60:00', '', '1:2'].map(parseClock)).toEqual([null, null, null, null, null]);
    expect([0, 245, 3750].map(formatClock)).toEqual(['0:00', '4:05', '1:02:30']);
  });
});

describe('what is kept in the script', () => {
  const { chapters } = episodeOutline(episode, opts);

  it('comes back as it was typed, and nothing typed keeps nothing', () => {
    const s = settings({ length: '8:00', edits: [{ title: 'Hello' }, { time: '2:10' }, { skip: true }] });
    expect(readPodcastSettings(JSON.parse(JSON.stringify(savedPodcast(s, chapters))), chapters)).toEqual(s);
    expect(savedPodcast(settings(), chapters)).toBeUndefined();
    expect(readPodcastSettings({ start: 4, chapters: [null, 7] }, chapters)).toEqual(settings());
  });

  it('follows a scene that is renumbered when another is added before it', () => {
    const saved = savedPodcast(settings({ edits: [{}, { time: '2:10' }, {}] }), chapters);
    const longer = doc(...scene('SCENE 1: THE LIGHTHOUSE', 'Welcome back.'), ...scene('SCENE 2', 'A new one.'),
      ...scene('SCENE 3', 'Up we go.'), ...scene('SCENE 4', 'Goodnight.'));
    expect(readPodcastSettings(saved, episodeOutline(longer, opts).chapters).edits).toEqual([{}, {}, { time: '2:10' }, {}]);
  });

  it('keeps an edit when the first lines of its scene are rewritten', () => {
    const saved = savedPodcast(settings({ edits: [{}, { time: '2:10' }, {}] }), chapters);
    const rewritten = doc(...scene('SCENE 1: THE LIGHTHOUSE', 'Welcome back.'), ...scene('SCENE 2', 'Climb!'), ...scene('SCENE 3', 'Goodnight.'));
    expect(readPodcastSettings(saved, episodeOutline(rewritten, opts).chapters).edits[1]).toEqual({ time: '2:10' });
  });
});

describe('podcast transcript', () => {
  const script = doc(
    el('sceneHeading', 'SCENE 1', { timingOverride: 60 }), cue('soundEffect', 'SFX: RAIN.'),
    el('character', 'ANNA-MARIE'), el('dialogue', 'Tea & <biscuits>?'),
    el('character', 'KEEPER (OFF)'), el('dialogue', 'Please.'),
    el('sceneHeading', 'SCENE 2', { timingOverride: 60 }), el('character', 'KEEPER'), el('dialogue', 'Goodnight.'),
  );
  const outline = episodeOutline(script, opts);
  const s = settings({ length: '4:00' }, 2);
  const { at } = episodeTiming(outline, s);
  const page = { title: 'Episode 1', chapters: episodeChapters(outline, s, at), language: 'en' };

  it('stretches with the chapters and stays inside the audio', () => {
    const speeches = transcriptSpeeches(script, at, true, opts);
    expect(speeches[3].start).toBeGreaterThanOrEqual(120);
    const last = speeches[speeches.length - 1];
    expect(last.start + last.seconds).toBeCloseTo(240, 5);
  });

  it('names speakers in WebVTT once, and in the words of SubRip', () => {
    const vtt = transcriptFile(transcriptSpeeches(script, at, true, opts), 'vtt', page);
    expect(vtt).toContain('[RAIN]');
    expect(vtt).toContain('<v Anna-Marie>Tea &amp; &lt;biscuits&gt;?');
    expect(vtt).not.toContain('Anna-Marie:');
    const srt = transcriptFile(transcriptSpeeches(script, at, false, opts), 'srt', page);
    expect(srt).toContain('Anna-Marie: Tea & <biscuits>?');
    expect(srt).toContain('Keeper: Please.');
    expect(srt).not.toContain('[RAIN]');
    expect(srt).not.toContain('Keeper: Goodnight.');
  });

  it('writes a web page with the chapters as headings', () => {
    const html = transcriptFile(transcriptSpeeches(script, at, true, opts), 'html', page);
    expect(html).toContain('<html lang="en" dir="ltr">');
    expect(html).toContain('<cite>Anna-Marie:</cite>\n<time>');
    expect(html).toContain('<p>Tea &amp; &lt;biscuits&gt;?</p>');
    expect(html.indexOf('<h2>Scene 1</h2>')).toBeLessThan(html.indexOf('[RAIN]'));
    expect(html.indexOf('<h2>Scene 2</h2>')).toBeGreaterThan(html.indexOf('Please.'));
    expect(html.indexOf('<h2>Scene 2</h2>')).toBeLessThan(html.indexOf('Goodnight.'));
  });
});
