/** A request to show what the name at a document position is (components/StoryLinks), from a menu or the keyboard. */
import { create } from 'zustand';

interface StoryLinksRequest {
  /** The position asked about, or null. A new object each time, so asking twice about one place works. */
  asked: { pos: number } | null;
  ask: (pos: number) => void;
  clear: () => void;
}

export const useStoryLinksStore = create<StoryLinksRequest>((set) => ({
  asked: null,
  ask: (pos) => set({ asked: { pos } }),
  clear: () => set({ asked: null }),
}));
