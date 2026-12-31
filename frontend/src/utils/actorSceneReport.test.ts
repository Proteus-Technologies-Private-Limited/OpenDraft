/** Actor and Scene Chart: who is on stage where, who one actor can double, and which changes are too quick. */
import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import type { CharacterProfile } from '../stores/editorStore';
import { actorSceneReport, shareParts } from './actorSceneReport';
import { reportsFor, type ReportInput } from './scriptReports';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { readStagePlay } from './stagePresence';
import { SYSTEM_TEMPLATE_LIST } from '../stores/formattingTemplateStore';
import { MUSICAL_ID } from '../stores/templates/musicalTemplate';
import { STAGE_PLAY_ID } from '../stores/templates/stagePlayTemplate';

const el = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, attrs, content: [{ type: 'text', text }] });
/** "#" an act, ">" a scene, "=" a cast list line, "@NAME: words" a speech, "+" more of it, anything else a stage direction. */
const play = (...lines: string[]): JSONContent => ({
  type: 'doc',
  content: lines.flatMap((line) => {
    if (line[0] === '#') return [el('newAct', line.slice(1))];
    if (line[0] === '>') return [el('sceneHeading', line.slice(1))];
    if (line[0] === '=') return [el('castList', line.slice(1))];
    if (line[0] === '+') return [el('dialogue', line.slice(1))];
    const speech = /^@([^:]+): (?:(\([^)]*\)) )?(.*)$/.exec(line);
    if (speech) return [el('character', speech[1]), ...(speech[2] ? [el('parenthetical', speech[2])] : []), el('dialogue', speech[3])];
    return [el('customElement', line, { customTypeId: 'stageDirection' })];
  }),
});
const input = (doc: JSONContent, more: Partial<ReportInput> = {}): ReportInput =>
  ({ doc, characterProfiles: [], tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS, ...more });
/** Each part's stretches on stage, as node numbers. */
const on = (doc: JSONContent, more?: Partial<ReportInput>) =>
  Object.fromEntries(readStagePlay(input(doc, more)).parts.map((p) => [p.name, p.on.map((s) => `${s.from}-${s.to}`).join(' ')]));
/** A line long enough to fill about half a page. */
const LONG = 'And so it went on, year after year, until nobody could remember why. '.repeat(14).trim();

describe('who is on stage', () => {
  it('keeps someone on from their entrance to their exit, and from end to end without either', () => {
    // 0 scene, 1-2 MARY, 3 enters, 4-5 TOM, 6 exits, 7-8 MARY
    expect(on(play('>SCENE 1', '@MARY: Hello.', 'TOM enters.', '@TOM: Hello.', 'TOM exits.', '@MARY: Bye.')))
      .toEqual({ MARY: '0-8', TOM: '3-6' });
  });

  it.each([
    ['Enter TOM and SUE.', 'TOM SUE', ''],
    ['TOM and SUE enter, followed by MARY.', 'TOM SUE MARY', ''],
    ['MARY enters with SUE.', 'MARY SUE', ''],
    ['Exit TOM. Enter SUE.', 'SUE', 'TOM'],
    ['TOM watches MARY exit.', '', 'MARY'],
    ['MARY kisses TOM and exits.', '', 'MARY'],
    ['As TOM exits, MARY enters.', 'MARY', 'TOM'],
    ['MARY, laughing, runs off.', '', 'MARY'],
    ['TOM flies off. SUE dances out, left.', '', 'TOM SUE'],
    ['MRS. BELL enters.', 'MRS. BELL', ''],
    ['TOM comes back in from the garden.', 'TOM', ''],
    ['MARY leaves the letter on the table.', '', ''],
    ['MARY moves to the exit.', '', ''],
    ['TOM starts to leave.', '', ''],
    ['SUE returns the book to TOM.', '', ''],
    ['MARY enters, looks around and exits.', 'MARY', 'MARY'],
    ['TOM exits. He leaves.', '', 'TOM'],
    ['SUE stands. She exits.', '', 'SUE'],
    ['Exits.', '', 'SPEAKER'],
    ['MARY, the cook, exits.', '', 'MARY'],
    ['TOM nods to SUE, exits.', '', 'TOM'],
    ['TOM runs off with SUE.', '', 'TOM SUE'],
    ['MARY leaves the room.', '', 'MARY'],
    // Something or someone the script does not know goes.
    ['The light goes out.', '', ''],
    ['The phone goes off.', '', ''],
    ['The maid exits.', '', ''],
    ['Exit the maid.', '', ''],
    ['Exeunt the lords.', '', ''],
    ['MARY looks up as the light goes out.', '', ''],
    ['TOM listens, the light flickers and goes out.', '', ''],
    ['They watch as the light goes out.', '', ''],
    ['MARY sees the guests leave.', '', ''],
    // Who "she" is cannot be told.
    ['TOM hands SUE the book. She exits.', '', ''],
    ['MARY\'s coat falls on TOM. She exits.', '', ''],
    ['She exits.', '', ''],
    ['TOM sits. As she exits, MARY waves.', '', ''],
    ['TOM stands, MARY kisses SUE and exits.', '', ''],
    // Not exits.
    ['MARY leaves her purse on the table.', '', ''],
    ['MARY leaves the house keys.', '', ''],
    ['TOM walks away from the window.', '', ''],
    ['MARY comes out, wiping her hands.', '', ''],
    ['TOM steps out from behind the door.', '', ''],
    ['TOM exits. TOM sits.', '', ''],
    ['TOM exits and returns with tea.', 'TOM', ''],
    // Not entrances.
    ['SUE returns to her chair.', '', ''],
    ['TOM entertains the guests.', '', ''],
    ['TOM enters the code.', '', ''],
    ['SUE appears to sleep.', '', ''],
  ])('reads %j', (direction, enters, exits) => {
    const doc = play('>SCENE 1', '@MARY: A.', '@TOM: A.', '@SUE: A.', '@MRS. BELL: A.', '@SPEAKER: A.', direction, 'The clock strikes.');
    const enterDoc = play('>SCENE 1', '@SPEAKER: A.', 'The clock strikes.', direction, '@MARY: A.', '@TOM: A.', '@SUE: A.', '@MRS. BELL: A.');
    const gone = Object.entries(on(doc)).filter(([, s]) => s.endsWith('-11')).map(([name]) => name);
    const came = Object.entries(on(enterDoc)).filter(([, s]) => s.startsWith('4-')).map(([name]) => name);
    expect(gone.sort()).toEqual((exits ? exits.split(' ') : []).sort());
    expect(came.sort()).toEqual((enters === 'MRS. BELL' ? [enters] : enters.split(' ').filter(Boolean)).sort());
  });

  it('empties the stage on "Exeunt", and spares whoever stays', () => {
    const say = ['>SCENE 1', '@MARY: A.', '@TOM: A.', '@SUE: A.'];
    expect(on(play(...say, 'Exeunt.', 'The lights fade.'))).toEqual({ MARY: '0-7', TOM: '0-7', SUE: '0-7' });
    expect(on(play(...say, 'Exeunt all but MARY.', 'The lights fade.'))).toEqual({ MARY: '0-8', TOM: '0-7', SUE: '0-7' });
    expect(on(play(...say, 'Exeunt TOM and SUE.', 'The lights fade.'))).toEqual({ MARY: '0-8', TOM: '0-7', SUE: '0-7' });
    // The others are not whoever it was just about.
    expect(on(play(...say, 'MARY stays. The others exit.', 'The lights fade.'))).toEqual({ MARY: '0-8', TOM: '0-7', SUE: '0-7' });
    expect(on(play(...say, 'Exeunt. Enter TOM.', 'The lights fade.'))).toEqual({ MARY: '0-7', TOM: '0-8', SUE: '0-7' });
    // Which two of the three is not said, so nobody is let go.
    expect(on(play(...say, 'They exit.', 'The lights fade.'))).toEqual({ MARY: '0-8', TOM: '0-8', SUE: '0-8' });
  });

  it('reads a move inside a speech as its speaker\'s, once the speech is over', () => {
    expect(on(play('>SCENE 1', '@MARY: Hi.', '@TOM: (entering) Hi.', '@TOM: (exiting) Bye.', '@MARY: Bye. (Exits.)', 'Dark.')))
      .toEqual({ MARY: '0-10', TOM: '3-8' });
  });

  it('lets nobody go for a "she" in a speech, who may be the speaker or not', () => {
    expect(on(play('>SCENE 1', '@MARY: Hi.', '@TOM: Go on, then. (She exits.)', 'She leaves.', 'Dark.'))).toEqual({ MARY: '0-6', TOM: '0-6' });
  });

  it('puts someone back who is named again after an exit', () => {
    const say = ['>SCENE 1', '@TOM: A.', '@MARY: A.'];
    expect(on(play(...say, 'TOM goes out.', 'TOM sits.', 'Dark.')).TOM).toBe('0-7');
    // Looked after or spoken of, or back later by an entrance, they did go.
    expect(on(play(...say, 'TOM goes out.', 'MARY stares after TOM.', 'Dark.')).TOM).toBe('0-5');
    expect(on(play(...say, 'TOM goes out.', 'MARY hears TOM.', 'TOM enters.', 'Dark.')).TOM).toBe('0-5 7-8');
  });

  it('keeps someone who speaks after their exit with no way back', () => {
    expect(on(play('>SCENE 1', '@TOM: A.', 'TOM exits.', '@TOM: B.', 'Dark.'))).toEqual({ TOM: '0-6' });
  });

  it('hears a voice from off stage without putting it on', () => {
    const { parts } = readStagePlay(input(play('>SCENE 1', '@MARY: Who is it?', '@TOM (O.S.): Me.', '@SUE: (offstage) And me.', 'TOM enters.', '@TOM: Hello.')));
    expect(parts.map((p) => [p.name, p.on.length, p.heard.length])).toEqual([['MARY', 1, 0], ['TOM', 1, 1], ['SUE', 0, 1]]);
  });

  it('shares out a cue spoken together, and makes no part of ALL', () => {
    const { parts } = readStagePlay(input(play('>SCENE 1', '@MARY: A.', '@TOM: B.', '@MARY AND TOM: C.', '@ALL: D.')));
    expect(parts.map((p) => [p.name, p.speaks.length])).toEqual([['MARY', 2], ['TOM', 2]]);
  });

  it('carries a speech on after a direction', () => {
    const { parts } = readStagePlay(input(play('>SCENE 1', '@MARY: One.', 'A door slams.', '+TOM left me. (Beat.) Two.', '@TOM: B.')));
    expect(parts.find((p) => p.name === 'MARY')!.speaks).toEqual([{ from: 1, to: 2 }, { from: 4, to: 4 }]);
  });

  it('knows the cast list\'s full names, its doubling, and who never comes on', () => {
    const { parts, castTogether, missing } = readStagePlay(input(play(
      '=MARY JONES, 40s. A teacher.', '=THE DOCTOR / THE GHOST, any age. Played by one actor.', '=MRS. HILL, 60.', '#ACT I', '>SCENE 1',
      '@MARY: A.', '@DOCTOR: B.', '>SCENE 2', '@THE GHOST: C.',
    )));
    expect(parts.map((p) => p.name)).toEqual(['MARY', 'DOCTOR', 'THE GHOST']);
    expect(castTogether).toEqual([['DOCTOR', 'THE GHOST']]);
    expect(missing).toEqual(['MRS. HILL']);
  });

  it('does not read English moves in another language', () => {
    expect(on(play('>SCÈNE 1', '@MARIE: A.', 'TOM exits.', '@TOM: B.', 'Noir.'), { language: 'fr' })).toEqual({ MARIE: '0-6', TOM: '0-6' });
  });

  it('leaves out omitted scenes and reads a play with no headings', () => {
    const doc = play('>SCENE 1', '@MARY: A.', '>SCENE 2', '@TOM: B.');
    doc.content![3].attrs = { omitted: true };
    expect(on(doc)).toEqual({ MARY: '0-2' });
    expect(on(play('@MARY: A.', '@TOM: B.'))).toEqual({ MARY: '0-3', TOM: '0-3' });
  });

  it('counts who a scene\'s details say is there', () => {
    const doc = play('>SCENE 1', '@MARY: A.');
    doc.content![0].attrs = { sceneDetails: { present: ['WAITER'] } };
    expect(on(doc)).toEqual({ MARY: '0-2', WAITER: '0-2' });
  });
});

describe('the page chart', () => {
  const doc = play('=TOM, a silent boy.', '#ACT I', '>SCENE 1', 'TOM sits in the corner.', '@MARY: A.', 'TOM exits.', '>SCENE 2', '@MARY: B.', '@SUE (O.S.): C.');
  // The speech in Scene 1 runs over onto page 2; Scene 2 starts partway down it.
  const pageSpans = { labels: ['5', '5A'], blocks: [[1, 1], [1, 1], [1, 1], [1, 1], [1, 1], [1, 2], [2, 2], [2, 2], [2, 2], [2, 2], [2, 2], [2, 2]] as Array<[number, number]> };

  it('has a row for each page and for each scene on it', () => {
    const table = actorSceneReport(input(doc, { pageSpans }));
    expect(table.columns).toEqual(['Page', 'Act', 'Scene', 'On Stage', 'TOM', 'MARY', 'SUE']);
    expect(table.rows).toEqual([
      ['5', 'ACT I', 'SCENE 1', 2, 'o', 'X', ''],
      ['5A', 'ACT I', 'SCENE 1', 2, 'o', 'X', ''],
      ['5A', 'ACT I', 'SCENE 2', 1, '', 'X', 'v'],
    ]);
    expect(table.notes!.join(' ')).not.toContain('estimated here');
  });

  it('estimates the pages without a layout, and says so', () => {
    const table = actorSceneReport(input(play('>SCENE 1', ...Array.from({ length: 6 }, () => `@MARY: ${LONG}`))));
    expect(table.rows.map((r) => r[0])).toEqual(['1', '2', '3', '4']);
    expect(table.notes!.join(' ')).toContain('estimated here');
  });

  it('is empty, not broken, for a play with nobody in it', () => {
    for (const part of [undefined, 'doubling', 'changes']) {
      const table = actorSceneReport(input({ type: 'doc', content: [] }, { part }));
      expect([table.rows, table.summary]).toEqual([[], 'Nobody speaks in this script yet.']);
    }
  });
});

describe('doubling and quick changes', () => {
  // The postman is off for about a page before the doctor comes; the nurse follows the doctor straight away.
  const doc = play('>SCENE 1', '@MARY: A.', 'POSTMAN enters.', '@POSTMAN: B.', 'POSTMAN exits.', `@MARY: ${LONG}`, `@MARY: ${LONG}`,
    'DOCTOR enters.', '@DOCTOR: C.', 'DOCTOR exits.', 'NURSE enters.', '@NURSE: D.');

  it('says who can share an actor for the time a change takes', () => {
    const cells = (changeTime: number) => {
      const table = actorSceneReport(input(doc, { part: 'doubling', changeTime }));
      return { summary: table.summary, rows: Object.fromEntries(table.rows.map((r) => [r[1], [r[0], r[4], r[5]]])) };
    };
    expect(cells(30).summary).toBe('Parts: 4 · Actors needed: 3 · Most on stage at once: 2');
    expect(cells(30).rows).toMatchObject({ MARY: [expect.any(String), '', ''], POSTMAN: [expect.any(String), 'DOCTOR, NURSE', ''], DOCTOR: [expect.any(String), 'POSTMAN', 'NURSE'] });
    expect(cells(300).summary).toContain('Actors needed: 4');
    expect(cells(300).rows.POSTMAN.slice(1)).toEqual(['', 'DOCTOR, NURSE']);
  });

  it('lists the changes that are too quick, shortest first', () => {
    const table = actorSceneReport(input(doc, { part: 'changes', changeTime: 30 }));
    expect(table.rows).toEqual([['Could double with more time', 'DOCTOR', 'NURSE', 'p. 2, SCENE 1', 'p. 2, SCENE 1', '0:00', 1]]);
    expect(actorSceneReport(input(doc, { part: 'changes', changeTime: 300 })).rows.map((r) => `${r[1]}${r[2]}`)).toEqual(['DOCTORNURSE', 'POSTMANDOCTOR', 'POSTMANNURSE']);
  });

  it('takes an act break as time enough', () => {
    const acts = (...middle: string[]) => play('#ACT I', '>SCENE 1', '@MARY: A.', ...middle, '>SCENE 2', '@TOM: B.');
    expect(actorSceneReport(input(acts())).summary).toContain('Actors needed: 2');
    expect(actorSceneReport(input(acts('#ACT II'))).summary).toContain('Actors needed: 1');
  });

  it('holds to the doubling in the cast list and says where it cannot be done', () => {
    const cast = (...lines: string[]) => actorSceneReport(input(play('=DOCTOR / GHOST. One actor.', '>SCENE 1', '@DOCTOR: A.', ...lines), { part: 'changes' })).rows;
    expect(cast('@GHOST: B.')).toEqual([['Doubled in the cast list', 'DOCTOR', 'GHOST', 'p. 1, SCENE 1', '', 'On stage together', '']]);
    expect(cast('>SCENE 2', '@GHOST: B.')[0].slice(0, 3)).toEqual(['Doubled in the cast list', 'DOCTOR', 'GHOST']);
    expect(cast('#ACT II', '>SCENE 1', '@GHOST: B.')).toEqual([]);
  });

  it('finds a costume change with no time for it', () => {
    const scenes = play('>SCENE 1', '@MARY: A.', '>SCENE 2', '@MARY: B.');
    const wears = (id: string) => ({ sceneDetails: { costumes: { MARY: [{ costumeId: id, when: '' }] } } });
    scenes.content![0].attrs = wears('a');
    scenes.content![3].attrs = wears('b');
    const profile = { name: 'MARY', costumes: [{ id: 'a', name: 'Apron' }, { id: 'b', name: 'Ball gown' }] } as unknown as CharacterProfile;
    const { rows } = actorSceneReport(input(scenes, { part: 'changes', characterProfiles: [profile] }));
    expect(rows.map((r) => r.slice(0, 3))).toEqual([['Costume change', 'MARY: Apron', 'MARY: Ball gown']]);
  });

  it('finds the smallest cast where taking the parts in order would not', () => {
    // A path a-b-c-d given as a, d, b, c: first come, first served needs three.
    const pairs = new Set(['ab', 'bc', 'cd']);
    const cast = shareParts([['a'], ['d'], ['b'], ['c']], (x, y) => pairs.has(x + y) || pairs.has(y + x));
    expect(cast).toHaveLength(2);
  });

  it('stops at the most on stage at once, which no plan can beat', () => {
    let asked = 0;
    const units = Array.from({ length: 12 }, (_, i) => [`P${i}`]);
    expect(shareParts(units, () => { asked++; return false; }, 1)).toHaveLength(1);
    expect(asked).toBe(132);
    // Fewer than it is told is possible is not looked for once that is reached.
    expect(shareParts([['a'], ['d'], ['b'], ['c']], (x, y) => ['ab', 'bc', 'cd'].some((p) => p.includes(x) && p.includes(y)), 2)).toHaveLength(2);
  });

  it('stays quick with a big company', () => {
    const names = Array.from({ length: 60 }, (_, i) => [`P${i}`]);
    const started = performance.now();
    const cast = shareParts(names, (a, b) => (Number(a.slice(1)) * 7 + Number(b.slice(1)) * 7) % 3 === 0);
    expect(cast.flat()).toHaveLength(60);
    expect(performance.now() - started).toBeLessThan(5000);
  });
});

it('is offered for the stage formats only', () => {
  const offered = SYSTEM_TEMPLATE_LIST.filter((tpl) => reportsFor({ type: 'doc', content: [] }, tpl).some((r) => r.id === 'actor-scene')).map((tpl) => tpl.id);
  expect(offered).toEqual(SYSTEM_TEMPLATE_LIST.filter((tpl) => tpl.scriptTypeGroup === 'Stage').map((tpl) => tpl.id));
  expect(offered).toEqual(expect.arrayContaining([STAGE_PLAY_ID, MUSICAL_ID]));
});
