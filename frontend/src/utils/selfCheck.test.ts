import { describe, expect, it } from 'vitest';
import en from '../locales/en/dialogs.json';
import {
  SELF_CHECK_AREAS, SELF_CHECK_QUESTIONS, SELF_CHECK_TOTAL, answerChanged, filterQuestions, newSelfCheck, readSelfChecks,
  selfChecksValue, withEntry,
} from './selfCheck';

const draft = (name = 'Draft 1') => newSelfCheck(name, new Date(2026, 11, 30));

describe('self-check', () => {
  it('has words for every question and area, and asks none twice', () => {
    const ids = SELF_CHECK_AREAS.flatMap((area) => [...SELF_CHECK_QUESTIONS[area]]);
    expect(new Set(ids).size).toBe(SELF_CHECK_TOTAL);
    expect(Object.keys(en.selfCheck.question).sort()).toEqual([...ids].sort());
    expect(Object.keys(en.selfCheck.area)).toEqual(SELF_CHECK_AREAS);
  });

  it('keeps an answer, a note and scenes, and drops an entry that says nothing', () => {
    const scene = { sceneUid: 'u1', number: '3', heading: 'INT. LAB - DAY' };
    const full = withEntry(draft(), 'hook', () => ({ answer: 'notYet', note: ' Too long ', scenes: [scene] }));
    expect(full.entries.hook).toEqual({ answer: 'notYet', note: 'Too long', scenes: [scene] });
    expect(readSelfChecks(JSON.parse(JSON.stringify(selfChecksValue([full]))))).toEqual([full]);
    expect(withEntry(full, 'hook', () => ({ note: '  ', scenes: [] })).entries).toEqual({});
    expect(full.date).toBe('2026-12-30');
  });

  it('reads damaged data without failing, and keeps a question it does not know', () => {
    for (const raw of [undefined, null, 'x', [], { drafts: 'x' }, { drafts: [null, {}, { name: 'no id' }] }]) {
      expect(readSelfChecks(raw)).toEqual([]);
    }
    const [read] = readSelfChecks({ drafts: [
      { id: 'a', name: 3, entries: { hook: { answer: 'maybe', scenes: [null, {}, { heading: 'EXT. ROAD' }] }, later: { answer: 'yes' }, tone: 'x' } },
      { id: 'a', name: 'a copy' },
    ] });
    expect(read).toEqual({ id: 'a', name: '', date: '', entries: { hook: { scenes: [{ heading: 'EXT. ROAD' }] }, later: { answer: 'yes' } } });
    expect(readSelfChecks({ drafts: [{ id: 'a' }, { id: 'a' }] })).toHaveLength(1);
    expect(selfChecksValue([])).toBeUndefined();
  });

  it('compares answers between drafts, not notes', () => {
    const first = withEntry(withEntry(draft(), 'hook', () => ({ answer: 'notYet' })), 'goal', () => ({ answer: 'yes' }));
    const second = withEntry(withEntry(draft('Draft 2'), 'hook', () => ({ answer: 'yes' })), 'goal', () => ({ answer: 'yes', note: 'p. 4' }));
    expect(answerChanged(second, first, 'hook')).toBe(true);
    expect(answerChanged(second, first, 'goal')).toBe(false);
    expect(filterQuestions('changed', second, first)).toEqual(['hook']);
    expect(filterQuestions('changed', second, null)).toEqual([]);
    expect(filterQuestions('notYet', first, null)).toEqual(['hook']);
    expect(filterQuestions('unanswered', first, null)).toHaveLength(SELF_CHECK_TOTAL - 2);
    expect(filterQuestions('all', first, null)).toHaveLength(SELF_CHECK_TOTAL);
  });
});
