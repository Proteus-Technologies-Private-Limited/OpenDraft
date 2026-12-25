/** Moving a Story Bible entry between the script and its project: nothing is lost, whatever happens during the saves. */
import { beforeEach, describe, expect, it } from 'vitest';
import { linkNote, relatedEntries, type BibleEntry } from '../utils/storyBible';
import { allEntries } from '../utils/seriesBible';
import { moveBibleEntry, type ScriptBible, type SharedBible } from './moveBibleEntry';

const entry = (id: string, links: string[] = [], more: Partial<BibleEntry> = {}): BibleEntry => ({
  id, name: id, kind: 'item', description: '', links, characters: [], ...more,
});

let script: BibleEntry[];
/** The script as last saved. */
let onDisk: BibleEntry[];
let series: BibleEntry[];
let openId: string;
let fail: { script: boolean; series: boolean };
/** Runs while a save is under way. */
let during: { script?: () => void; series?: () => void };

const own: ScriptBible = {
  script: { id: 's1', title: 'Pilot' },
  isOpen: () => openId === 's1',
  read: () => script,
  change: (edit) => { script = edit(script); return true; },
  save: async () => {
    const sent = script;
    during.script?.();
    await Promise.resolve();
    if (fail.script) return false;
    onDisk = sent;
    return true;
  },
};
const shared: SharedBible = {
  read: () => series,
  change: async (edit) => {
    during.series?.();
    await Promise.resolve();
    if (fail.series) return false;
    series = edit(series);
    return true;
  },
};
const describeIn = (list: BibleEntry[], id: string, description: string) => list.map((e) => (e.id === id ? { ...e, description } : e));
const ids = (list: BibleEntry[]) => list.map((e) => e.id);
const linkedTo = (id: string) => relatedEntries(allEntries({ script, series }), id).map((e) => e.id).sort();
const note = (a: string, b: string) => linkNote(allEntries({ script, series }), a, b);

beforeEach(() => {
  script = [
    entry('a', ['b', 'shared'], { linkNotes: { b: 'opens', shared: 'made by' } }),
    entry('b'),
    entry('c', ['a'], { linkNotes: { a: 'stole it' } }),
  ];
  onDisk = script;
  series = [entry('shared')];
  openId = 's1';
  fail = { script: false, series: false };
  during = {};
});

describe('sharing an entry', () => {
  it('keeps its links and their notes, none of them pointing out of the project', async () => {
    await moveBibleEntry('a', 'series', own, shared);
    expect(ids(script)).toEqual(['b', 'c']);
    expect(ids(series)).toEqual(['shared', 'a']);
    expect(linkedTo('a')).toEqual(['b', 'c', 'shared']);
    expect([note('a', 'b'), note('a', 'c'), note('a', 'shared')]).toEqual(['opens', 'stole it', 'made by']);
    expect(series.every((e) => e.links.every((l) => ids(series).includes(l)))).toBe(true);
  });

  it('says which script a scene is in, now that other scripts can read it', async () => {
    script = [entry('a', [], { knownBy: [{ character: 'MAYA', sceneUid: 'u', heading: 'INT. LAB' }, { character: 'SAM' }] })];
    await moveBibleEntry('a', 'series', own, shared);
    expect(series[1].knownBy).toEqual([
      { character: 'MAYA', sceneUid: 'u', heading: 'INT. LAB', scriptId: 's1', script: 'Pilot' }, { character: 'SAM' },
    ]);
  });

  it('keeps what a co-writer changed in the script during the save, in the entry and beside it', async () => {
    during.series = () => {
      during = {};
      script = [...describeIn(describeIn(script, 'a', 'theirs'), 'b', 'theirs too'), entry('new')];
    };
    await moveBibleEntry('a', 'series', own, shared);
    expect(series.find((e) => e.id === 'a')?.description).toBe('theirs');
    expect(ids(script)).toEqual(['b', 'c', 'new']);
    expect(script[0].description).toBe('theirs too');
  });

  it('leaves another script opened during the save alone', async () => {
    const other = [entry('x'), entry('a')];
    during.series = () => { openId = 's2'; script = other; };
    await moveBibleEntry('a', 'series', own, shared);
    expect(script).toBe(other);
  });

  it('changes nothing when the project could not be saved', async () => {
    const before = script;
    fail.series = true;
    await moveBibleEntry('a', 'series', own, shared);
    expect(script).toEqual(before);
    expect(ids(series)).toEqual(['shared']);
  });
});

describe('taking an entry back into the script', () => {
  beforeEach(async () => { await moveBibleEntry('a', 'series', own, shared); onDisk = script; });

  it('gives the script what it had', async () => {
    await moveBibleEntry('a', 'script', own, shared);
    expect(ids(series)).toEqual(['shared']);
    expect(series[0].links).toEqual([]);
    expect(linkedTo('a')).toEqual(['b', 'c', 'shared']);
    expect([note('a', 'b'), note('a', 'c'), note('a', 'shared')]).toEqual(['opens', 'stole it', 'made by']);
  });

  it('saves the script before the shared entry goes', async () => {
    let savedFirst = false;
    during.series = () => { savedFirst = ids(onDisk).includes('a') && ids(series).includes('a'); };
    await moveBibleEntry('a', 'script', own, shared);
    expect(savedFirst).toBe(true);
  });

  it('keeps it shared when the script could not be saved, and everything else as edited meanwhile', async () => {
    fail.script = true;
    during.script = () => { script = describeIn(script, 'b', 'edited'); };
    await moveBibleEntry('a', 'script', own, shared);
    expect(ids(series)).toContain('a');
    expect(ids(script)).toEqual(['b', 'c']);
    expect(script[0].description).toBe('edited');
    expect(linkedTo('a')).toEqual(['b', 'c', 'shared']);
  });

  it('keeps it shared when the project could not be saved, and saves the script without it', async () => {
    fail.series = true;
    await moveBibleEntry('a', 'script', own, shared);
    expect(ids(series)).toContain('a');
    expect(ids(onDisk)).toEqual(['b', 'c']);
  });

  it('carries over a change made to the shared entry during the save', async () => {
    during.script = () => { during = {}; series = describeIn(series, 'a', 'newer'); };
    await moveBibleEntry('a', 'script', own, shared);
    expect(onDisk.find((e) => e.id === 'a')?.description).toBe('newer');
    expect(linkedTo('a')).toEqual(['b', 'c', 'shared']);
  });

  it('leaves another script opened during the save alone, with the entry safe in the first', async () => {
    const other = [entry('x')];
    during.script = () => { openId = 's2'; script = other; };
    await moveBibleEntry('a', 'script', own, shared);
    expect(script).toBe(other);
    expect(ids(onDisk)).toContain('a');
    expect(ids(series)).not.toContain('a');
  });
});

it('finishes one move before the next, so there and back loses nothing', async () => {
  await Promise.all([moveBibleEntry('a', 'series', own, shared), moveBibleEntry('a', 'script', own, shared)]);
  expect(ids(script).sort()).toEqual(['a', 'b', 'c']);
  expect(ids(onDisk)).toContain('a');
  expect(ids(series)).toEqual(['shared']);
});
