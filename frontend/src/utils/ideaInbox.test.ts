import { describe, expect, it } from 'vitest';
import { fileIdea, newIdea, sceneOfIdea, scenesInContent, sortIdeas, withoutIdeas, withScriptIds } from './ideaInbox';

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute));
const idea = (id: string, minute = 0) => newIdea(id, ` ${id} `, at(minute));
const scene = (index: number, heading: string, uid: string | null = null) => ({ index, heading, uid });
const heading = (text: string, attrs = {}) => ({ type: 'sceneHeading', attrs, content: [{ type: 'text', text }] });

describe('filing an idea', () => {
  it('follows the scene by its id, whatever its heading becomes', () => {
    const filed = fileIdea(idea('a'), { scriptId: 's', scene: scene(1, 'INT. BAR', 'u1') });
    expect(sceneOfIdea(filed, [scene(0, 'INT. BAR'), scene(3, 'INT. PUB', 'u1')])?.index).toBe(3);
    expect(sceneOfIdea(filed, [scene(1, 'EXT. ROAD')])).toBeNull();
  });

  it('goes back to the heading when the scene lost its id, but not to another scene', () => {
    const filed = fileIdea(idea('a'), { scriptId: 's', scene: scene(1, 'INT. BAR', 'u1') });
    expect(sceneOfIdea(filed, [scene(0, 'INT. BAR', 'u2'), scene(2, 'INT. BAR')])?.index).toBe(2);
    expect(sceneOfIdea(filed, [scene(0, 'INT. BAR', 'u2')])).toBeNull();
  });

  it('goes by heading and nearest place while the scene has no id', () => {
    const filed = fileIdea(idea('a'), { scriptId: 's', scene: scene(4, 'INT. BAR') });
    const scenes = [scene(0, 'INT. BAR'), scene(5, 'int.  bar'), scene(6, 'EXT. ROAD')];
    expect(sceneOfIdea(filed, scenes)?.index).toBe(5);
    expect(sceneOfIdea(filed, [scene(6, 'EXT. ROAD')])).toBeNull();
  });

  it('forgets the scene when moved to a whole script or back to the inbox', () => {
    const filed = fileIdea(idea('a'), { scriptId: 's', scene: scene(4, 'INT. BAR', 'u') });
    expect(fileIdea(filed, { scriptId: 's2', scene: null })).toMatchObject({ script_id: 's2', scene_uid: '', scene_heading: '', scene_index: 0 });
    expect(fileIdea(filed, null)).toEqual(idea('a'));
  });
});

it('files ideas under the new ids of imported scripts, and unsorts one whose script is missing', () => {
  const filed = (id: string, scriptId: string) => fileIdea(idea(id), { scriptId, scene: scene(2, 'INT. BAR', 'u') });
  const out = withScriptIds([filed('a', 'old'), filed('b', 'gone'), idea('c')], new Map([['old', 'new']]));
  expect(out).toEqual([filed('a', 'new'), idea('b'), idea('c')]);
});

describe('listing', () => {
  it('puts the newest unsorted first and filed ideas in scene order, whole-script ones first', () => {
    const late = fileIdea(idea('late', 1), { scriptId: 's', scene: scene(9, 'Z') });
    const early = fileIdea(idea('early', 2), { scriptId: 's', scene: scene(0, 'A') });
    const whole = fileIdea(idea('whole', 3), { scriptId: 's', scene: null });
    const out = sortIdeas([idea('old', 1), late, early, whole, idea('new', 5)], [{ id: 'empty', title: 'E' }, { id: 's', title: 'S' }]);
    expect(out.unsorted.map((i) => i.id)).toEqual(['new', 'old']);
    expect(out.filed.map((g) => [g.title, g.ideas.map((i) => i.id)])).toEqual([['S', ['whole', 'early', 'late']]]);
  });

  it('returns an idea to the unsorted ones when its script is gone', () => {
    const filed = fileIdea(idea('a'), { scriptId: 'deleted', scene: null });
    expect(sortIdeas([filed], [{ id: 's', title: 'S' }]).unsorted).toEqual([filed]);
  });
});

it('reads a saved script’s scenes, giving a shared id to the first copy only', () => {
  const content = { type: 'doc', content: [
    heading('INT. BAR', { sceneUid: 'u' }), { type: 'action' }, heading('  '), heading('INT. BAR', { sceneUid: 'u', sceneNumber: '7A' }),
  ] };
  expect(scenesInContent(content)).toEqual([
    { uid: 'u', heading: 'INT. BAR', index: 0, number: '1' }, { uid: null, heading: 'INT. BAR', index: 1, number: '7A' },
  ]);
  expect(scenesInContent(null)).toEqual([]);
});

it('leaves the inbox out of properties saved from an older copy', () => {
  expect(withoutIdeas({ logline: 'x', ideas: [idea('a')] })).toEqual({ logline: 'x' });
});
