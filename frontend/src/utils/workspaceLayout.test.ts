import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_PANELS,
  NAVIGATOR_PANELS,
  WORKSPACE_PRESET_IDS,
  dockOfGroup,
  groupOfPanel,
  hidePanel,
  layoutPanels,
  layoutWithStrayPanels,
  mergeGroups,
  moveGroup,
  movePanelToGroup,
  movePanelToNewGroup,
  normaliseSavedWorkspaceLayouts,
  normaliseWorkspaceLayout,
  placeOfPanel,
  renameGroup,
  namedLayout,
  sameWorkspaceLayout,
  setGroupMode,
  setSideBar,
  shiftPanelInGroup,
  shiftSideBarPanel,
  sideBarPanels,
  ungroup,
  workspacePreset,
} from './workspaceLayout';

const sorted = (list: string[]) => [...list].sort();

describe('workspace layout', () => {
  it('places every built-in panel exactly once in every preset', () => {
    for (const id of WORKSPACE_PRESET_IDS) {
      const layout = workspacePreset(id);
      expect(sorted(layoutPanels(layout))).toEqual(sorted(BUILT_IN_PANELS));
    }
  });

  it('keeps Classic as the editor has always been', () => {
    const classic = workspacePreset('classic');
    const nav = groupOfPanel(classic, 'scenes')!;
    expect(classic.groups[nav].panels).toEqual([...NAVIGATOR_PANELS]);
    expect(dockOfGroup(classic, nav)).toBe('start');
    expect(placeOfPanel(classic, 'notes')).toBe('end');
    expect(placeOfPanel(classic, 'table-read')).toBe('bottom');
    expect(classic.arrange.end).toBe('columns');
  });

  it('moves the whole Navigator with its group', () => {
    const classic = workspacePreset('classic');
    const nav = groupOfPanel(classic, 'scenes')!;
    const moved = moveGroup(classic, nav, 'end', null);
    for (const panel of NAVIGATOR_PANELS) expect(placeOfPanel(moved, panel)).toBe('end');
    expect(classic.docks.start).toEqual([nav]); // the original is untouched
  });

  it('moves one Navigator panel on its own', () => {
    const classic = workspacePreset('classic');
    const next = movePanelToNewGroup(classic, 'bookmarks', 'end');
    expect(placeOfPanel(next, 'bookmarks')).toBe('end');
    expect(placeOfPanel(next, 'scenes')).toBe('start');
    expect(next.groups[groupOfPanel(next, 'scenes')!].panels).not.toContain('bookmarks');
  });

  it('adds a panel to another group as a tab, and drops a group left empty', () => {
    const classic = workspacePreset('classic');
    const notesGroup = groupOfPanel(classic, 'notes')!;
    const next = movePanelToGroup(classic, 'characters', notesGroup);
    expect(next.groups[notesGroup].panels).toEqual(['notes', 'characters']);
    expect(Object.values(next.groups).some((g) => g.panels.length === 0)).toBe(false);
    expect(next.docks.end).not.toContain('g-characters');
  });

  it('starts a new group before another when dropped on its header', () => {
    const classic = workspacePreset('classic');
    const next = movePanelToNewGroup(classic, 'pages', 'end', 'g-notes');
    const index = next.docks.end.indexOf(groupOfPanel(next, 'pages')!);
    expect(next.docks.end[index + 1]).toBe('g-notes');
  });

  it('merges, ungroups, renames, reorders and stacks', () => {
    let layout = workspacePreset('classic');
    layout = mergeGroups(layout, 'g-tags', 'g-notes');
    expect(layout.groups['g-notes'].panels).toEqual(['notes', 'tags']);
    expect(layout.groups['g-tags']).toBeUndefined();
    layout = shiftPanelInGroup(layout, 'tags', -1);
    expect(layout.groups['g-notes'].panels).toEqual(['tags', 'notes']);
    layout = setGroupMode(layout, 'g-notes', 'stacked');
    expect(layout.groups['g-notes'].mode).toBe('stacked');
    layout = renameGroup(layout, 'g-notes', '  Review ');
    expect(layout.groups['g-notes'].name).toBe('Review');
    layout = ungroup(layout, 'g-notes');
    expect(layout.groups['g-notes'].panels).toEqual(['tags']);
    expect(placeOfPanel(layout, 'notes')).toBe('end');
  });

  it('leaves panels out, and hides a whole group', () => {
    const classic = workspacePreset('classic');
    const hidden = hidePanel(classic, 'tuner');
    expect(placeOfPanel(hidden, 'tuner')).toBe('hidden');
    const nav = groupOfPanel(classic, 'scenes')!;
    const noNav = moveGroup(classic, nav, 'hidden');
    for (const panel of NAVIGATOR_PANELS) expect(placeOfPanel(noNav, panel)).toBe('hidden');
    // and back again
    const back = movePanelToNewGroup(noNav, 'scenes', 'start');
    expect(placeOfPanel(back, 'scenes')).toBe('start');
  });

  it('normalises: drops unknowns and duplicates, and gives a missing panel its Classic place', () => {
    const layout = normaliseWorkspaceLayout({
      groups: {
        a: { panels: ['scenes', 'nope', 'scenes'], mode: 'tabs' },
        b: { panels: ['notes'], mode: 'stacked', name: 'Mine' },
        empty: { panels: [] },
      },
      docks: { start: ['a', 'empty'], end: ['b', 'a'], bottom: [] },
      hidden: ['tags', 'notes'],
      arrange: { start: 'columns', end: 'bogus' },
    });
    expect(layout.groups.a.panels.filter((p) => p === 'scenes')).toHaveLength(1);
    expect(layout.docks.start).toContain('a');
    expect(layout.docks.end).toContain('b');
    expect(layout.groups.b).toMatchObject({ mode: 'stacked', name: 'Mine' });
    expect(layout.hidden).toEqual(['tags']);
    expect(layout.arrange.start).toBe('columns');
    expect(sorted(layoutPanels(layout))).toEqual(sorted(BUILT_IN_PANELS));
    // The other Navigator panels rejoin the group that holds Scenes.
    expect(layout.groups.a.panels).toEqual(expect.arrayContaining(['pages', 'locations', 'structure', 'bookmarks']));
  });

  it('starts on the side bar, and keeps plugin panels', () => {
    expect(sameWorkspaceLayout(normaliseWorkspaceLayout(null), workspacePreset('sidebar'))).toBe(true);
    const layout = normaliseWorkspaceLayout({ groups: { p: { panels: ['plugin:acme'] } }, docks: { bottom: ['p'] } });
    expect(placeOfPanel(layout, 'plugin:acme')).toBe('bottom');
  });

  it('leaves a layout arranged in 2.x without a side bar', () => {
    const saved = JSON.parse(JSON.stringify(workspacePreset('classic')));
    const layout = normaliseWorkspaceLayout(saved);
    expect([layout.sideBar, layout.onePanel]).toEqual([undefined, undefined]);
    expect(sameWorkspaceLayout(layout, workspacePreset('classic'))).toBe(true);
    expect(sameWorkspaceLayout(layout, workspacePreset('sidebar'))).toBe(false);
  });

  it('keeps the side bar through an edit and a save', () => {
    const layout = normaliseWorkspaceLayout(hidePanel(workspacePreset('sidebar'), 'tuner'));
    expect([layout.sideBar, layout.onePanel]).toEqual([true, true]);
    expect(sideBarPanels(layout)).toEqual(['notes', 'characters', 'tags', 'location-db', 'scene-details', 'suggestions', 'add-ons']);
    expect(setSideBar(layout, { onePanel: false })).toMatchObject({ sideBar: true, onePanel: false });
  });

  it('moves an icon along the side bar, out of its group only at the end', () => {
    const start = workspacePreset('sidebar');
    expect(sideBarPanels(shiftSideBarPanel(start, 'characters', -1)).slice(0, 2)).toEqual(['characters', 'notes']);
    expect(shiftSideBarPanel(start, 'notes', -1)).toBe(start);
    expect(shiftSideBarPanel(start, 'scenes', 1)).toBe(start);
    const grouped = movePanelToGroup(start, 'characters', groupOfPanel(start, 'notes')!);
    expect(sideBarPanels(shiftSideBarPanel(grouped, 'notes', 1)).slice(0, 2)).toEqual(['characters', 'notes']);
  });

  it('reads saved layouts and refuses a preset id', () => {
    const saved = normaliseSavedWorkspaceLayouts([
      { id: 'mine', label: ' Rewrite ', layout: workspacePreset('split') },
      { id: 'classic', label: 'Clash', layout: {} },
      { id: 'mine', label: 'Again' },
    ]);
    expect(saved.map((s) => [s.id, s.label])).toEqual([['mine', 'Rewrite']]);
    expect(sameWorkspaceLayout(saved[0].layout, workspacePreset('split'))).toBe(true);
  });

  it('puts an opened panel that is left out at the end of the right dock, but never a Navigator tab', () => {
    // Pages and Locations taken out; the Navigator (and with it every one of its tabs) is open, and so are Notes.
    let layout = hidePanel(hidePanel(workspacePreset('classic'), 'pages'), 'locations');
    layout = hidePanel(layout, 'notes');
    const open = new Set<string>([...NAVIGATOR_PANELS, 'notes']);
    const drawn = layoutWithStrayPanels(layout, (panel) => open.has(panel));
    expect(placeOfPanel(drawn, 'pages')).toBe('hidden');
    expect(placeOfPanel(drawn, 'locations')).toBe('hidden');
    expect(placeOfPanel(drawn, 'notes')).toBe('end');
    // Closed, a left-out panel stays out; nothing left out, nothing changes.
    expect(placeOfPanel(layoutWithStrayPanels(layout, () => false), 'notes')).toBe('hidden');
    const classic = workspacePreset('classic');
    expect(layoutWithStrayPanels(classic, () => true)).toBe(classic);
  });
});

describe('namedLayout', () => {
  it('knows a built-in or saved layout again once a change is undone', () => {
    const pinned = setSideBar(workspacePreset('sidebar'), { onePanel: false });
    expect(namedLayout(pinned, [])).toBeNull();
    expect(namedLayout(setSideBar(pinned, { onePanel: true }), [])).toBe('sidebar');
    expect(namedLayout(pinned, [{ id: 'layout-1', label: 'Mine', layout: pinned }])).toBe('layout-1');
  });
});
