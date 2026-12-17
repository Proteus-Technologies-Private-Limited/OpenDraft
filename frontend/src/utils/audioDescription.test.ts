import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { DAPT_PROFILE, audioDescriptionCues, describeHeading, formatAudioDescription, overruns } from './audioDescription';
import { DEFAULT_TIMING_OPTIONS, elementTimeline } from './scriptTiming';

const el = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });
const opts = DEFAULT_TIMING_OPTIONS;

const script: JSONContent = { type: 'doc', content: [
  el('sceneHeading', 'INT. KITCHEN - NIGHT'),
  el('action', 'Maya stirs a pot.'),
  el('character', 'MAYA'),
  el('dialogue', 'It was never about the soup.'),
  el('transition', 'CUT TO:'),
  el('sceneHeading', 'EXT. HARBOUR WALL - DAWN'),
  el('action', 'Dev sits alone, a cold coffee in both hands, watching the boats go out one by one past the lighthouse.'),
  el('character', 'DEV'),
  el('dialogue', 'Morning.'),
] };

describe('audio description', () => {
  it('reads a scene heading as a describer says it', () => {
    expect(describeHeading('INT. KITCHEN - NIGHT')).toBe('Kitchen. Night.');
    expect(describeHeading('INT./EXT. CAR - MOVING - DAY')).toBe('Car. Moving. Day.');
    expect(describeHeading('EXT. HARBOUR WALL')).toBe('Harbour wall.');
  });

  it('puts each run of what is seen in the gap before the next line, leaving edits out', () => {
    const cues = audioDescriptionCues(script, opts);
    expect(cues.map((c) => c.text)).toEqual([
      'Kitchen. Night. Maya stirs a pot.',
      'Harbour wall. Dawn. Dev sits alone, a cold coffee in both hands, watching the boats go out one by one past the lighthouse.',
    ]);
    const timeline = elementTimeline(script, opts);
    expect(cues[0].start).toBe(0);
    expect(cues[0].end).toBeCloseTo(timeline[2].startSeconds, 9);
    expect(cues[1].end).toBeCloseTo(timeline[7].startSeconds, 9);
    expect(cues.every((c) => c.end > c.start)).toBe(true);
  });

  it('flags a description that takes longer to say than its gap, and keeps it whole', () => {
    const cue = { start: 1, end: 2, text: 'one two three four five six seven eight', spokenSeconds: 3 };
    expect(overruns(cue)).toBe(true);
    const xml = formatAudioDescription([cue], { title: 'Soup & Co', language: 'en' });
    expect(xml).toContain('daptm:descType="x-overrun"');
    expect(xml).toContain('<p>one two three four five six seven eight</p>');
  });

  it('writes a DAPT audio description script', () => {
    const xml = formatAudioDescription([{ start: 0, end: 2.5, text: 'Maya <alone> stirs.', spokenSeconds: 1 }], { title: 'Soup & Co', language: 'fr' });
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<tt xmlns="http://www.w3.org/ns/ttml"')).toBe(true);
    for (const attr of [`ttp:contentProfiles="${DAPT_PROFILE}"`, 'daptm:scriptType="preRecording"', 'daptm:scriptRepresents="visual.nonText"', 'xml:lang="fr"', 'daptm:langSrc=""']) {
      expect(xml).toContain(attr);
    }
    expect(xml).toContain('<ttm:title>Soup &amp; Co</ttm:title>');
    expect(xml).toContain('<div xml:id="ad1" begin="0.000s" end="2.500s" daptm:represents="visual.nonText">\n      <p>Maya &lt;alone&gt; stirs.</p>\n    </div>');
    expect(xml).not.toContain('ttm:desc');
    const opened = (xml.match(/<(?![?/])[^>]*[^/]>/g) ?? []).length;
    expect((xml.match(/<\//g) ?? []).length).toBe(opened);
  });
});
