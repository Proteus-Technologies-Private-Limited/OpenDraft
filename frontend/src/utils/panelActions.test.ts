import { beforeEach, describe, expect, it } from 'vitest';
import { useEditorStore } from '../stores/editorStore';
import { usePanelPopoutStore } from '../stores/panelPopoutStore';
import { closePanelDimming, isPanelOpen, showPanel, togglePanel, toggleWholeNavigator } from './panelActions';
import { NAVIGATOR_PANELS, hidePanel, setGroupMode, ungroup } from './workspaceLayout';

const store = () => useEditorStore.getState();
const open = () => NAVIGATOR_PANELS.filter(isPanelOpen);

describe('closing Navigator panels one by one', () => {
  beforeEach(() => {
    useEditorStore.setState({ navigatorOpen: true, panelDocksShown: true });
    store().applyWorkspacePreset('classic');
  });

  it('leaves the others open when each has a place of its own', () => {
    store().setWorkspaceLayout(ungroup(store().workspaceLayout, 'g-navigator'));
    store().closeNavigatorPanels(['pages']);
    expect(open()).toEqual(['scenes', 'locations', 'structure', 'bookmarks']);
    togglePanel('scenes');
    expect(open()).toEqual(['locations', 'structure', 'bookmarks']);
    showPanel('pages');
    expect(open()).toEqual(['pages', 'locations', 'structure', 'bookmarks']);
  });

  it('closes only the panels stacked where the close button is', () => {
    store().applyWorkspacePreset('split');
    togglePanel('bookmarks');
    expect(open()).toEqual(['scenes', 'pages', 'locations', 'structure']);
    // Scenes and Structure are tabs of one Navigator there.
    togglePanel('scenes');
    expect(open()).toEqual(['pages', 'locations']);
    store().setWorkspaceLayout(setGroupMode(store().workspaceLayout, 'g-navigator', 'stacked'));
    togglePanel('scenes');
    expect(open()).toEqual(['pages', 'locations', 'structure', 'bookmarks']);
  });

  it('closes the Navigator with its last panel, and opens it whole again', () => {
    store().setWorkspaceLayout(hidePanel(ungroup(store().workspaceLayout, 'g-navigator'), 'bookmarks'));
    store().closeNavigatorPanels(['scenes', 'pages', 'locations']);
    expect(store().navigatorOpen).toBe(true);
    store().closeNavigatorPanels(['structure']);
    expect(store().navigatorOpen).toBe(false);
    store().toggleNavigator();
    expect(open()).toEqual([...NAVIGATOR_PANELS]);
  });

  it('closes the whole Navigator while it is all tabs, or an overlay', () => {
    togglePanel('scenes');
    expect(store().navigatorOpen).toBe(false);
    store().applyWorkspacePreset('split');
    store().toggleNavigator();
    store().closeNavigatorPanels(['pages']);
    store().setPanelDocksShown(false);
    expect(open()).toEqual([...NAVIGATOR_PANELS]);
    togglePanel('scenes');
    expect(store().navigatorOpen).toBe(false);
  });

  it('hides the whole Navigator from its menu item while a docked panel shows', () => {
    store().applyWorkspacePreset('split');
    store().closeNavigatorPanels(['scenes', 'structure']);
    toggleWholeNavigator();
    expect(open()).toEqual([]);
  });

  it('brings the docked panels back while only a popped-out one is left', () => {
    usePanelPopoutStore.setState({ placed: { bookmarks: 'w1' } });
    store().closeNavigatorPanels(['scenes', 'pages', 'locations', 'structure']);
    expect(open()).toEqual(['bookmarks']);
    toggleWholeNavigator();
    expect(open()).toEqual([...NAVIGATOR_PANELS]);
    usePanelPopoutStore.setState({ placed: {} });
  });
});

describe('a click on the page a panel dims', () => {
  const panel = (name: string) => {
    const classes = [...name.split(' '), 'panel-open'];
    return {
      classList: { contains: (c: string) => classes.includes(c) },
      getBoundingClientRect: () => ({ left: 0, right: 300, top: 0, bottom: 800 }),
    } as unknown as HTMLElement;
  };
  beforeEach(() => useEditorStore.setState({ navigatorOpen: true, scriptNotesOpen: true, dialogueTunerOpen: true, tagsPanelOpen: true }));

  it('closes that panel, and a click inside it does not', () => {
    const target = panel('scene-navigator');
    expect(closePanelDimming({ target, clientX: 120, clientY: 90 })).toBe(false);
    expect(store().navigatorOpen).toBe(true);
    expect(closePanelDimming({ target, clientX: 600, clientY: 90 })).toBe(true);
    expect(store().navigatorOpen).toBe(false);
    expect(store().scriptNotesOpen).toBe(true);
  });

  it('tells apart the panels that share a style', () => {
    expect(closePanelDimming({ target: panel('tags-panel dialogue-tuner'), clientX: 600, clientY: 90 })).toBe(true);
    expect([store().dialogueTunerOpen, store().tagsPanelOpen]).toEqual([false, true]);
  });
});
