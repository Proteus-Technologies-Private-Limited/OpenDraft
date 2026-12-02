/**
 * The panels registered for a plugin slot (plugins/registry.ts), kept current
 * as plugins come and go. Rendered by PluginSlot and the editor's panel areas.
 */

import { useEffect, useRef, useState } from 'react';

import { pluginRegistry, type PluginPanelEntry } from '../plugins/registry';

/**
 * The panels a slot has right now, kept current as plugins come and go.
 * `onChange` hears each new list (to close a panel whose plugin went away).
 */
export function useSlotPanels(
  slot: PluginPanelEntry['slot'],
  onChange?: (panels: PluginPanelEntry[]) => void,
): PluginPanelEntry[] {
  const read = () => {
    try {
      return pluginRegistry.getPanels(slot);
    } catch (err) {
      console.error(`[plugins] could not read the ${slot} panels`, err);
      return [];
    }
  };
  const [panels, setPanels] = useState<PluginPanelEntry[]>(read);
  const changed = useRef(onChange);
  useEffect(() => { changed.current = onChange; });
  useEffect(() => {
    const sync = () => {
      const next = read();
      setPanels(next);
      changed.current?.(next);
    };
    // Anything registered between the first render and this effect is picked up here.
    sync();
    return pluginRegistry.subscribe(sync);
    // `read` only closes over `slot`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot]);
  return panels;
}

/** Whether any plugin fills `slot` right now, kept current. */
export function useSlotFilled(slot: PluginPanelEntry['slot']): boolean {
  return useSlotPanels(slot).length > 0;
}
