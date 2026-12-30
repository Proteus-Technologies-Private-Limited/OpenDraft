/** The First Ten Pages report: who the opening introduces and how, the first conflict, and its share of dialogue. */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import type { CharacterProfile } from '../stores/editorStore';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { reportsFor, type ReportInput } from './scriptReports';
import { firstPagesReport } from './firstPagesReport';
import { MANUSCRIPT_TEMPLATE } from '../stores/templates/manuscriptTemplate';

const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, attrs, content: [{ type: 'text', text }] });
const scene = (heading = 'INT. KITCHEN - DAY', attrs?: Record<string, unknown>) => T('sceneHeading', heading, attrs);
const action = (text: string) => T('action', text);
const say = (cue: string, line: string) => [T('character', cue), T('dialogue', line)];
const build = (content: JSONContent[], more: Partial<ReportInput> = {}) => firstPagesReport({
  doc: { type: 'doc', content }, characterProfiles: [], tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS, ...more,
});
/** What happens, and to whom, without the pages. */
const what = (table: ReturnType<typeof build>) => table.rows.map((row) => [row[2], row[3]]);
const [DESCRIBED, SPEAKS, TESTS, CONFLICT] = ['Introduced in the description', 'Speaks before being described', 'Marked as testing a character', 'Possible first conflict'];

describe('the First Ten Pages report', () => {
  it('says how each character is introduced, with the text that does it', () => {
    const table = build([
      scene(), action('MAYA TORRES (30s), soaked to the skin, drops her keys.'), ...say('MAYA', 'Anyone home?'),
      ...say('TOM (O.S.)', 'Upstairs.'), action('TOM, 40, comes down in one sock.'),
    ]);
    expect(table.rows).toEqual([
      ['1', '1', DESCRIBED, 'MAYA', 'MAYA TORRES (30s), soaked to the skin, drops her keys.'],
      ['1', '1', SPEAKS, 'TOM', 'Upstairs.'],
      ['1', '1', DESCRIBED, 'TOM', 'TOM, 40, comes down in one sock.'],
    ]);
    expect(table.summary).toContain('Characters introduced: 2 of 2');
  });

  it('keeps two characters apart when a name could be either', () => {
    const table = build([scene(), action('A MAN (50s) waits.'), ...say('MAN #1', 'Hello.'), ...say('MAN #2', 'Hello.')]);
    expect(what(table)).toEqual([[DESCRIBED, 'MAN'], [SPEAKS, 'MAN #1'], [SPEAKS, 'MAN #2']]);
  });

  it('lists someone who never speaks, and leaves out a profile the script does not use', () => {
    const profiles = [{ name: 'Rosa' }, { name: 'Unused' }] as CharacterProfile[];
    const table = build([scene(), action('The door opens. Rosa is there.')], { characterProfiles: profiles });
    expect(what(table)).toEqual([[DESCRIBED, 'ROSA']]);
    expect(table.summary).toContain('1 of 1');
  });

  it('reads what comes before the first scene heading, and both sides of dual dialogue', () => {
    const column = (cue: string, line: string): JSONContent => ({ type: 'dualDialogueColumn', content: say(cue, line) });
    const table = build([
      action('ANNA (20) runs.'), scene(), { type: 'dualDialogue', content: [column('ANNA', 'Wait!'), column('BEN', 'No!')] },
    ]);
    expect(table.rows.map((row) => [row[1], row[2], row[3]])).toEqual([
      ['', DESCRIBED, 'ANNA'], ['1', SPEAKS, 'BEN'], ['1', CONFLICT, 'BEN, ANNA'],
    ]);
  });

  it('stops after ten pages of the script, whatever is printed on them', () => {
    const content = [scene(), ...say('MAYA', 'Hello.'), ...say('LATE', 'Hello.')];
    const table = build(content, { pages: ['7', '7', '7', '15A', '15A'], pageOrder: [1, 1, 1, 11, 11] });
    expect(table.rows).toEqual([['7', '1', SPEAKS, 'MAYA', 'Hello.']]);
    expect(table.summary).toContain('1 of 2');
    expect(table.notes?.join()).not.toContain('estimated');
  });

  it('estimates the pages when it has none, by lines and not by a scene’s own running time', () => {
    const filler = Array.from({ length: 400 }, () => action('The rain keeps falling.'));
    const table = build([scene('INT. HALL - DAY', { timingOverride: 5 }), action('MAYA (30) waits.'), ...filler, action('TOM (40) arrives.')]);
    expect(what(table)).toEqual([[DESCRIBED, 'MAYA']]);
    expect(table.notes?.join()).toContain('estimated');
  });

  it('counts dialogue against description, without cues and parentheticals', () => {
    const table = build([scene(), action('One two three.'), T('character', 'MAYA'), T('parenthetical', '(not counted at all)'), T('dialogue', 'Four.')]);
    expect(table.summary).toContain('Dialogue: 25% of the words');
    expect(build([]).summary).toContain('Dialogue: 0% of the words');
  });

  describe('the first conflict', () => {
    const talk = (reply: string) => build([scene(), ...say('MAYA', 'Come with me.'), ...say('TOM', reply)]);
    const guessed = (table: ReturnType<typeof build>) => table.rows.filter((row) => row[2] === CONFLICT).map((row) => row[3]);

    it('is the first reply that refuses', () => {
      const table = talk('No. Not this time.');
      expect(table.rows.at(-1)).toEqual(['1', '1', CONFLICT, 'TOM, MAYA', 'No. Not this time.']);
      expect(table.summary).toContain('First sign of conflict: page 1');
      for (const line of ['Don’t touch that.', 'You can\'t make me.', 'Get out!', '“Never.”']) expect(guessed(talk(line))).toEqual(['TOM, MAYA']);
    });

    it('is not an agreeable no, a word that starts like one, or a line that answers nobody', () => {
      for (const line of ['No problem.', 'No, thanks.', 'Nobody told me.', 'Don’t worry.', 'Never mind.', 'Now?']) expect(guessed(talk(line))).toEqual([]);
      expect(guessed(build([scene(), ...say('MAYA', 'No.')]))).toEqual([]);
      expect(guessed(build([scene(), ...say('MAYA', 'Hi.'), action('She waits.'), ...say('MAYA', 'No.')]))).toEqual([]);
      expect(guessed(build([scene(), ...say('MAYA', 'Hi.'), scene('EXT. ROAD - DAY'), ...say('TOM', 'No.')]))).toEqual([]);
      expect(talk('Sure.').summary).toContain('No sign of conflict found');
    });

    it('is still a reply after a line of action', () => {
      expect(guessed(build([scene(), ...say('MAYA', 'Come.'), action('He looks away.'), ...say('TOM', 'No.')]))).toEqual(['TOM, MAYA']);
    });

    it('is a fight in the action, quoted by its sentence', () => {
      const table = build([scene(), action('Rain. She shoves him into the wall. Silence.'), ...say('MAYA', 'Go.'), ...say('TOM', 'No.')]);
      expect(table.rows.filter((row) => row[2] === CONFLICT)).toEqual([['1', '1', CONFLICT, '', 'She shoves him into the wall.']]);
      expect(guessed(build([scene(), action('He fights back tears. She shoots him a look.')]))).toEqual([]);
    });

    it('lists the first scene marked as testing a character beside the guess', () => {
      const table = build([
        scene(), action('Rain.'), scene('INT. BANK - DAY', { sceneDetails: { tests: { MAYA: ['want'] } } }), scene('INT. CAR - DAY', { sceneDetails: { tests: { TOM: ['need'] } } }),
      ]);
      expect(table.rows).toEqual([['1', '2', TESTS, 'MAYA', 'INT. BANK - DAY']]);
      expect(table.summary).toContain('First sign of conflict: page 1');
    });

    it('is not guessed in another language, and says so', () => {
      const table = build([scene(), ...say('ANNA', 'Komm.'), ...say('BEN', 'No.')], { language: 'de' });
      expect(guessed(table)).toEqual([]);
      expect(table.summary).not.toContain('conflict');
      expect(table.notes?.join()).toContain('only looked for in English');
    });
  });

  it('is offered for scripts with characters, not for a manuscript', () => {
    const ids = (template: Parameters<typeof reportsFor>[1]) => reportsFor({ type: 'doc', content: [] }, template).map((r) => r.id);
    expect(ids('')).toContain('first-pages');
    expect(ids(MANUSCRIPT_TEMPLATE)).not.toContain('first-pages');
  });
});
