import { create } from 'zustand';

/** Whether Tools → Thesaurus… is open; the script's context menu opens it too. */
export const useThesaurusStore = create<{ open: boolean; setOpen: (open: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));
