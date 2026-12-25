import { describe, expect, it } from 'vitest';
import { getSchema, type JSONContent } from '@tiptap/core';
import { testExtensions, block, doc as jsonDoc } from '../test/screenplaySchema';
import { analyzeScriptHealth } from './scriptHealth';
import { healthFindingMessage } from './scriptReports';
import { similarNames, type SimilarNamesInput } from './similarNames';

const schema = getSchema(testExtensions);
const document = (...nodes: JSONContent[]) => schema.nodeFromJSON(jsonDoc(...nodes));
const cast = (...names: string[]) => document(...names.flatMap((name) => [block('character', name), block('dialogue', 'Hello.')]));
const nobody: SimilarNamesInput = { characters: [] };
const found = (...names: string[]) => similarNames(cast(...names), nobody).map(({ check, names }) => [check, ...names]);

describe('similar character names', () => {
  it.each([
    ['SARAH', 'SARA'], ['CATHERINE', 'KATHRYN'], ['MARC', 'MARK'], ['TIM', 'TOM'], ['CHRISTINE', 'CHRISTIAN'],
  ])('%s and %s sound alike', (a, b) => {
    expect(found(a, b)).toEqual([['namesSoundAlike', a, b]]);
  });

  it.each([
    ['MOLLY', 'POLLY'], ['MARK', 'MARY'], ['ZOË', 'ZOE'], ['Анна', 'Инна'], ['김민수', '김민지'],
  ])('%s and %s are spelled almost the same', (a, b) => {
    expect(found(a, b)).toEqual([['namesLookAlike', a.toUpperCase(), b.toUpperCase()]]);
  });

  it('lists every name that starts alike in one finding', () => {
    expect(found('MACBETH', 'BANQUO', 'MALCOLM', 'MACDUFF')).toEqual([['namesStartAlike', 'MACBETH', 'MALCOLM', 'MACDUFF']]);
  });

  it('keeps the closer finding and adds the group only for names it leaves out', () => {
    expect(found('SARAH', 'SARA', 'SAMANTHA')).toEqual([
      ['namesSoundAlike', 'SARAH', 'SARA'], ['namesStartAlike', 'SARAH', 'SARA', 'SAMANTHA'],
    ]);
  });

  it.each([
    [['DETECTIVE BYRNE', 'DETECTIVE HOLT', 'DEPUTY COLE']],
    [['SARAH', 'YOUNG SARAH', "SARAH (V.O.)", 'SARAH (ON PHONE)']],
    [['MR. SMITH', 'MRS. SMITH']],
    [['COP 1', 'COP 2', 'COP #3']],
    [['SOLDIER A', 'SOLDIER B']],
    [['JOHN', 'ALICE', 'PRIYA']],
    [['الأم', 'الجد']],
    [['김민수', '기태']],
    [['JOHN', 'JEAN']], [['KATE', 'KIT']],
    [['सीमा', 'सोम']], [['मीना', 'मनु']],
  ])('leaves %j alone', (names) => {
    expect(found(...names)).toEqual([]);
  });

  it('compares what is left of the name after a title', () => {
    expect(found('DR. HALL', 'NURSE', 'MR. HILL')).toEqual([['namesSoundAlike', 'DR. HALL', 'MR. HILL']]);
  });

  it('reads both names of a shared cue', () => {
    expect(found('TOM AND ALICE', 'TIM/BEN')).toEqual([['namesSoundAlike', 'TOM', 'TIM']]);
  });

  it('compares a name by its pronunciation when the profile gives one', () => {
    const script = cast('SIOBHAN', 'CHEVONNE');
    expect(similarNames(script, nobody)).toEqual([]);
    expect(similarNames(script, { characters: [{ name: 'Siobhan', pronunciation: 'shiv-ONN' }] }))
      .toMatchObject([{ check: 'namesSoundAlike', names: ['SIOBHAN', 'CHEVONNE'] }]);
  });

  it('finds names in both columns of dual dialogue', () => {
    const column = (name: string) => ({ type: 'dualDialogueColumn', content: [block('character', name), block('dialogue', 'Hi.')] });
    expect(similarNames(document({ type: 'dualDialogue', content: [column('MOLLY'), column('POLLY')] }), nobody)).toHaveLength(1);
  });
});

describe('similar names in Script Health', () => {
  const script = document(block('sceneHeading', 'INT. BAR - NIGHT'), block('character', 'SARAH'), block('dialogue', 'Hi.'),
    block('sceneHeading', 'EXT. ROAD - DAY'), block('character', 'SARA'), block('dialogue', 'Hi.'));
  const options = { numbering: {}, sceneNumbersVisible: true, dialogueChecks: true, notes: [] };

  it('points at the first cue of the second name and says which names', () => {
    const [finding, ...rest] = analyzeScriptHealth(script, { ...options, similarNames: nobody });
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ check: 'namesSoundAlike', scene: 'EXT. ROAD - DAY', sceneNumber: '2' });
    expect(script.resolve(finding.position!).parent.textContent).toBe('SARA');
    expect(healthFindingMessage(finding)).toBe('These names sound alike: SARAH and SARA.');
  });

  it('is off without its input', () => {
    expect(analyzeScriptHealth(script, options)).toEqual([]);
  });
});
