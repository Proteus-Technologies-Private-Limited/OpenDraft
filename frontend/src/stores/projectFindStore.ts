/**
 * Find in Every Script (components/ProjectFindDialog): whether it is open over
 * the editor, the last search in each project, and the hit being opened, which
 * waits here while its script loads and Find & Replace then lands on.
 */
import { create } from 'zustand';
import type { FindQuery } from '../utils/projectFind';

export interface FindLanding extends FindQuery {
  /** The match's place among those in its script, its line's text and where in it the match starts. */
  index: number;
  text: string;
  offset: number;
  scriptId: string;
  /** The script is in the editor. */
  ready: boolean;
}

interface ProjectFindState {
  open: boolean;
  setOpen: (open: boolean) => void;
  /** By project id, for coming back to the results after opening one. */
  queries: Record<string, FindQuery>;
  setQuery: (projectId: string, query: FindQuery) => void;
  landing: FindLanding | null;
  /** How many scripts have been loaded; loading one again counts. */
  loads: number;
  setLanding: (landing: FindLanding | null) => void;
  /** A script has loaded. Another one than the hit's means that opening it was called off. */
  scriptLoaded: (scriptId: string) => void;
}

export const useProjectFindStore = create<ProjectFindState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  queries: {},
  setQuery: (projectId, query) => set((s) => ({ queries: { ...s.queries, [projectId]: query } })),
  landing: null,
  loads: 0,
  setLanding: (landing) => set({ landing }),
  scriptLoaded: (scriptId) => set((s) => ({
    loads: s.loads + 1,
    landing: s.landing?.scriptId === scriptId ? { ...s.landing, ready: true } : null,
  })),
}));
