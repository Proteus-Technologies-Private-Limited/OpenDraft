/**
 * Panels that sit beside the script lie over it, and dim the bars, once the
 * window is too narrow to hold both: a window made smaller, a tablet turned
 * upright, or the app sharing the screen with another. The open ones are put
 * away then and brought back when there is room again. Neither is saved, so
 * the writer's own choice of what is open stays as it was.
 */
import { useLayoutEffect, useRef } from 'react';
import { useEditorStore } from '../stores/editorStore';
import { useSuggestModeStore } from '../stores/suggestModeStore';

const PANELS = ['navigatorOpen', 'scriptNotesOpen', 'characterProfilesOpen', 'tagsPanelOpen', 'locationDatabaseOpen', 'sceneDetailsOpen',
  'dialogueTunerOpen', 'suggestionsPanelOpen'] as const;
type PanelFlag = typeof PANELS[number];
type Flags = Record<PanelFlag, boolean>;

/** What to change as the panels start (`over`) or stop lying over the script, and which to bring back later. */
export function putAside(over: boolean, flags: Flags, aside: readonly PanelFlag[]): { change: Partial<Flags>; aside: PanelFlag[] } {
  const turn = over ? PANELS.filter((p) => flags[p]) : aside.filter((p) => !flags[p]);
  return { change: Object.fromEntries(turn.map((p) => [p, !over])), aside: over ? [...turn] : [] };
}

/** Whether the writer is typing in a panel, which then stays. */
function writingInPanel(): boolean {
  const at = document.activeElement;
  return !!at?.matches('input, textarea, [contenteditable="true"]') && !at.closest('.editor-main');
}

export function usePanelsAside(enabled: boolean, over: boolean): void {
  const aside = useRef<PanelFlag[]>([]);
  const was = useRef(false);
  useLayoutEffect(() => {
    const now = enabled && over;
    if (now === was.current) return;
    was.current = now;
    if (now && writingInPanel()) return;
    const suggestions = useSuggestModeStore.getState().panelOpen;
    const next = putAside(now, { ...useEditorStore.getState(), suggestionsPanelOpen: suggestions }, aside.current);
    aside.current = next.aside;
    const { suggestionsPanelOpen, ...change } = next.change;
    if (Object.keys(change).length) useEditorStore.setState(change);
    if (suggestionsPanelOpen !== undefined) useSuggestModeStore.setState({ panelOpen: suggestionsPanelOpen });
  }, [enabled, over]);
}
