import { describe, it, expect } from 'vitest';
import { Schema } from '@tiptap/pm/model';
import { sceneHeadingPositions } from './sceneHeadingPositions';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { getSchema } from '@tiptap/core';
import { secondsByScenePosition, storyMapTimeStep, timelineScenes, timelineStoryLinks } from './storyTimeline';
import type { StoryLinkNote } from './setupPayoff';
import { testExtensions, block, doc as jsonDoc } from '../test/screenplaySchema';

describe('secondsByScenePosition', () => {
  it('keeps an empty heading between timed scenes and refreshes positions after an edit', () => {
    const schema = new Schema({ nodes: {
      doc: { content: 'sceneHeading+' }, sceneHeading: { content: 'text*' }, text: {},
    } });
    const heading = (name: string) => schema.node('sceneHeading', null, name ? schema.text(name) : undefined);
    const doc = schema.node('doc', null, [heading('A'), heading(''), heading('B')]);
    const positions = sceneHeadingPositions(doc);
    expect(positions).toEqual([0, 3, 5]);
    const timeline = timelineScenes(doc, DEFAULT_TIMING_OPTIONS);
    expect(timeline.map(scene => scene.pos)).toEqual([0, 5]);
    expect(timeline.every(scene => scene.seconds > 0)).toBe(true);
    expect(secondsByScenePosition(positions, timeline)).toEqual([timeline[0].seconds, 0, timeline[1].seconds]);
    const edited = doc.replace(0, 3, doc.slice(0, 0));
    expect(sceneHeadingPositions(edited)).toEqual([0, 2]);
  });

  it('aligns a skipped empty heading by position, not by index', () => {
    // The empty heading at 10 has no screen time; the timeline only has 0 and 20.
    const timeline = [{ pos: 0, seconds: 6 }, { pos: 20, seconds: 9 }];
    expect(secondsByScenePosition([0, 10, 20], timeline)).toEqual([6, 0, 9]);
  });

  it('gives a scene with no heading position no time', () => {
    const timeline = [{ pos: 0, seconds: 4 }];
    expect(secondsByScenePosition([0, null], timeline)).toEqual([4, 0]);
  });

  it('gives a heading the timing engine did not count no time', () => {
    expect(secondsByScenePosition([0, 8], [{ pos: 0, seconds: 4 }])).toEqual([4, 0]);
  });
});

describe('storyMapTimeStep', () => {
  it('spaces the time ruler by the script length', () => {
    expect(storyMapTimeStep(60)).toBe(15);
    expect(storyMapTimeStep(240)).toBe(30);
    expect(storyMapTimeStep(600)).toBe(60);
    expect(storyMapTimeStep(1200)).toBe(120);
    expect(storyMapTimeStep(3600)).toBe(300);
  });
});

describe('timelineStoryLinks', () => {
  it('places setups and payoffs in the scenes their text is in and leaves out unplaced ones', () => {
    const schema = getSchema(testExtensions);
    const anchored = (id: string, text: string) =>
      ({ type: 'action', content: [{ type: 'text', text, marks: [{ type: 'scriptNote', attrs: { noteId: id } }] }] });
    const doc = schema.nodeFromJSON(jsonDoc(anchored('before', 'Before any scene.'), block('sceneHeading', 'INT. A - DAY'),
      anchored('gun', 'A gun.'), block('sceneHeading', 'INT. B - DAY'), anchored('shot', 'Bang.'), anchored('stray', 'Huh.')));
    const note = (id: string, extra: Partial<StoryLinkNote>) => ({ id, content: '', ...extra });
    const links = timelineStoryLinks(doc, timelineScenes(doc, DEFAULT_TIMING_OPTIONS), [
      note('gun', { storyRole: 'setup' }), note('shot', { storyRole: 'payoff', setupId: 'gun' }),
      note('stray', { storyRole: 'payoff' }), note('before', { storyRole: 'setup' }), note('gone', { storyRole: 'payoff', setupId: 'gun' }),
    ]);
    expect(links.setups.map(s => [s.note.id, s.scene, s.payoffs.map(p => [p.note.id, p.scene])])).toEqual([['gun', 0, [['shot', 1]]]]);
    expect(links.orphanPayoffs.map(p => [p.note.id, p.scene])).toEqual([['stray', 1]]);
  });

  it('places links to other scripts and names them', () => {
    const schema = getSchema(testExtensions);
    const doc = schema.nodeFromJSON(jsonDoc(block('sceneHeading', 'INT. A - DAY'),
      { type: 'action', content: ['gun', 'shot'].map((id) => ({ type: 'text', text: id, marks: [{ type: 'scriptNote', attrs: { noteId: id } }] })) }));
    const notes: StoryLinkNote[] = [
      { id: 'gun', content: '', storyRole: 'setup' },
      { id: 'shot', content: '', storyRole: 'payoff', setupId: 'key', setupScriptId: '1' },
    ];
    const links = timelineStoryLinks(doc, timelineScenes(doc, DEFAULT_TIMING_OPTIONS), notes, { openId: '2', incomplete: false, scripts: [
      { id: '1', title: 'Pilot', notes: [{ id: 'key', content: '', storyRole: 'setup' }] },
      { id: '2', title: 'Two', notes: [] },
      { id: '3', title: 'Three', notes: [{ id: 'bang', content: '', storyRole: 'payoff', setupId: 'gun', setupScriptId: '2' }] },
    ] });
    expect(links.setups.map(s => s.elsewhere.map(e => e.title))).toEqual([['Three']]);
    expect(links.outsidePayoffs.map(p => [p.note.id, p.scene, p.setup?.title])).toEqual([['shot', 0, 'Pilot']]);
    expect(links.orphanPayoffs).toEqual([]);
    const unpaid = (series?: Parameters<typeof timelineStoryLinks>[3]) =>
      timelineStoryLinks(doc, timelineScenes(doc, DEFAULT_TIMING_OPTIONS), notes, series).setups.map(s => s.unpaid);
    expect(links.setups[0].unpaid).toBe(false);
    expect(unpaid()).toEqual([true]);
    expect(unpaid(null)).toEqual([false]); // still being read
    expect(unpaid({ openId: '2', incomplete: true, scripts: [{ id: '2', title: 'Two', notes: [] }, { id: '3', title: 'Three', notes: null }] })).toEqual([false]);
  });
});
