import { afterEach, describe, expect, it } from 'vitest';
import { getSchema, type JSONContent } from '@tiptap/core';
import { block, doc as jsonDoc, testExtensions } from '../test/screenplaySchema';
import { ElementNumbers } from '../editor/extensions/ElementNumbers';
import { buildTemplateHints, getPageMetrics } from '../editor/pagination';
import { DEFAULT_PAGE_LAYOUT } from '../stores/editorStore';
import { TEXT_MESSAGE_ID } from '../stores/formattingTypes';
import { analyzeScriptHealth } from './scriptHealth';
import { healthFindingMessage } from './scriptReports';
import { talkingFindings, type TalkingLimits } from './talkingScenes';
import { DEFAULT_TALKING_LIMITS, readTalkingLimit, setTalkingLimits, talkingLimits, talkingScenesHealthOptions, talkingScenesSwitch } from './talkingScenesInput';

const schema = getSchema([...testExtensions, ElementNumbers]);
const document = (...nodes: JSONContent[]) => schema.nodeFromJSON(jsonDoc(...nodes));
const layout = DEFAULT_PAGE_LAYOUT;
const input = (limits: Partial<TalkingLimits> = {}, template: Parameters<typeof buildTemplateHints>[0] = null) =>
  ({ ...DEFAULT_TALKING_LIMITS, ...limits, layout, hints: buildTemplateHints(template) });
const found = (nodes: JSONContent[], limits?: Partial<TalkingLimits>) => talkingFindings(document(...nodes), input(limits));

/** Words that fill exactly this many lines of dialogue (36 characters, so one word of 30 to a line). */
const words = (lines: number, word = 'x') => Array.from({ length: lines }, () => word.repeat(30)).join(' ');
const says = (lines: number, name = 'ANA') => [block('character', name), block('dialogue', words(lines))];
/** A name, a line of speech and the blank line above: three lines of the page each. */
const chat = (speeches: number) => Array.from({ length: speeches }, (_, i) => says(1, i % 2 ? 'BO' : 'ANA')).flat();
const { linesPerPage } = getPageMetrics(layout);
const overAPage = Math.floor(linesPerPage / 3) + 1;

describe('a long speech', () => {
  it('is listed once it has more lines than the limit, at the character name', () => {
    expect(found(says(8))).toEqual([]);
    expect(found([block('action', 'Rain.'), ...says(9)])).toEqual([{ check: 'longSpeech', position: 8, excerpt: words(9), lines: 9 }]);
    expect(found(says(4), { speechLines: 3 })).toMatchObject([{ lines: 4 }]);
  });

  it('goes on past a parenthetical, an empty line and a note', () => {
    expect(found([...says(5), block('parenthetical', '(quietly)'), block('action'), block('note', 'Cut?'), block('dialogue', words(4))]))
      .toMatchObject([{ check: 'longSpeech', lines: 9 }]);
  });

  it('ends at action, at the next name and at a text message', () => {
    const message = { type: 'customElement', attrs: { customTypeId: TEXT_MESSAGE_ID }, content: [{ type: 'text', text: 'ok' }] };
    for (const between of [block('action', 'She sits.'), block('character', 'BO'), message]) {
      expect(found([...says(5), between, block('dialogue', words(5))])).toEqual([]);
    }
  });

  it('leaves songs alone', () => {
    expect(found([block('character', 'ANA'), block('lyrics', words(20))])).toEqual([]);
  });

  it('counts each side of dual dialogue on its own', () => {
    const column = (...content: JSONContent[]) => ({ type: 'dualDialogueColumn', content });
    const doc = document({ type: 'dualDialogue', content: [column(...says(2)), column(...says(9, 'BO'))] });
    const [finding, ...rest] = talkingFindings(doc, input());
    expect(rest).toEqual([]);
    expect(finding.check).toBe('longSpeech');
    expect(doc.resolve(finding.position).parent.textContent).toBe('BO');
  });

  it('does not count words a suggestion strikes out', () => {
    const struck = { type: 'text', text: ` ${words(5)}`, marks: [{ type: 'suggestionDelete' }] };
    const speech = { type: 'dialogue', content: [{ type: 'text', text: words(8) }, struck] };
    expect(found([block('character', 'ANA'), speech])).toEqual([]);
  });
});

describe('a talking scene', () => {
  it('is dialogue that runs longer than the limit with nothing in between', () => {
    expect(found(chat(overAPage - 1))).toEqual([]);
    const [finding, ...rest] = found([block('sceneHeading', 'INT. BAR - NIGHT'), ...chat(overAPage + 1)]);
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ check: 'talkingScene', excerpt: words(1) });
    // The blank line above the first name is not part of it.
    expect(finding.pages).toBeCloseTo(((overAPage + 1) * 3 - 1) / linesPerPage, 0);
    expect(finding.pages).toBeGreaterThan(1);
  });

  it.each([
    block('action', 'He pours.'), block('sceneHeading', 'EXT. STREET - DAY'), block('sceneHeading'), block('shot', 'ON THE DOOR'),
  ])('is broken by %j', (between) => {
    expect(found([...chat(overAPage - 2), between, ...chat(overAPage - 2)])).toEqual([]);
  });

  it('is not broken by a note or an empty line', () => {
    expect(found([...chat(overAPage - 2), block('note', 'Cut?'), block('action'), ...chat(overAPage - 2)])).toMatchObject([{ check: 'talkingScene' }]);
  });

  it('is not one speech alone, which is listed as a long speech', () => {
    expect(found(says(linesPerPage + 5))).toMatchObject([{ check: 'longSpeech' }]);
  });

  it('is measured with the line spacing of the format', () => {
    const double = input({}, { lineHeightMultiplier: { dialogue: 2 } });
    const doc = document(...chat(overAPage - 2));
    expect(talkingFindings(doc, input())).toEqual([]);
    expect(talkingFindings(doc, double)).toMatchObject([{ check: 'talkingScene' }]);
  });
});

describe('in Script Health', () => {
  const script = document(block('sceneHeading', 'INT. BAR - NIGHT'), ...says(9));
  const options = { numbering: {}, sceneNumbersVisible: true, dialogueChecks: true, notes: [] };
  afterEach(() => localStorage.clear());

  it('gives the finding its scene and says how long it is', () => {
    expect(analyzeScriptHealth(script, options)).toEqual([]);
    const [finding, ...rest] = analyzeScriptHealth(script, { ...options, talkingScenes: input() });
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ check: 'longSpeech', scene: 'INT. BAR - NIGHT', sceneNumber: '1' });
    expect(healthFindingMessage(finding)).toContain('9 lines');
    expect(healthFindingMessage({ check: 'talkingScene', position: 1, scene: null, excerpt: '', pages: 1.5 })).toContain('1.5 pages');
  });

  it('is off until the writer turns it on, and only runs on scripts for the screen', () => {
    expect(talkingScenesHealthOptions({})).toEqual({});
    talkingScenesSwitch.set(true);
    expect(talkingScenesHealthOptions({ scriptTypeGroup: 'TV' }).talkingScenes).toMatchObject(DEFAULT_TALKING_LIMITS);
    for (const scriptTypeGroup of ['Audio', 'Stage', 'Prose', 'Comics', 'AV']) expect(talkingScenesHealthOptions({ scriptTypeGroup })).toEqual({});
  });

  it('remembers the limits, and falls back where one cannot be used', () => {
    setTalkingLimits({ speechLines: 5, dialoguePages: 2.5 });
    expect(talkingLimits()).toEqual({ speechLines: 5, dialoguePages: 2.5 });
    localStorage.setItem('opendraft:talkingScenesLimits', '{"speechLines":0,"dialoguePages":3}');
    expect(talkingLimits()).toEqual({ ...DEFAULT_TALKING_LIMITS, dialoguePages: 3 });
    localStorage.setItem('opendraft:talkingScenesLimits', '{');
    expect(talkingLimits()).toEqual(DEFAULT_TALKING_LIMITS);
  });

  it.each([['speechLines', ''], ['speechLines', '4.5'], ['speechLines', '100'], ['dialoguePages', '0'], ['dialoguePages', 'x']] as const)(
    'refuses a %s of %j', (limit, value) => { expect(readTalkingLimit(limit, value)).toBeNull(); });
});
