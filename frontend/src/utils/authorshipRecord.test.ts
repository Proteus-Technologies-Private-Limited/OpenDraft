import { describe, it, expect } from 'vitest';
import { authorshipRecord, sessionDays } from './authorshipRecord';
import { sha256Hex } from './sha256';

const at = (h: number, m = 0, day = 29) => new Date(2026, 9, day, h, m).getTime();

describe('the authorship record', () => {
  const input = {
    scriptTitle: 'Night Train',
    text: 'INT. TRAIN - NIGHT\nShe waits.',
    words: 5,
    pages: 1,
    sessions: [
      { script: 's1', start: at(14), end: at(14, 30), words: 120, pages: 1 },
      { script: 's1', start: at(9), end: at(10, 15), words: 300, pages: 2 },
      { script: 's1', start: at(9, 0, 30), end: at(9, 45, 30), words: 80, pages: 0 },
    ],
    checkIns: [
      { hash: 'bbb222', date: '2026-10-30T12:00:00Z', message: 'Second draft' },
      { hash: 'aaa111', date: '2026-10-29T12:00:00Z', message: 'First draft' },
    ],
    authors: [{ name: 'Sam', chars: 300 }, { name: 'Ana', chars: 100 }],
    aiWords: 40,
    kdpAi: { texts: 'someExtensive', images: 'none', translations: '', tools: ' Ollama ' } as const,
    generatedAt: new Date(2026, 10, 1, 8),
  };

  it('prints a summary, the sessions, words per day, the check-ins and Who Wrote What', () => {
    const tables = authorshipRecord(input);
    expect(tables).toHaveLength(6);
    const [summary, sessions, days, checkIns, authors, ai] = tables;
    expect(summary.rows).toContainEqual(['SHA-256 of the script exported as Plain Text (.txt)', sha256Hex(input.text)]);
    expect(summary.rows.some((r) => r[1] === 'Night Train')).toBe(true);
    // Oldest first, whatever order they came in.
    expect(sessions.rows.map((r) => r[4])).toEqual([300, 120, 80]);
    expect(days.rows.map((r) => [r[1], r[3]])).toEqual([[2, 420], [1, 80]]);
    expect(checkIns.rows.map((r) => r[1])).toEqual(['aaa111', 'bbb222']);
    expect(authors.rows.map((r) => [r[0], r[1]])).toEqual([['Sam', 300], ['Ana', 100]]);
    expect(ai.rows.map((r) => r[1])).toEqual(['40', 'Some sections, with extensive editing', 'None', 'Ollama']);
  });

  it('leaves out Use of AI when nothing was logged or answered', () => {
    const kdpAi = { texts: '', images: '', translations: '', tools: '' } as const;
    expect(authorshipRecord({ ...input, aiWords: 0, kdpAi })).toHaveLength(5);
    expect(authorshipRecord({ ...input, aiWords: 3, kdpAi })[5].rows).toHaveLength(1);
  });

  it('never prints 0 for AI text, and says what the log leaves out', () => {
    const ai = authorshipRecord({ ...input, aiWords: 0 })[5];
    expect(ai.rows[0][1]).toBe('None logged');
    expect(ai.summary).toContain('before OpenDraft began keeping this log');
  });

  it('lists version ids with no author column', () => {
    const checkIns = authorshipRecord(input)[3];
    expect(checkIns.columns).toHaveLength(3);
    expect(checkIns.rows[0]).toHaveLength(3);
  });

  it('says so when the check-ins could not be read, instead of claiming none', () => {
    const [summary, , , checkIns] = authorshipRecord({ ...input, checkIns: null });
    const row = summary.rows.find((r) => r[0] === summary.rows[9][0])!;
    expect(row[1]).not.toBe('0');
    expect(checkIns.rows).toEqual([]);
    expect(checkIns.summary).toBe(row[1]);
  });

  it('says it is not proof of authorship', () => {
    expect(authorshipRecord(input)[0].rows).toHaveLength(14);
  });

  it('still makes a record with nothing logged', () => {
    const tables = authorshipRecord({ ...input, sessions: [], checkIns: [], authors: [] });
    expect(tables[1].rows).toEqual([]);
    expect(tables[3].rows).toEqual([]);
    expect(tables[4].rows).toEqual([]);
  });

  it('groups sessions by the day they started', () => {
    expect(sessionDays(input.sessions).map((d) => [d.key, d.sessions, d.words, Math.round(d.minutes)])).toEqual([
      ['2026-10-29', 2, 420, 105], ['2026-10-30', 1, 80, 45],
    ]);
  });
});
