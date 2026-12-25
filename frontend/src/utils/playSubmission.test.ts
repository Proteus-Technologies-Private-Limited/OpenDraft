/**
 * File → Export → Submission Package… for a stage script: the cover letter
 * and the playwright's production resume.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { jsonBlockText } from './nodeText';
import { packageFileNames, submissionLogEntry, type SubmissionDetails } from './submissionPackage';
import {
  coverLetter, letterMinutes, loadResume, normalizeResume, productionHistory, resumeDocument, saveResume, speakingCharacters,
  type ResumeEntry,
} from './playSubmission';

const DETAILS: SubmissionDetails = {
  title: 'The Harbour Light',
  author: 'Jane Doe',
  genre: 'Drama',
  logline: 'A keeper’s daughter must keep the light burning.',
  comparables: '',
  synopsis: '',
  bio: 'Jane writes for the stage.',
  contact: 'jane@example.com',
  representation: '',
};

let next = 0;
const entry = (patch: Partial<ResumeEntry>): ResumeEntry =>
  ({ id: String(next++), section: 'fullLength', title: 'The Harbour Light', kind: 'production', where: '', year: '', ...patch });

const RESUME = [
  entry({ kind: 'reading', where: 'Quay Studio', year: '2023' }),
  entry({ title: 'Salt', where: 'Old Mill', year: '2021' }),
  entry({ title: 'the harbour light ', where: 'Soho Theatre', year: '2024–2025' }),
  entry({ section: 'award', title: 'Tide Prize, finalist', where: 'Tide Festival', year: '2022' }),
  entry({ section: 'short', title: 'Ten Minutes' }),
  entry({ title: '  ', where: 'Nowhere', year: '2030' }),
];
const lines = (doc: JSONContent) => (doc.content ?? []).map(jsonBlockText);

describe('the production resume', () => {
  it('groups a play’s productions under one title, newest first', () => {
    expect(lines(resumeDocument(RESUME, DETAILS))).toEqual([
      'JANE DOE', 'Production Resume', '', 'jane@example.com', '',
      'FULL-LENGTH PLAYS',
      'the harbour light',
      '\u2022 Production, Soho Theatre, 2024–2025',
      '\u2022 Reading, Quay Studio, 2023',
      'Salt',
      '\u2022 Production, Old Mill, 2021',
      '',
      'SHORT PLAYS', 'Ten Minutes', '',
      'AWARDS AND HONOURS', 'Tide Prize, finalist, Tide Festival, 2022',
    ]);
  });

  describe('on this device', () => {
    beforeEach(() => localStorage.clear());

    it('is kept for the next play', () => {
      expect(loadResume()).toEqual([]);
      saveResume(RESUME);
      expect(loadResume()).toEqual(RESUME);
    });

    it('reads damaged storage as no resume', () => {
      localStorage.setItem('opendraft:productionResume', '{broken');
      expect(loadResume()).toEqual([]);
    });
  });

  it('keeps what it can of an entry it does not know', () => {
    expect(normalizeResume([null, 'x', { id: 'a', section: 'grant', title: 'Fund', kind: 7 }]))
      .toEqual([{ id: 'a', section: 'other', title: 'Fund', kind: 'production', where: '', year: '' }]);
  });
});

describe('the cover letter', () => {
  const facts = { recipient: 'Quay Studio', minutes: 90, characters: 4, history: '', scriptIncluded: true, resumeIncluded: true };

  it('gives the play, what it needs, where it has been and what is included', () => {
    const history = productionHistory(RESUME, DETAILS.title);
    expect(coverLetter(DETAILS, { ...facts, history })).toBe([
      'Dear Quay Studio,',
      'I’m submitting The Harbour Light (Drama) for your consideration.',
      DETAILS.logline,
      'Running time: about 90 min\nSpeaking characters: 4\nProduction history: Production, Soho Theatre, 2024–2025; Reading, Quay Studio, 2023',
      DETAILS.bio,
      'The script is included. My production resume is included. Thank you for your time.',
      'Best regards,\nJane Doe\njane@example.com',
    ].join('\n\n') + '\n');
  });

  it('leaves out what is not known, and offers a script that is not included', () => {
    const letter = coverLetter({ ...DETAILS, genre: '' }, { ...facts, minutes: 0, characters: 0, scriptIncluded: false, resumeIncluded: false });
    expect(letter).toContain('I’m submitting The Harbour Light for your consideration.');
    expect(letter).toContain('May I send you the script? Thank you for your time.');
    expect(letter).not.toMatch(/Running time|Speaking characters|Production history|resume/);
  });

  it('counts each speaker once, without scene headings and inside dual dialogue', () => {
    const cue = (text: string): JSONContent => ({ type: 'character', content: [{ type: 'text', text }] });
    expect(speakingCharacters({
      type: 'doc',
      content: [cue('MAYA'), cue("MAYA (CONT'D)"), { type: 'dualDialogue', content: [{ type: 'dualDialogueColumn', content: [cue('Ben')] }] }, cue('')],
    })).toBe(2);
  });

  it('rounds the running time', () => {
    expect([0, 9.6 * 60, 87 * 60].map(letterMinutes)).toEqual([0, 10, 85]);
  });
});

describe('a play’s files', () => {
  it('names the cover letter for the play and the resume for the writer', () => {
    const names = packageFileNames(DETAILS, { anonymous: false, recipient: '' }, { play: true });
    expect(names.letter).toBe('The Harbour Light - Cover Letter.txt');
    expect(names.resume).toBe('Jane Doe - Production Resume.pdf');
  });

  it('logs a play submission', () => {
    expect(submissionLogEntry('Quay Studio', [], new Date(2026, 0, 2), 'x', true).type).toBe('Play submission');
  });
});
