import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { formatSubtitles, isSoundWord, soundLine, soundsInAction, subtitleCues, wrapSubtitleText } from './subtitles';
import { DEFAULT_TIMING_OPTIONS, computeSceneTiming } from './scriptTiming';

const el = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({
  type, content: [{ type: 'text', text }], ...(attrs ? { attrs } : {}),
});
const opts = DEFAULT_TIMING_OPTIONS;

const script: JSONContent = { type: 'doc', content: [
  el('sceneHeading', 'INT. KITCHEN - NIGHT'),
  el('action', 'Maya stirs a pot.'),
  el('character', 'MAYA (V.O.)'),
  el('parenthetical', '(quietly)'),
  el('dialogue', 'It was never about the soup.'),
  el('action', 'Dev walks in.'),
  el('character', 'DEV'),
  el('dialogue', 'Then what was it about? Because I have been standing in this kitchen for an hour and nobody will tell me anything.'),
] };

describe('subtitles', () => {
  it('wraps to lines of 42 characters', () => {
    const lines = wrapSubtitleText('Then what was it about? Because I have been standing in this kitchen for an hour.');
    expect(lines.every((l) => l.length <= 42)).toBe(true);
    expect(lines.join(' ')).toBe('Then what was it about? Because I have been standing in this kitchen for an hour.');
  });

  it('times each speech of a screenplay on the runtime estimate, in order and within the script', () => {
    const cues = subtitleCues(script, opts);
    expect(cues[0]).toMatchObject({ speaker: 'MAYA', lines: ['It was never about the soup.'] });
    expect(cues.slice(1).every((c) => c.speaker === 'DEV')).toBe(true);
    expect(cues.length).toBe(3);
    for (let i = 1; i < cues.length; i++) expect(cues[i].start).toBeGreaterThanOrEqual(cues[i - 1].end - 1e-9);
    expect(cues.every((c) => c.end > c.start && c.lines.length <= 2)).toBe(true);
    expect(cues[cues.length - 1].end).toBeCloseTo(computeSceneTiming(script, opts).totalSeconds, 0);
  });

  it('spreads a scene given its own time over its lines', () => {
    const timed: JSONContent = { ...script, content: [el('sceneHeading', 'INT. KITCHEN - NIGHT', { timingOverride: 120 }), ...script.content!.slice(1)] };
    const cues = subtitleCues(timed, opts);
    expect(cues[cues.length - 1].end).toBeCloseTo(120, 5);
  });

  it('times an AV script by its rows, and skips a row with no duration', () => {
    const cell = (side: string, ...content: JSONContent[]): JSONContent => ({ type: 'avCell', attrs: { side }, content });
    const row = (duration: string | null, ...audio: JSONContent[]): JSONContent => ({
      type: 'avRow', attrs: { duration }, content: [cell('video', el('avPara', 'Wide shot.')), cell('audio', ...audio)],
    });
    const av: JSONContent = { type: 'doc', content: [{ type: 'avBlock', content: [
      row('0:05', el('character', 'NARRATOR'), el('dialogue', 'The harbour wakes.')),
      row(null, el('avPara', 'Never timed.')),
      row('0:04', el('avDirection', 'Gulls.'), el('avPara', 'Boats go out.')),
    ] }] };
    const cues = subtitleCues(av, opts);
    expect(cues.map((c) => [c.start, c.end, c.speaker, c.lines.join(' ')])).toEqual([
      [0, 5, 'NARRATOR', 'The harbour wakes.'],
      [5, 9, '', 'Boats go out.'],
    ]);
  });

  it('writes SubRip and WebVTT', () => {
    const cues = [{ start: 0, end: 2.5, speaker: 'MAYA', lines: ['Fish & chips', '<now>'] }, { start: 3661.001, end: 3662, speaker: '', lines: ['Hi.'] }];
    expect(formatSubtitles(cues, 'srt')).toBe('1\n00:00:00,000 --> 00:00:02,500\nFish & chips\n<now>\n\n2\n01:01:01,001 --> 01:01:02,000\nHi.\n');
    expect(formatSubtitles(cues, 'vtt')).toBe('WEBVTT\n\n00:00:00.000 --> 00:00:02.500\n<v MAYA>Fish &amp; chips\n&lt;now&gt;\n\n01:01:01.001 --> 01:01:02.000\nHi.\n');
  });

  describe('captions for deaf and hard-of-hearing viewers', () => {
    const sdhScript: JSONContent = { type: 'doc', content: [
      el('sceneHeading', 'INT. KITCHEN - NIGHT'),
      el('action', 'MAYA PATEL (30s) stirs a pot. The PHONE RINGS.'),
      el('character', 'MAYA'),
      el('dialogue', 'Not now.'),
      el('action', 'A DOOR SLAMS. INT shot, CLOSE ON the pot.'),
      el('character', 'MAYA (CONT\'D)'),
      el('lyrics', 'Soup for one again'),
      el('character', 'DEV (O.S.)'),
      el('dialogue', 'Hello?'),
    ] };

    it('names a speaker when the speaker changes, marks sung lines and adds sounds from action', () => {
      const text = subtitleCues(sdhScript, opts, { sdh: true }).map((c) => c.lines.join(' '));
      expect(text).toEqual([
        '[PHONE RINGS]',
        'MAYA: Not now.',
        '[DOOR SLAMS]',
        '\u266A Soup for one again \u266A',
        'DEV: Hello?',
      ]);
    });

    it('keeps captions in time order with sounds on no speaker', () => {
      const cues = subtitleCues(sdhScript, opts, { sdh: true });
      for (let i = 1; i < cues.length; i++) expect(cues[i].start).toBeGreaterThanOrEqual(cues[i - 1].start);
      expect(cues.filter((c) => c.lines[0].startsWith('[')).every((c) => c.speaker === '' && c.end - c.start <= 3 + 1e-9)).toBe(true);
    });

    it('leaves plain subtitles as they were', () => {
      expect(subtitleCues(sdhScript, opts).map((c) => c.lines.join(' '))).toEqual(['Not now.', 'Soup for one again', 'Hello?']);
    });

    it('takes sound and music cues from radio and podcast scripts', () => {
      const radio: JSONContent = { type: 'doc', content: [
        { type: 'customElement', attrs: { customTypeId: 'soundEffect' }, content: [{ type: 'text', text: 'SFX: Waves crashing.' }] },
        { type: 'customElement', attrs: { customTypeId: 'musicCue' }, content: [{ type: 'text', text: 'MUSIC: slow strings' }] },
        el('character', 'ANNA'),
        el('dialogue', 'Listen.'),
      ] };
      expect(subtitleCues(radio, opts, { sdh: true }).map((c) => c.lines.join(' '))).toEqual(['[WAVES CRASHING]', '[MUSIC: SLOW STRINGS]', 'ANNA: Listen.']);
    });

    it('takes an AV script\'s audio directions as sounds', () => {
      const cell = (side: string, ...content: JSONContent[]): JSONContent => ({ type: 'avCell', attrs: { side }, content });
      const av: JSONContent = { type: 'doc', content: [{ type: 'avBlock', content: [
        { type: 'avRow', attrs: { duration: '0:04' }, content: [cell('video', el('avPara', 'Harbour.')), cell('audio', el('avDirection', 'Gulls.'), el('character', 'NARRATOR'), el('dialogue', 'Dawn.'))] },
      ] }] };
      expect(subtitleCues(av, opts, { sdh: true }).map((c) => c.lines.join(' '))).toEqual(['[GULLS]', 'NARRATOR: Dawn.']);
    });

    it('finds sounds in capitals but not names, directions or introductions', () => {
      const names = new Set(['MAYA']);
      expect(soundsInAction('Maya hears a KNOCK. MAYA turns. A car HONKS twice.', names)).toEqual(['[KNOCK]', '[HONKS]']);
      expect(soundsInAction('JOHN SMITH (40s) enters. CLOSE ON the TV.')).toEqual([]);
      expect(soundsInAction('BANG! BANG!')).toEqual(['[BANG!]', '[BANG!]']);
      expect(soundsInAction('A BARISTA calls out orders. A FIGURE emerges. Then: FOOTSTEPS. The door SWINGS open.')).toEqual(['[FOOTSTEPS]']);
      expect(soundLine('SFX: thunder rolls.')).toBe('[THUNDER ROLLS]');
    });

    it('leaves out supers, props, signs, character introductions and names (review of #471)', () => {
      const names = new Set(['HOLT', 'RAY']);
      expect(soundsInAction('SUPER: LONDON, 1999.')).toEqual([]);
      expect(soundsInAction('INSERT: THE LETTER. It is unsigned.')).toEqual([]);
      expect(soundsInAction('She reaches for the GUN. Two COPS wait outside.')).toEqual([]);
      expect(soundsInAction('DETECTIVE RAY HOLT, fifties, steps in.')).toEqual([]);
      expect(soundsInAction('A sign reads "NO PARKING".')).toEqual([]);
      expect(soundsInAction('A sign reads “NO PARKING BY ORDER”. The PHONE RINGS.')).toEqual(['[PHONE RINGS]']);
      expect(soundsInAction('HOLT SCREAMS.', names)).toEqual([]);
      expect(soundsInAction('The PHONE RINGS.')).toEqual(['[PHONE RINGS]']);
    });

    it('takes a sound after an article, whatever the verb', () => {
      const cases: Array<[string, string[]]> = [
        ['A GUNSHOT rings out.', ['[GUNSHOT]']],
        ['An EXPLOSION rocks the pier.', ['[EXPLOSION]']],
        ['The ALARM blares.', ['[ALARM]']],
        ['A SCREAM echoes down the hall.', ['[SCREAM]']],
        ['A SIREN wails.', ['[SIREN]']],
      ];
      for (const [text, sounds] of cases) expect(soundsInAction(text), text).toEqual(sounds);
    });

    it('leaves out things that share a word with a sound', () => {
      for (const text of ['The RING glints.', 'A DRONE hovers.', 'He opens the box: a DIAMOND RING.', 'She climbs the FIRE ESCAPE.', 'A POP STAR waves.', 'He opens a CAN OF POP.']) {
        expect(soundsInAction(text), text).toEqual([]);
      }
      expect(soundsInAction('We hear a PHONE RING. MACHINE GUN FIRE. A LOUD POP.')).toEqual(['[PHONE RING]', '[MACHINE GUN FIRE]', '[LOUD POP]']);
    });

    it('goes on after a super in quotes', () => {
      expect(soundsInAction('SUPER: "LONDON, 1944" The PHONE RINGS.')).toEqual(['[PHONE RINGS]']);
      expect(soundsInAction('TITLE: "LATER" A DOOR SLAMS.')).toEqual(['[DOOR SLAMS]']);
    });

    it('knows the forms of a sound word', () => {
      for (const w of ['RINGS', 'RINGING', 'SLAMMED', 'SLAMS', 'CRIES', 'EXPLODES', 'GUNSHOTS', 'FOOTSTEPS', 'KNOCK']) expect(isSoundWord(w)).toBe(true);
      for (const w of ['GUN', 'COPS', 'LONDON', 'PARKING', 'DETECTIVE', 'BARISTA']) expect(isSoundWord(w)).toBe(false);
    });

    it('keeps a sung line marked on every caption it spreads over', () => {
      const song: JSONContent = { type: 'doc', content: [
        el('character', 'MAYA'),
        el('lyrics', 'Soup for one again tonight, the kettle sings along, the window holds the city light and I hold on to the song'),
      ] };
      const cues = subtitleCues(song, opts, { sdh: true });
      expect(cues.length).toBeGreaterThan(1);
      for (const c of cues) {
        expect(c.lines[0].startsWith('\u266A') || c.lines[0].startsWith('MAYA: \u266A')).toBe(true);
        expect(c.lines[c.lines.length - 1].endsWith('\u266A')).toBe(true);
        expect(c.lines.every((l) => l.length <= 42)).toBe(true);
      }
    });

    it('holds a sound line in an AV row to 3 seconds and gives the speech the rest', () => {
      const cell = (side: string, ...content: JSONContent[]): JSONContent => ({ type: 'avCell', attrs: { side }, content });
      const av: JSONContent = { type: 'doc', content: [{ type: 'avBlock', content: [
        { type: 'avRow', attrs: { duration: '0:20' }, content: [cell('video', el('avPara', 'Harbour.')), cell('audio', el('avDirection', 'Gulls and the long low horn of a ferry leaving the harbour.'), el('character', 'NARRATOR'), el('dialogue', 'Dawn.'))] },
      ] }] };
      const cues = subtitleCues(av, opts, { sdh: true });
      expect(cues[0].end - cues[0].start).toBeCloseTo(3, 9);
      expect(cues[cues.length - 1].end).toBeCloseTo(20, 9);
    });
  });
});
