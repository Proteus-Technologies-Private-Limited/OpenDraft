import { describe, expect, it } from 'vitest';
import { frameLevel, lineOwner, maskLine, ownedRanges, rehearsalCharacters, speechEndDetector, turnEnd } from './rehearsal';
import type { ReadLine } from './script';

const line = (index: number, kind: ReadLine['kind'], speaker: string | null, text = 'Words here', cue: string | null = speaker): ReadLine => ({
  index, kind, speaker, cue, direction: null, text, spoken: text, map: [], positions: [], from: index * 20 + 1, to: index * 20 + 15, sceneIndex: 0,
});

describe('Run Lines', () => {
  const lines = [
    line(0, 'action', null, 'Rain.', null),
    line(1, 'character', null, 'JOHN', 'JOHN (V.O.)'),
    line(2, 'dialogue', 'JOHN'),
    line(3, 'parenthetical', 'JOHN', '(beat)'),
    line(4, 'dialogue', 'JOHN'),
    line(5, 'dialogue', 'SARAH'),
    line(6, 'dialogue', 'JOHN'),
  ];

  it('reads a cue, its parentheticals and its dialogue as one turn', () => {
    expect(lineOwner(lines[0])).toBeNull();
    expect(lineOwner(lines[1])).toBe('JOHN');
    expect(turnEnd(lines, 1, 'JOHN')).toBe(4);
    expect(turnEnd(lines, 6, 'JOHN')).toBe(6);
  });

  it('lists the characters who speak, most lines first', () => {
    expect(rehearsalCharacters(lines)).toEqual(['JOHN', 'SARAH']);
  });

  it('masks a line to first letters or blanks, keeping punctuation', () => {
    expect(maskLine("Don't go, Sam!", 'show')).toBe("Don't go, Sam!");
    expect(maskLine("Don't go, Sam!", 'initials')).toBe("D__'t g_, S__!");
    expect(maskLine('Go now.', 'hidden')).toBe('__ ___.');
    // Combining marks stay inside their word.
    expect(maskLine('नमस्ते', 'initials')).toBe('न' + '_'.repeat(Array.from('नमस्ते').length - 1));
  });

  it('hides only the rehearsed dialogue in the script', () => {
    expect(ownedRanges(lines, 'JOHN')).toEqual([2, 4, 6].map((i) => ({ from: lines[i].from, to: lines[i].to })));
  });

  it('decides a line has been said after speech and then quiet', () => {
    const done = speechEndDetector({ threshold: 0.1, minSpeechMs: 300, silenceMs: 1000 });
    expect(done(0, 0)).toBe(false); // quiet before speaking never ends the turn
    expect(done(0, 2000)).toBe(false);
    expect(done(0.5, 2100)).toBe(false);
    expect(done(0.02, 2200)).toBe(false); // a click: too short to count
    expect(done(0, 4000)).toBe(false);
    expect(done(0.5, 4100)).toBe(false);
    expect(done(0.5, 4600)).toBe(false);
    expect(done(0, 4700)).toBe(false); // spoke 600 ms, quiet starts
    expect(done(0.4, 5000)).toBe(false); // still talking: quiet resets
    expect(done(0, 5100)).toBe(false);
    expect(done(0, 6000)).toBe(false);
    expect(done(0, 6100)).toBe(true);
  });

  it('measures the level of a frame of samples', () => {
    expect(frameLevel(new Uint8Array([128, 128, 128]))).toBe(0);
    expect(frameLevel(new Uint8Array([0, 255]))).toBeCloseTo(1, 1);
  });
});
