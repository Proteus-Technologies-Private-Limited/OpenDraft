import { describe, expect, it, vi } from 'vitest';
import type { MenuItem } from '../components/MenuBar';
import { collectCommands, searchCommands, withFormerPaths } from './commandPalette';

const run = () => {};
const align: MenuItem = {
  label: 'Alignment', children: [{ label: 'Align Left', action: run }, { label: 'Align Right', action: run }],
};
const sections = [
  { id: 'File', label: 'File', items: [
    { label: 'Save Script', action: run, shortcut: '⌘S' },
    { label: '', separator: true },
    { label: 'Export', children: [{ label: 'PDF', children: [{ label: 'PDF…', action: run }] }] },
    { label: 'Delete Script…', action: run, disabled: true },
  ] },
  { id: 'Format', label: 'Format', items: [
    align,
    { label: 'Columns', children: [{ label: 'Video', children: [{ label: 'Narrower', action: run }] }, { label: 'Audio', children: [{ label: 'Narrower', action: run }] }] },
    { label: '✓ Track Changes', checked: true, action: run },
    { label: 'Título de página', action: run },
    { label: 'No macros yet' },
  ] },
  { id: 'Help', label: 'Help', items: [{ label: 'Find a command…', action: run, hideInPalette: true }] },
];
const commands = collectCommands(sections);
const found = (query: string) => searchCommands(commands, query).map((c) => c.label);

describe('collectCommands', () => {
  it('lists every item that does something, with the menus that lead to it', () => {
    expect(commands.map((c) => [...c.path, c.label].join('/'))).toEqual([
      'File/Save Script', 'File/Export/PDF/PDF…', 'File/Delete Script…',
      'Format/Alignment/Align Left', 'Format/Alignment/Align Right',
      'Format/Columns/Video/Narrower', 'Format/Columns/Audio/Narrower',
      'Format/Track Changes', 'Format/Título de página',
    ]);
    expect(new Set(commands.map((c) => c.id)).size).toBe(commands.length);
  });

  it('runs the menu item itself', () => {
    const action = vi.fn();
    collectCommands([{ id: 'Tools', label: 'Tools', items: [{ label: 'Go', action }] }])[0].item.action?.();
    expect(action).toHaveBeenCalledOnce();
  });
});

describe('withFormerPaths', () => {
  const moved: MenuItem = { label: 'Reports…', action: run };
  const now = collectCommands([{ id: 'Production', label: 'Production', items: [moved, { label: 'Toolset', action: run }] }]);
  const before = collectCommands([{ id: 'Tools', label: 'Tools', items: [{ label: 'Analytics', children: [moved] }] }]);
  const all = withFormerPaths(now, before);

  it('finds a command by the menu it used to be in, after those named so', () => {
    expect(searchCommands(all, 'tool').map((c) => c.label)).toEqual(['Toolset', 'Reports…']);
    expect(searchCommands(all, 'analytics reports').map((c) => c.label)).toEqual(['Reports…']);
  });

  it('still shows where it is now', () => {
    expect(searchCommands(all, 'analytics')[0].path).toEqual(['Production']);
    expect(searchCommands(now, 'analytics')).toEqual([]);
  });
});

describe('searchCommands', () => {
  it('shows everything in menu order with no query, commands that cannot run last', () => {
    expect(found('  ')).toEqual([
      'Save Script', 'PDF…', 'Align Left', 'Align Right', 'Narrower', 'Narrower', 'Track Changes', 'Título de página', 'Delete Script…',
    ]);
  });

  it('puts names that start with the query first, then words, then the rest', () => {
    const ranked = collectCommands([{ id: 'T', label: 'Tools', items: ['Resave', 'Auto Save', 'Save As', 'Save'].map((label) => ({ label, action: run })) }]);
    expect(searchCommands(ranked, 'save').map((c) => c.label)).toEqual(['Save', 'Save As', 'Auto Save', 'Resave']);
  });

  it('takes words in any order, from the name or its menus', () => {
    expect(found('right align')).toEqual(['Align Right']);
    expect(searchCommands(commands, 'audio narrower').map((c) => c.path[2])).toEqual(['Audio']);
    expect(found('export')).toEqual(['PDF…']);
  });

  it('ignores case and Latin accents', () => {
    expect(found('titulo PAGINA')).toEqual(['Título de página']);
  });

  it('still finds a command that cannot run now', () => {
    expect(found('delete')).toEqual(['Delete Script…']);
  });

  it('finds nothing when a word is nowhere', () => {
    expect(found('save zzz')).toEqual([]);
  });
});
