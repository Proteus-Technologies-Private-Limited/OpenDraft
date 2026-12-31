/**
 * The writer's writing group (utils/writingGroup). It is theirs and not a
 * script's, so like the rate list it stays on this device.
 */
import { create } from 'zustand';
import { normalizeGroup, type WritingGroup } from '../utils/writingGroup';

const KEY = 'opendraft:writingGroup';

function load(): WritingGroup {
  try {
    return normalizeGroup(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return normalizeGroup(null);
  }
}

export const useWritingGroupStore = create<{
  group: WritingGroup;
  /** Read again what is stored, which another window may have changed. */
  reload: () => void;
  /** Throws, and keeps the group as it was, when the device has no room for it. */
  change: (apply: (group: WritingGroup) => WritingGroup) => void;
}>((set) => ({
  group: load(),
  reload: () => set({ group: load() }),
  change: (apply) => {
    const group = normalizeGroup(apply(load()));
    localStorage.setItem(KEY, JSON.stringify(group));
    set({ group });
  },
}));
