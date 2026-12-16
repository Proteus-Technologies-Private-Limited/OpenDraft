import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { prompterLines, prompterSpeakers } from './prompterScript';

const el = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });

const script: JSONContent = { type: 'doc', content: [
  { type: 'titlePage', content: [el('title', 'Harbour')] },
  el('sceneHeading', 'EXT. HARBOUR - DAWN'),
  el('action', 'Boats rock.'),
  el('character', 'MAYA (V.O.)'),
  el('parenthetical', '(low)'),
  el('dialogue', 'They are late.'),
  { type: 'dualDialogue', content: [
    { type: 'dualColumn', content: [el('character', 'DEV'), el('dialogue', 'Not yet.')] },
    { type: 'dualColumn', content: [el('character', 'MAYA'), el('dialogue', 'Look.')] },
  ] },
  el('transition', 'CUT TO:'),
  { type: 'avBlock', content: [{ type: 'avRow', content: [
    { type: 'avCell', attrs: { side: 'video' }, content: [el('avShot', 'WIDE'), el('avPara', 'The pier.')] },
    { type: 'avCell', attrs: { side: 'audio' }, content: [el('avDirection', 'Gulls.'), el('avPara', 'Every morning, the same.')] },
  ] }] },
] };

const read = (lines: ReturnType<typeof prompterLines>) => lines.map((l) => `${l.kind}:${l.text}`);

describe('teleprompter script', () => {
  it('reads the whole script in order, leaving out the title page', () => {
    expect(read(prompterLines(script))).toEqual([
      'heading:EXT. HARBOUR - DAWN', 'action:Boats rock.', 'character:MAYA (V.O.)', 'parenthetical:(low)', 'dialogue:They are late.',
      'character:DEV', 'dialogue:Not yet.', 'character:MAYA', 'dialogue:Look.', 'transition:CUT TO:',
      'direction:WIDE', 'direction:The pier.', 'direction:Gulls.', 'dialogue:Every morning, the same.',
    ]);
  });

  it('keeps only what is said aloud', () => {
    expect(read(prompterLines(script, { spokenOnly: true }))).toEqual([
      'character:MAYA (V.O.)', 'dialogue:They are late.', 'character:DEV', 'dialogue:Not yet.',
      'character:MAYA', 'dialogue:Look.', 'dialogue:Every morning, the same.',
    ]);
  });

  it('keeps one speaker\'s cues and lines, under any extension', () => {
    expect(read(prompterLines(script, { speaker: 'maya' }))).toEqual([
      'character:MAYA (V.O.)', 'parenthetical:(low)', 'dialogue:They are late.', 'character:MAYA', 'dialogue:Look.',
    ]);
    expect(prompterSpeakers(script)).toEqual(['MAYA', 'DEV']);
  });

  it('counts a cue with any parenthetical as the same speaker', () => {
    const doc = { type: 'doc', content: [
      { type: 'character', content: [{ type: 'text', text: 'MAYA (INTO RADIO)' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'Copy that.' }] },
      { type: 'character', content: [{ type: 'text', text: 'SAM' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'Over.' }] },
    ] };
    expect(prompterSpeakers(doc)).toEqual(['MAYA', 'SAM']);
    expect(prompterLines(doc, { speaker: 'MAYA' }).map((l) => l.text)).toEqual(['MAYA (INTO RADIO)', 'Copy that.']);
  });
});
