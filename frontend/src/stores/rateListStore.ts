/**
 * The writer's rate list (utils/rateList). It is theirs and not a script's, so
 * it stays on this device, for the budget of every script; only the rates used
 * on a line go into the script.
 */
import { create } from 'zustand';
import { normalizeRates, type RateItem } from '../utils/rateList';

const KEY = 'opendraft:rateList';

function load(): RateItem[] {
  try {
    return normalizeRates(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
  } catch {
    return [];
  }
}

export const useRateListStore = create<{
  rates: RateItem[];
  /** Throws, and keeps the list as it was, when the device has no room for it. */
  setRates: (rates: RateItem[]) => void;
}>((set) => ({
  rates: load(),
  setRates: (rates) => {
    localStorage.setItem(KEY, JSON.stringify(rates));
    set({ rates });
  },
}));
