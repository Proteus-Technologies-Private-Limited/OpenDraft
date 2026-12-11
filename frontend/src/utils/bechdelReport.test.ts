/**
 * The Bechdel test report: two named women (by profile gender) who talk to
 * each other about something other than a man.
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { bechdelReport, bechdelTest } from './bechdelReport';
import type { ReportInput } from './scriptReports';
import { i18next, loadLanguage } from '../i18n';

const T = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });
const line = (who: string, text: string) => [T('character', who), T('dialogue', text)];
const profile = (name: string, gender: string) => ({ name, gender } as never);

const input = (content: JSONContent[], profiles = [profile('MAYA', 'Female'), profile('ROSA', 'woman'), profile('SAM', 'M')]): ReportInput => ({
  doc: { type: 'doc', content },
  characterProfiles: profiles,
  tags: [],
  tagCategories: [],
  timing: DEFAULT_TIMING_OPTIONS,
});

describe('the Bechdel test', () => {
  it('passes on two women talking about something other than a man', () => {
    const result = bechdelTest(input([
      T('sceneHeading', 'INT. LAB - DAY'),
      ...line('MAYA', 'The sample is ready.'), ...line('ROSA (V.O.)', 'Run it twice.'),
    ]));
    expect(result.scenes).toEqual([{ number: '1', heading: 'INT. LAB - DAY', women: ['MAYA', 'ROSA'], conversations: 1, passingLine: 'The sample is ready.' }]);
  });

  it('does not count a conversation about a man, by word or by a male character’s name', () => {
    const result = bechdelTest(input([
      T('sceneHeading', 'INT. LAB - DAY'),
      ...line('MAYA', 'Where is he?'), ...line('ROSA', 'Gone.'),
      T('sceneHeading', 'EXT. QUAY - DAY'),
      ...line('MAYA', 'Did Sam call?'), ...line('ROSA', 'No.'),
    ]));
    expect(result.scenes.map((s) => s.passingLine)).toEqual(['', '']);
    expect(bechdelReport(input([T('sceneHeading', 'INT. LAB - DAY'), ...line('MAYA', 'Where is he?'), ...line('ROSA', 'Gone.')])).summary)
      .toMatch(/mentions a man/);
  });

  it('needs the women to talk to each other: a man’s line in between ends the conversation', () => {
    const result = bechdelTest(input([
      T('sceneHeading', 'INT. LAB - DAY'),
      ...line('MAYA', 'Ready.'), ...line('SAM', 'Ready.'), ...line('ROSA', 'Ready.'),
    ]));
    expect(result.scenes).toEqual([]);
    expect(bechdelReport(input([T('sceneHeading', 'INT. LAB - DAY'), ...line('MAYA', 'Ready.'), ...line('SAM', 'Ready.'), ...line('ROSA', 'Ready.')])).summary)
      .toMatch(/no two named women/);
  });

  it('counts dual dialogue, and reads the gender a writer typed in any case or form', () => {
    const result = bechdelTest(input([
      T('sceneHeading', 'INT. LAB - DAY'),
      { type: 'dualDialogue', content: [
        { type: 'dualDialogueColumn', content: line('MAYA', 'Now!') },
        { type: 'dualDialogueColumn', content: line('ROSA', 'Now!') },
      ] },
    ], [profile('MAYA', 'FEMALE'), profile('Rosa', 'Trans woman')]));
    expect(result.women).toEqual(['MAYA', 'ROSA']);
    expect(result.scenes[0]?.passingLine).toBe('Now!');
  });

  it('says why it fails when fewer than two women have a gender', () => {
    expect(bechdelReport(input([T('sceneHeading', 'INT. LAB - DAY'), ...line('MAYA', 'Hi.')], [profile('MAYA', 'female')])).summary)
      .toMatch(/fewer than two named women/);
  });

  it('counts only the women who have a line', () => {
    const result = bechdelTest(input([T('sceneHeading', 'INT. LAB - DAY'), ...line('MAYA', 'Hi.'), T('action', 'Rosa sleeps.')]));
    expect(result.women).toEqual(['MAYA']);
  });

  it('reads a gender written in a script with vowel signs, composed or not', async () => {
    const before = i18next.language;
    try {
      await loadLanguage('hi');
      await i18next.changeLanguage('hi');
      const decomposed = 'लड़की'.normalize('NFD');
      const result = bechdelTest(input([
        T('sceneHeading', 'INT. LAB - DAY'), ...line('MAYA', 'Ready.'), ...line('ROSA', 'Go.'),
      ], [profile('MAYA', 'महिला'), profile('ROSA', decomposed)]));
      expect(result.women).toEqual(['MAYA', 'ROSA']);
    } finally {
      await i18next.changeLanguage(before);
    }
  });
});
