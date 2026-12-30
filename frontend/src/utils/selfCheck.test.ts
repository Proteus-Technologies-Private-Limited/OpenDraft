import { describe, expect, it } from 'vitest';
import '../i18n';
import en from '../locales/en/dialogs.json';
import { useEditorStore } from '../stores/editorStore';
import { hydrateEditorStoresFromContent } from './hydrateStores';
import { resetStoresForImport } from './importScreenplay';
import { buildSaveContent } from './saveContent';
import { autoMerge, mergeScripts, type ScriptContent } from './scriptMerge';
import {
  SELF_CHECK_AREAS, SELF_CHECK_QUESTIONS, SELF_CHECK_TOTAL, answerChanged, filterQuestions, newSelfCheck, readSelfChecks,
  selfCheckLine, withEntry,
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
    expect(readSelfChecks(JSON.parse(JSON.stringify([full])))).toEqual([full]);
    expect(withEntry(full, 'hook', () => ({ note: '  ', scenes: [] })).entries).toEqual({});
    expect(full.date).toBe('2026-12-30');
  });

  it('reads damaged data without failing, and keeps a question it does not know', () => {
    for (const raw of [undefined, null, 'x', [], {}, [null, {}, { name: 'no id' }]]) {
      expect(readSelfChecks(raw)).toEqual([]);
    }
    const [read] = readSelfChecks([
      { id: 'a', name: 3, entries: { hook: { answer: 'maybe', scenes: [null, {}, { heading: 'EXT. ROAD' }] }, later: { answer: 'yes' }, tone: 'x' } },
      { id: 'a', name: 'a copy' },
    ]);
    expect(read).toEqual({ id: 'a', name: '', date: '', entries: { hook: { scenes: [{ heading: 'EXT. ROAD' }] }, later: { answer: 'yes' } } });
    expect(readSelfChecks([{ id: 'a' }, { id: 'a' }])).toHaveLength(1);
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

  it('is saved with the script, and is cleared for another one', () => {
    const editor = { isDestroyed: false, getJSON: () => ({ type: 'doc', content: [] }) } as unknown as Parameters<typeof buildSaveContent>[0];
    const check = withEntry(draft(), 'hook', () => ({ answer: 'yes' }));
    hydrateEditorStoresFromContent({ _selfCheck: [check] });
    expect(buildSaveContent(editor)?._selfCheck).toEqual([check]);
    resetStoresForImport();
    expect(useEditorStore.getState().selfCheck).toEqual([]);
    expect(buildSaveContent(editor)).not.toHaveProperty('_selfCheck');
  });

  it('merges drafts checked on two devices, and asks when both changed the same one', () => {
    const [one, two] = [draft('Draft 1'), draft('Draft 2')];
    const script = (...checks: unknown[]) => ({ type: 'doc', content: [], _selfCheck: checks }) as ScriptContent;
    const answered = (answer: 'yes' | 'notYet', note = '') => withEntry(one, 'hook', () => ({ answer, note }));
    expect(autoMerge(script(one), script(answered('yes')), script(one, two))?._selfCheck).toEqual([answered('yes'), two]);
    const { conflicts } = mergeScripts(script(one), script(answered('yes')), script(answered('notYet', 'Too long')));
    expect(conflicts).toMatchObject([{ key: '_selfCheck', itemId: one.id }]);
    expect(selfCheckLine(answered('yes'))).toBe('Answered: 1 of 25 · Not yet: 0');
    expect(selfCheckLine(answered('notYet', 'Too long'))).toBe('Answered: 1 of 25 · Not yet: 1 · Too long');
  });
});
