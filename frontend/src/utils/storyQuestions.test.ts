/** Story questions: the answer and its lock, and the scenes that raise, hint at and answer them. */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { forSeries } from './seriesBible';
import { readStoryBible, storyBibleValue, withCategory, withDetail, type BibleEntry, type QuestionScene } from './storyBible';
import { knowledgeScenes, type KnowledgeScript } from './storyKnowledge';
import { placedScenes, questionChecks, questionsReport, questionStatus, sceneChoices, sceneRefOf } from './storyQuestions';

const script = (id: string, title: string, ...scenes: Array<[string, string]>): KnowledgeScript => ({
  id, title,
  scenes: knowledgeScenes({ type: 'doc', content: scenes.map(([heading, sceneUid]): JSONContent => (
    { type: 'sceneHeading', attrs: { sceneUid }, content: [{ type: 'text', text: heading }] })) }),
});
const PILOT = script('s1', 'Pilot', ['INT. LAB - DAY', 'u1'], ['EXT. QUAY - DAY', 'u2'], ['INT. CAFE - DAY', 'u3']);
const SECOND = script('s2', 'Second', ['INT. LAB - NIGHT', 'u4']);
const question = (questionScenes: QuestionScene[] = [], more: Partial<BibleEntry> = {}): BibleEntry => ({
  id: 'q', name: 'Who lit the beacon?', kind: 'question', description: '', links: [], characters: [], questionScenes, ...more,
});
const settled = { details: { answer: 'Maya did' }, answerLocked: true as const };
const checks = (entry: BibleEntry, scripts = [PILOT, SECOND]) => questionChecks(entry, placedScenes(entry, scripts));

describe('keeping a question', () => {
  it('reads back as it was stored, without what is malformed', () => {
    const kept = question([{ part: 'raised', sceneUid: 'u1', number: '1', heading: 'INT. LAB - DAY' }], settled);
    expect(readStoryBible(JSON.parse(JSON.stringify(storyBibleValue([kept]))))).toEqual([kept]);
    const [read] = readStoryBible({ entries: [{ ...kept, details: {}, questionScenes: [{ part: 'raised' }, { part: 'x', heading: 'A' }, 3] }] });
    expect(read).not.toHaveProperty('questionScenes');
    expect(read).not.toHaveProperty('answerLocked');
  });

  it('keeps a locked answer as it is until it is unlocked', () => {
    const locked = question([], settled);
    expect(withDetail(locked, 'answer', 'Sam did')).toEqual(locked);
    expect(withDetail({ ...locked, answerLocked: undefined }, 'answer', 'Sam did').details).toEqual({ answer: 'Sam did' });
  });

  it('unlocks the answer when it stops being a question, so it can still be edited', () => {
    const secret = withCategory(question([], settled), 'secret');
    expect(secret).not.toHaveProperty('answerLocked');
    expect(withDetail(secret, 'answer', 'Sam did').details).toEqual({ answer: 'Sam did' });
    expect(withCategory(question([], settled), 'question').answerLocked).toBe(true);
    // Moved by a co-writer's version that left the lock on.
    expect(readStoryBible({ entries: [{ ...question([], settled), kind: 'secret' }] })[0]).not.toHaveProperty('answerLocked');
  });

  it('says which script its scenes are in once the series shares it', () => {
    const shared = forSeries(question([{ part: 'clue', sceneUid: 'u2' }, { part: 'answered', script: 'Second' }]), { id: 's1', title: 'Pilot' });
    expect(shared.questionScenes).toEqual([{ part: 'clue', sceneUid: 'u2', scriptId: 's1', script: 'Pilot' }, { part: 'answered', script: 'Second' }]);
  });
});

describe('choosing a scene', () => {
  it('offers whole scripts only for a shared entry, and records which script', () => {
    expect(sceneChoices([PILOT], false).map((c) => c.value)).toEqual(['0:0', '0:1', '0:2']);
    expect(sceneChoices([PILOT, SECOND], true).slice(-2)).toEqual([
      { value: '1:', label: 'Somewhere in Second' }, { value: '1:0', label: 'Second · 1 INT. LAB - NIGHT' }]);
    expect(sceneRefOf('0:1', [PILOT], false, (s) => s.uid)).toEqual({ sceneUid: 'u2', number: '2', heading: 'EXT. QUAY - DAY' });
    expect(sceneRefOf('1:', [PILOT, SECOND], true, (s) => s.uid)).toEqual({ scriptId: 's2', script: 'Second' });
  });
});

describe('what to check', () => {
  const at = (part: QuestionScene['part'], sceneUid: string, scriptId = 's1'): QuestionScene => ({ part, sceneUid, scriptId });

  it('puts scenes in script order, and those that are gone last', () => {
    const entry = question([at('clue', 'gone'), at('answered', 'u4', 's2'), at('clue', 'u3'), at('raised', 'u1')]);
    expect(placedScenes(entry, [PILOT, SECOND]).map((p) => p.scene.sceneUid)).toEqual(['u1', 'u3', 'u4', 'gone']);
    expect(checks(entry)).toContain('gone');
  });

  it('is an answer before every scene that raises the question', () => {
    expect(checks(question([at('raised', 'u2'), at('answered', 'u1')], settled))).toEqual(['answeredEarly']);
    expect(checks(question([at('raised', 'u4', 's2'), at('answered', 'u3')], settled))).toEqual(['answeredEarly']);
    expect(checks(question([at('raised', 'u1'), at('raised', 'u3'), at('answered', 'u2')], settled))).toEqual([]);
    expect(checks(question([at('raised', 'u1'), at('answered', 'u1')], settled))).toEqual([]);
  });

  it('does not guess the order inside a script that was not read', () => {
    const unread = [{ ...PILOT, scenes: null }, SECOND];
    expect(checks(question([at('raised', 'u2'), at('answered', 'u1')], settled), unread)).toEqual([]);
  });

  it('is an answer on the page that is not locked', () => {
    expect(checks(question([at('answered', 'u2')]))).toEqual(['notLocked']);
    expect(questionStatus(question())).toBe('open');
    expect(questionStatus(question([], { details: { answer: 'Maya' } }))).toBe('working');
    expect(questionStatus(question([], settled))).toBe('locked');
  });
});

it('reports every question and no other entry', () => {
  const table = questionsReport([
    { entries: [question([
      { part: 'raised', scriptId: 's1', sceneUid: 'u1' }, { part: 'clue', scriptId: 's1', sceneUid: 'u3' },
      { part: 'clue', scriptId: 's1', sceneUid: 'u2' }, { part: 'answered', scriptId: 's2' }], settled),
    { ...question(), id: 'x', kind: 'secret' }], scripts: [PILOT, SECOND] },
    { entries: [question([{ part: 'raised', sceneUid: 'u4' }], { id: 'o', name: '' })], scripts: [SECOND], label: 'Second' },
  ]);
  expect(table.rows).toEqual([
    ['Who lit the beacon?', 'Maya did', 'Locked', 'Pilot · 1 INT. LAB - DAY', 'Pilot · 2 EXT. QUAY - DAY; Pilot · 3 INT. CAFE - DAY', 'Second', ''],
    ['Untitled', '', 'No answer yet', 'Second · 1 INT. LAB - NIGHT', '', '', ''],
  ]);
  expect(table.summary).toBe('Questions: 2 · Locked: 1 · Not answered in a scene: 1 · To check: 0');
});
