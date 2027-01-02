/**
 * One side panel at a time (WorkspaceLayout.onePanel): opening a panel on the
 * side bar closes the one that was open there, however it was opened — its
 * icon, the View menu, a shortcut, or a feature that shows its own panel.
 *
 * The Navigator's panels are left alone: they share one switch, so closing
 * one would close the whole Navigator.
 */
import { useLayoutEffect, useRef } from 'react';
import { PLUGIN_PANEL_CLOSE_EVENT } from '../components/PluginPanelTabs';
import { setPanelOpen } from '../utils/panelActions';
import { isNavigatorPanel } from '../utils/workspaceLayout';

/** What to close when `open` follows `before`: every panel but the newest. */
export function panelsToClose(before: readonly string[], open: readonly string[]): string[] {
  if (open.length < 2) return [];
  const added = open.filter((panel) => !before.includes(panel));
  const keep = added[added.length - 1] ?? open[0];
  return open.filter((panel) => panel !== keep);
}

export function useOnePanel(enabled: boolean, panels: readonly string[], isOpen: (panel: string) => boolean, openAddOn: string | null): void {
  const before = useRef<string[]>([]);
  const open = panels.filter((panel) => panel !== 'add-ons' && !isNavigatorPanel(panel) && isOpen(panel));
  if (openAddOn) open.push(`plugin:${openAddOn}`);
  const key = open.join(' ');
  // Before the browser paints, so two panels are never seen side by side.
  useLayoutEffect(() => {
    const now = key ? key.split(' ') : [];
    const close = enabled ? panelsToClose(before.current, now) : [];
    before.current = now.filter((panel) => !close.includes(panel));
    for (const panel of close) {
      if (panel.startsWith('plugin:')) {
        document.dispatchEvent(new CustomEvent(PLUGIN_PANEL_CLOSE_EVENT, { detail: { panelId: panel.slice('plugin:'.length) } }));
      } else {
        setPanelOpen(panel, false);
      }
    }
  }, [enabled, key]);
}
