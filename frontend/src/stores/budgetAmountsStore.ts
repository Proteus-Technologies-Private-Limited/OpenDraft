/**
 * Whether budget amounts are hidden on screen, for working next to someone or
 * sharing a screen. It is about this screen and not the script, so it stays on
 * this device and is never saved in the script or its exports.
 */
import { create } from 'zustand';
import { formatMoney, HIDDEN_AMOUNT } from '../utils/budget';

const KEY = 'opendraft:hideBudgetAmounts';

function load(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export const useBudgetAmountsStore = create<{ hidden: boolean; setHidden: (hidden: boolean) => void }>((set) => ({
  hidden: load(),
  setHidden: (hidden) => {
    set({ hidden });
    try {
      if (hidden) localStorage.setItem(KEY, '1');
      else localStorage.removeItem(KEY);
    } catch { /* it still holds until the app closes */ }
  },
}));

/** Writes an amount in a currency, or covers it while amounts are hidden. */
export function useMoneyText(): (value: number, currency: string) => string {
  const hidden = useBudgetAmountsStore((s) => s.hidden);
  return hidden ? () => HIDDEN_AMOUNT : formatMoney;
}
