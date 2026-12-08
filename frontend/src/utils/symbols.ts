/**
 * The characters Insert Symbol offers, by group: the ones a script needs
 * that a keyboard makes hard to type.
 */

export type SymbolGroup = 'punctuation' | 'letters' | 'music' | 'currency' | 'math' | 'arrows';

export const SYMBOL_GROUPS: Array<{ id: SymbolGroup; symbols: string[] }> = [
  { id: 'punctuation', symbols: [...'—–…‘’“”«»‹›„‚¡¿•·§¶†‡'] },
  { id: 'letters', symbols: [...'áàâäãåāæçćčéèêëēęíìîïīñńóòôöõøōœßśšúùûüūýÿžźżðþÁÀÂÄÃÅĀÆÇĆČÉÈÊËĒĘÍÌÎÏĪÑŃÓÒÔÖÕØŌŒŚŠÚÙÛÜŪÝŸŽŹŻÐÞ'] },
  { id: 'music', symbols: [...'♪♫♩♬♭♮♯©®™℗°№'] },
  { id: 'currency', symbols: [...'€£¥¢₹₽₩₺₪₫฿₦$'] },
  { id: 'math', symbols: [...'½⅓⅔¼¾⅛×÷±≈≠≤≥∞√π²³′″'] },
  { id: 'arrows', symbols: [...'←→↑↓↔⇒★☆✓✗♥♦♣♠'] },
];

const RECENT_KEY = 'opendraft:recentSymbols';
const RECENT_MAX = 16;

/** The symbols last inserted, most recent first; empty where storage cannot be read. */
export function recentSymbols(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === 'string').slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

/** Remember `symbol` as the most recent; the list returned is the new one. */
export function rememberSymbol(symbol: string): string[] {
  const next = [symbol, ...recentSymbols().filter((s) => s !== symbol)].slice(0, RECENT_MAX);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Not kept where storage is unavailable; the picker works the same.
  }
  return next;
}
