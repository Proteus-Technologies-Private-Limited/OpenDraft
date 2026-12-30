import { expect, it } from 'vitest';
import {
  addItem, changeItem, episodeName, episodesWith, moveItem, newEpisode, newSeason, newStoryline, readSeason, removeItem, restoreItem,
  seasonReport, setBeat, setUpSeason, withSeasonScriptIds, type SeasonItem,
} from './seasonBoard';
import { withoutOwnLists } from './ownProjectLists';

const scripts = [{ id: 's1', title: 'Pilot' }];
const board: SeasonItem[] = [
  { id: 'a', kind: 'storyline', name: 'A Story', color: '#e06060' },
  { id: 'b', kind: 'storyline', name: 'The debt', color: '#4a9eff' },
  { id: 'e1', kind: 'episode', title: '', stage: 'script', script_id: 's1' },
  { id: 'e2', kind: 'episode', title: 'Low Tide', stage: 'outline', script_id: '' },
  { id: 'e3', kind: 'episode', title: '', stage: 'story', script_id: 'gone' },
  { id: 'e1:a', kind: 'beat', text: 'Maya comes home' },
  { id: 'e2:a', kind: 'beat', text: 'She finds the letter' },
  { id: 'e2:b', kind: 'beat', text: 'Theo asks for more time' },
];

it('sets up a board with the project’s scripts first, then empty episodes', () => {
  const season = readSeason(newSeason(4, scripts));
  expect(season.storylines.map((s) => s.name)).toEqual(['A Story', 'B Story', 'C Story']);
  expect(new Set(season.storylines.map((s) => s.color)).size).toBe(3);
  expect(season.episodes.map((e) => [e.script_id, e.stage])).toEqual([['s1', 'script'], ['', 'story'], ['', 'story'], ['', 'story']]);
  // Never fewer than the scripts, and a sensible number for anything typed.
  expect(readSeason(newSeason(NaN, scripts)).episodes).toHaveLength(1);
  expect(readSeason(newSeason(5000, [])).episodes).toHaveLength(60);
});

it('does not set up over a board another device has set up', () => {
  expect(setUpSeason(newSeason(3, []))(board)).toBe(board);
});

it('calls an episode by its title, its script’s, or its number', () => {
  const { episodes } = readSeason(board);
  expect(episodes.map((e, i) => episodeName(e, i, scripts))).toEqual(['Pilot', 'Low Tide', 'Episode 3']);
});

it('keeps, changes and clears what happens in a cell', () => {
  const read = (items: SeasonItem[]) => readSeason(items).beat('e3', 'b');
  const filled = setBeat('e3', 'b', ' The boat burns ')(board);
  expect(read(filled)).toBe('The boat burns');
  expect(read(setBeat('e3', 'b', 'It sinks')(filled))).toBe('It sinks');
  expect(setBeat('e3', 'b', '  ')(filled)).toEqual(board);
});

it('moves episodes and storylines among their own kind', () => {
  expect(readSeason(moveItem('e3', 'e1')(board)).episodes.map((e) => e.id)).toEqual(['e3', 'e1', 'e2']);
  expect(readSeason(moveItem('e1', 'e3')(board)).episodes.map((e) => e.id)).toEqual(['e2', 'e3', 'e1']);
  expect(readSeason(moveItem('b', 'a')(board)).storylines.map((s) => s.id)).toEqual(['b', 'a']);
  expect(moveItem('e1', 'gone')(board)).toBe(board);
});

it('takes an episode or a storyline out with its cells, and puts them back where they were', () => {
  for (const id of ['a', 'b', 'e1', 'e2', 'e3']) {
    const without = removeItem(id)(board);
    expect(without.some((i) => i.id.split(':').includes(id))).toBe(false);
    const back = readSeason(restoreItem(id, board)(without));
    const was = readSeason(board);
    expect([back.storylines, back.episodes]).toEqual([was.storylines, was.episodes]);
    expect(back.beat('e2', 'b')).toBe('Theo asks for more time');
    expect(episodesWith(back, 'a')).toBe(2);
  }
});

it('adds an episode after the others, and a storyline named and coloured after the ones there', () => {
  const next = newStoryline(readSeason(board).storylines);
  expect([next.name, next.color]).toEqual(['B Story', '#6abf69']);
  const season = readSeason(addItem(next)(addItem({ ...newEpisode(), id: 'e4' })(board)));
  expect(season.episodes.at(-1)?.id).toBe('e4');
  expect(season.storylines.at(-1)?.id).toBe(next.id);
});

it('leaves out malformed records and keeps an unknown stage readable', () => {
  const season = readSeason([null, 3, { id: '' }, { id: 'x', kind: 'note' }, { id: 'e', kind: 'episode', stage: 'mixing' }]);
  expect(season.episodes).toEqual([{ id: 'e', kind: 'episode', title: '', stage: 'story', script_id: '' }]);
  expect(readSeason({}).episodes).toEqual([]);
});

it('points a brought-in board at the scripts’ new ids', () => {
  const { episodes } = readSeason(withSeasonScriptIds(board, new Map([['s1', 'new']])));
  expect(episodes.map((e) => e.script_id)).toEqual(['new', '', '']);
});

it('reports a row for each episode and a column for each storyline', () => {
  const table = seasonReport(changeItem('b', { name: '' })(board), scripts);
  expect(table.columns).toEqual(['No.', 'Episode', 'Stage', 'A Story', 'Storyline']);
  expect(table.rows).toEqual([
    [1, 'Pilot', 'Script', 'Maya comes home', ''],
    [2, 'Low Tide', 'Outline', 'She finds the letter', 'Theo asks for more time'],
    [3, 'Episode 3', 'Story', '', ''],
  ]);
  expect(table.summary).toBe('Episodes: 3 · Storylines: 2');
});

it('is left out when other project properties are saved', () => {
  expect(withoutOwnLists({ logline: 'x', season_board: board, ideas: [], story_bible: [] })).toEqual({ logline: 'x' });
});
