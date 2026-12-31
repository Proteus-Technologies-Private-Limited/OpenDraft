/** What the script asks of the branch dialogs (components/ChoiceDialog, BranchesDialog), which the menu bar shows. */
import { create } from 'zustand';

interface BranchesState {
  /** Position of the Choice or Go To being set up, or null. */
  editing: number | null;
  edit: (pos: number | null) => void;
  mapOpen: boolean;
  setMapOpen: (open: boolean) => void;
}

export const useBranchesStore = create<BranchesState>((set) => ({
  editing: null,
  edit: (pos) => set({ editing: pos }),
  mapOpen: false,
  setMapOpen: (open) => set({ mapOpen: open }),
}));
