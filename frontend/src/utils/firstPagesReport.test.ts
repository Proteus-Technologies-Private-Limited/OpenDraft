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

  it('knows a cue with a title from the full name in the description', () => {
    const intro = action('MARGARET HOLLIS (60s) opens the door.');
    const table = build([scene(), intro, ...say('MRS. HOLLIS', 'Yes?')]);
    expect(what(table)).toEqual([[DESCRIBED, 'MRS. HOLLIS']]);
    expect(table.summary).toContain('1 of 1');
    expect(what(build([scene(), action('DETECTIVE SOMERSET (50) waits.'), ...say('DETECTIVE', 'Well?')]))).toEqual([[DESCRIBED, 'DETECTIVE']]);
    // Two people who share the surname are not one, and neither is guessed to be Margaret.
    expect(what(build([scene(), action('MR. HOLLIS (60s) waits.'), ...say('MRS. HOLLIS', 'Yes?')]))).toEqual([[DESCRIBED, 'MR. HOLLIS'], [SPEAKS, 'MRS. HOLLIS']]);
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
      expect(table.summary).toContain('Possible first conflict: page 1');
      for (const line of ['Don’t touch that.', 'You can\'t make me.', 'Get out!', '“Never.”', 'No, it’s my boat.', 'No, no, no.', 'No!', 'Let me go!', 'Stop it.', 'I won’t sign.', 'Get out of my way.']) expect(guessed(talk(line))).toEqual(['TOM, MAYA']);
    });

    it('is not an agreeable no, a word that starts like one, or a line that answers nobody', () => {
      for (const line of ['No problem.', 'No, thanks.', 'Nobody told me.', 'Don’t worry.', 'Never mind.', 'Now?', 'No one’s here.', 'No need.', 'No, I’m fine.', 'No, no, it’s okay.', 'No. Thank you.', 'No?',
        'Let me go get my coat.', 'Never better.', 'Stop by any time.', 'Don’t get up.', 'I won’t be long.', 'You can’t miss it.', 'What the hell is that?']) expect(guessed(talk(line))).toEqual([]);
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

    describe('in the action', () => {
      const found = (text: string) => guessed(build([scene(), action('MAYA (30) and TOM BAKER (40) wait.'), action(text)])).length > 0;
      it('is something done to a person', () => {
        for (const text of ['She slaps him.', 'She punches Tom.', 'He SHOVES MAYA into the wall.', 'He shoves her against the door.', 'She punches the guard twice.',
          'He slaps her face.', 'They argue.', 'He yells at the driver.', 'She points a gun at Tom.', 'He shoots at Baker.', 'He storms out.']) expect([text, found(text)]).toEqual([text, true]);
      });
      it('is not the same verb done to a thing', () => {
        for (const text of ['She punches in the code.', 'He shoves the letter in his pocket.', 'He slaps the alarm clock off.', 'He shoves her suitcase into the car.',
          'She slaps Tom’s sandwich together.', 'She attacks her dinner.', 'A storm threatens.', 'He wrestles with the lock.', 'He yells at the TV.', 'They fight back tears.',
          'She pulls a knife from the block.', 'He slaps the driver door.', 'She shoots Tom a look.']) expect([text, found(text)]).toEqual([text, false]);
      });
      it('does not hide the conflict that follows', () => {
        const table = build([scene(), action('He shoves the letter in his pocket.'), ...say('MAYA', 'Give it to me.'), ...say('TOM', 'No one’s here.'), ...say('MAYA', 'Come on.'), ...say('TOM', 'No. It’s mine.')]);
        expect(table.rows.filter((row) => row[2] === CONFLICT)).toEqual([['1', '1', CONFLICT, 'TOM, MAYA', 'No. It’s mine.']]);
      });
    });

    it('passes over an omitted scene that was marked', () => {
      const tested = (who: string) => ({ sceneDetails: { tests: { [who]: ['want'] } } });
      const table = build([scene('OMITTED', { omitted: true, ...tested('MAYA') }), scene('INT. BANK - DAY', tested('TOM'))]);
      expect(table.rows).toEqual([['1', '2', TESTS, 'TOM', 'INT. BANK - DAY']]);
    });

    it('lists the first scene marked as testing a character beside the guess', () => {
      const table = build([
        scene(), action('Rain.'), scene('INT. BANK - DAY', { sceneDetails: { tests: { MAYA: ['want'] } } }), scene('INT. CAR - DAY', { sceneDetails: { tests: { TOM: ['need'] } } }),
      ]);
      expect(table.rows).toEqual([['1', '2', TESTS, 'MAYA', 'INT. BANK - DAY']]);
      expect(table.summary).toContain('Possible first conflict: page 1');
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
