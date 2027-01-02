/**
 * Open, close and read the panels by their workspace ids.
 *
 * Each panel keeps the open state it always had (navigatorOpen,
 * scriptNotesOpen, the Table Read store…); this maps the workspace's panel ids
 * onto them, so the toolbar's panel buttons, the docks and the Layout dialog
 * share one switch per panel.
 *
 * The Navigator's five panels share one switch, `navigatorOpen`: the Navigator
 * button shows or hides all of them wherever they are placed, and a button for
 * one of them opens the Navigator on that panel's tab. Where the layout places
 * them apart, each can also be closed on its own (`navigatorClosed`).
 */
import { useEditorStore, useEditorFields } from '../stores/editorStore';
import { useTableReadStore } from '../stores/tableReadStore';
import { useSuggestModeStore } from '../stores/suggestModeStore';
import { usePanelPopoutStore } from '../stores/panelPopoutStore';
import { NAVIGATOR_PANELS, groupOfPanel, isNavigatorPanel, navigatorPanelsWith, placeOfPanel, type NavigatorPanelId, type WorkspaceLayout } from './workspaceLayout';

/** The view that owns the writing area. */
export type MainView = 'script' | 'index-cards' | 'beat-board' | 'outline';

/** Whether a panel is showing, wherever the layout puts it. */
export function usePanelOpen(panel: string): boolean {
  const fields = useEditorFields(
    'navigatorOpen', 'scriptNotesOpen', 'characterProfilesOpen', 'tagsPanelOpen',
    'locationDatabaseOpen', 'sceneDetailsOpen', 'dialogueTunerOpen', 'navigatorClosed', 'panelDocksShown',
  );
  const suggestions = useSuggestModeStore((s) => s.panelOpen);
  const tableRead = useTableReadStore((s) => s.open);
  return panelOpenIn(panel, { ...fields, suggestions, tableRead });
}

interface OpenFlags {
  navigatorOpen: boolean;
  /** Navigator panels closed on their own; it counts only while there are docks. */
  navigatorClosed: NavigatorPanelId[];
  panelDocksShown: boolean;
  scriptNotesOpen: boolean;
  characterProfilesOpen: boolean;
  tagsPanelOpen: boolean;
  locationDatabaseOpen: boolean;
  sceneDetailsOpen: boolean;
  dialogueTunerOpen: boolean;
  suggestions: boolean;
  tableRead: boolean;
}

export function panelOpenIn(panel: string, f: OpenFlags): boolean {
  if (isNavigatorPanel(panel)) return f.navigatorOpen && !(f.panelDocksShown && f.navigatorClosed.includes(panel));
  switch (panel) {
    case 'notes': return f.scriptNotesOpen;
    case 'characters': return f.characterProfilesOpen;
    case 'tags': return f.tagsPanelOpen;
    case 'location-db': return f.locationDatabaseOpen;
    case 'scene-details': return f.sceneDetailsOpen;
    case 'tuner': return f.dialogueTunerOpen;
    case 'suggestions': return f.suggestions;
    case 'table-read': return f.tableRead;
    // The add-on strip shows whenever an add-on has a panel; it collapses itself.
    case 'add-ons': return true;
    default: return panel.startsWith('plugin:');
  }
}

function currentFlags(): OpenFlags {
  const s = useEditorStore.getState();
  return {
    navigatorOpen: s.navigatorOpen,
    navigatorClosed: s.navigatorClosed,
    panelDocksShown: s.panelDocksShown,
    scriptNotesOpen: s.scriptNotesOpen,
    characterProfilesOpen: s.characterProfilesOpen,
    tagsPanelOpen: s.tagsPanelOpen,
    locationDatabaseOpen: s.locationDatabaseOpen,
    sceneDetailsOpen: s.sceneDetailsOpen,
    dialogueTunerOpen: s.dialogueTunerOpen,
    suggestions: useSuggestModeStore.getState().panelOpen,
    tableRead: useTableReadStore.getState().open,
  };
}

export function isPanelOpen(panel: string): boolean {
  return panelOpenIn(panel, currentFlags());
}

export function setPanelOpen(panel: string, open: boolean): void {
  if (isPanelOpen(panel) === open) return;
  const s = useEditorStore.getState();
  if (isNavigatorPanel(panel)) {
    if (!s.panelDocksShown || !s.navigatorOpen) s.toggleNavigator();
    else if (open) s.reopenNavigatorPanels(navigatorPanelsWith(s.workspaceLayout, panel));
    else s.closeNavigatorPanels(navigatorPanelsWith(s.workspaceLayout, panel));
    return;
  }
  switch (panel) {
    case 'notes': s.toggleScriptNotes(); return;
    case 'characters': s.toggleCharacterProfiles(); return;
    case 'tags': s.toggleTagsPanel(); return;
    case 'location-db': s.toggleLocationDatabase(); return;
    case 'scene-details': s.toggleSceneDetails(); return;
    case 'tuner': if (open) s.openDialogueTuner(); else s.closeDialogueTuner(); return;
    case 'suggestions': useSuggestModeStore.getState().setPanelOpen(open); return;
    case 'table-read':
      if (open) useTableReadStore.getState().openTableRead();
      else useTableReadStore.getState().setOpen(false);
      return;
    default:
      console.warn('[panelActions] no open/close switch for panel', panel);
  }
}

/** Bring a panel up: open it and make it the tab its group shows. */
export function showPanel(panel: string): void {
  const s = useEditorStore.getState();
  const group = groupOfPanel(s.workspaceLayout, panel);
  if (group) s.setDockActive(group, panel);
  setPanelOpen(panel, true);
}

/** Close a panel, wherever the layout puts it. */
export function hidePanel(panel: string): void {
  setPanelOpen(panel, false);
}

/**
 * A toolbar panel button. Closed: open it on this panel. Open on another tab
 * of its group: switch to this one. Already showing: close it.
 */
export function togglePanel(panel: string): void {
  const s = useEditorStore.getState();
  if (!isPanelOpen(panel)) { showPanel(panel); return; }
  const group = groupOfPanel(s.workspaceLayout, panel);
  const groupPanels = group ? s.workspaceLayout.groups[group].panels : [];
  const showing = !group || groupPanels.length < 2 || s.workspaceLayout.groups[group].mode === 'stacked'
    || (s.dockActive[group] ?? groupPanels.find(isPanelOpen)) === panel;
  if (showing) setPanelOpen(panel, false);
  else s.setDockActive(group!, panel);
}

/**
 * Whether the Navigator's own menu item and button are ticked: while any of
 * its panels shows. One left open only in a window of its own does not count
 * once the docked ones are closed, so choosing the item brings those back.
 */
function navigatorShownIn(
  f: Pick<OpenFlags, 'navigatorOpen' | 'navigatorClosed' | 'panelDocksShown'> & { workspaceLayout: WorkspaceLayout },
  poppedOut: Record<string, string>,
): boolean {
  if (!f.navigatorOpen || !f.panelDocksShown || f.navigatorClosed.length === 0) return f.navigatorOpen;
  return NAVIGATOR_PANELS.some((p) => !f.navigatorClosed.includes(p) && !poppedOut[p] && placeOfPanel(f.workspaceLayout, p) !== 'hidden');
}

export function useNavigatorShown(): boolean {
  const fields = useEditorFields('navigatorOpen', 'navigatorClosed', 'panelDocksShown', 'workspaceLayout');
  return navigatorShownIn(fields, usePanelPopoutStore((s) => s.placed));
}

/** The Navigator's menu item and button: show all its panels, or hide them. */
export function toggleWholeNavigator(): void {
  const s = useEditorStore.getState();
  if (s.navigatorOpen && !navigatorShownIn(s, usePanelPopoutStore.getState().placed)) s.reopenNavigatorPanels([...NAVIGATOR_PANELS]);
  else s.toggleNavigator();
}

/** Whether the layout gives the panel a place at all. */
export function isPanelPlaced(panel: string): boolean {
  return placeOfPanel(useEditorStore.getState().workspaceLayout, panel) !== 'hidden';
}

/**
 * Choose the view that owns the writing area. Index Cards, the Beat Board and
 * the Outline each take the whole screen, so choosing one closes the others;
 * Script closes them all.
 */
export function setMainView(view: MainView): void {
  const s = useEditorStore.getState();
  if (s.statisticsOpen) s.setStatisticsOpen(false);
  if ((view === 'index-cards') !== s.indexCardsOpen) s.toggleIndexCards();
  if ((view === 'beat-board') !== useEditorStore.getState().beatBoardOpen) s.toggleBeatBoard();
  if ((view === 'outline') !== useEditorStore.getState().outlineOpen) useEditorStore.getState().toggleOutline();
}

export function currentMainView(s: { indexCardsOpen: boolean; beatBoardOpen: boolean; outlineOpen: boolean }): MainView {
  if (s.indexCardsOpen) return 'index-cards';
  if (s.beatBoardOpen) return 'beat-board';
  if (s.outlineOpen) return 'outline';
  return 'script';
}

/** What a panel's own element is called, for a click on the page it has dimmed. */
const OVERLAY_PANELS: readonly (readonly [string, string])[] = [
  ['script-notes-panel', 'notes'], ['char-profiles-panel', 'characters'], ['location-database', 'location-db'],
  ['scene-details-panel', 'scene-details'], ['dialogue-tuner', 'tuner'], ['suggestions-panel', 'suggestions'], ['tags-panel', 'tags'],
];

/**
 * Close the panel whose dimmed page was clicked.
 *
 * On a narrow window a panel lies over the script and dims the rest. That
 * shade is drawn by the panel itself, so a click on it is a click on the
 * panel's element, outside the panel's edges. Returns whether one closed.
 */
export function closePanelDimming(event: Pick<MouseEvent, 'target' | 'clientX' | 'clientY'>): boolean {
  const el = event.target as Partial<HTMLElement> | null;
  if (!el?.classList?.contains('panel-open') || !el.getBoundingClientRect) return false;
  const r = el.getBoundingClientRect();
  if (event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom) return false;
  if (el.classList.contains('scene-navigator')) {
    if (useEditorStore.getState().navigatorOpen) useEditorStore.getState().toggleNavigator();
    return true;
  }
  const panel = OVERLAY_PANELS.find(([name]) => el.classList!.contains(name))?.[1];
  if (!panel || !isPanelOpen(panel)) return false;
  setPanelOpen(panel, false);
  return true;
}
