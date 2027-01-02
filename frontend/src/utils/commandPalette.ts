/**
 * The command palette's list ("Find a command" on screen): every command in
 * the menus, flattened, and the search over it. Read off the menus themselves, so a new menu item, an add-on's
 * included, is in the palette without being listed anywhere else.
 */
import type { MenuItem, MenuSection } from '../components/MenuBar';
import { menuSearchText } from './menuKeyboard';

export interface PaletteCommand {
  id: string;
  label: string;
  /** The menus that lead to it, outermost first. */
  path: string[];
  /** The menus it was under before 3.0, which a search finds it by as well. */
  formerPath?: string[];
  item: MenuItem;
}

export function collectCommands(sections: Pick<MenuSection, 'id' | 'label' | 'items'>[]): PaletteCommand[] {
  const out: PaletteCommand[] = [];
  const walk = (items: MenuItem[], path: string[], prefix: string) => items.forEach((item, i) => {
    if (item.separator || item.hideInPalette) return;
    const id = `${prefix}-${i}`;
    const label = item.label.replace(/^✓\s*/, '');
    if (item.children?.length) walk(item.children, [...path, label], id);
    else if (item.action) out.push({ id, label, path, item });
  });
  for (const section of sections) walk(section.items, [section.label], section.id);
  return out;
}

/** `commands`, each knowing where `before`, the menus as they were, had it. */
export function withFormerPaths(commands: PaletteCommand[], before: PaletteCommand[]): PaletteCommand[] {
  const paths = new Map(before.map((command) => [command.item, command.path]));
  return commands.map((command) => ({ ...command, formerPath: paths.get(command.item) }));
}

/** The menu item with this id, wherever the menus keep it. */
export function findMenuItem(sections: Pick<MenuSection, 'items'>[], id: string): MenuItem | undefined {
  const look = (items: MenuItem[]): MenuItem | undefined => {
    for (const item of items) {
      if (item.id === id) return item;
      const inside = item.children && look(item.children);
      if (inside) return inside;
    }
    return undefined;
  };
  return look(sections.flatMap((section) => section.items));
}

const startsWord = (text: string, part: string): boolean => {
  for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + 1)) {
    if (at === 0 || !/[\p{L}\p{M}\p{N}]$/u.test(text.slice(0, at))) return true;
  }
  return false;
};

/** How well a command fits, 0 the best, or null when a word of the query is nowhere in it. */
function rank(command: PaletteCommand, query: string, words: string[]): number | null {
  const label = menuSearchText(command.label);
  const path = menuSearchText(command.path.join(' '));
  if (!words.every((w) => label.includes(w) || path.includes(w))) {
    const former = menuSearchText(command.formerPath?.join(' ') ?? '');
    return former && words.every((w) => label.includes(w) || path.includes(w) || former.includes(w)) ? 5 : null;
  }
  if (label.startsWith(query)) return 0;
  if (startsWord(label, query)) return 1;
  if (words.every((w) => startsWord(label, w))) return 2;
  if (words.every((w) => label.includes(w))) return 3;
  return 4;
}

/**
 * The commands every word of `query` is found in, best first. Words may also
 * come from the menu's name, so "align right" and "column narrower" both work,
 * and from the menu that had the command before 3.0, so "tools" still does.
 * Commands that cannot run now come last rather than going missing. With no
 * query, everything in menu order.
 */
export function searchCommands(commands: PaletteCommand[], query: string): PaletteCommand[] {
  const text = menuSearchText(query).trim().replace(/\s+/g, ' ');
  const words = text.split(' ').filter(Boolean);
  return commands
    .map((command) => ({ command, rank: words.length ? rank(command, text, words) : 0 }))
    .filter((r): r is { command: PaletteCommand; rank: number } => r.rank !== null)
    .sort((a, b) => Number(!!a.command.item.disabled) - Number(!!b.command.item.disabled) || a.rank - b.rank
      // Of the names that hold the query itself, the closest: "Dialogue" before "Dialogue Tuner".
      || (words.length && a.rank < 2 ? a.command.label.length - b.command.label.length : 0))
    .map((r) => r.command);
}
