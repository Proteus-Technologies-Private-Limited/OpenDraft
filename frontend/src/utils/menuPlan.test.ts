import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MenuItem, MenuSection } from '../components/MenuBar';
import { arrangeMenus, LINE, MENU_IDS, MENU_PLAN, plannedIds, SAME_COMMAND, TAKEN_APART, tidy, type PlanEntry } from './menuPlan';

const source = readFileSync(new URL('../components/MenuBar.tsx', import.meta.url), 'utf8');
const names = Object.fromEntries(MENU_IDS.map((id) => [id, id])) as Record<typeof MENU_IDS[number], string>;
const arrange = (sections: MenuSection[]) => arrangeMenus(sections, names, (key) => key);
const item = (id: string, children?: MenuItem[]): MenuItem => ({ id, label: id, ...(children ? { children } : { action: () => {} }) });
const leaves = (items: MenuItem[]): string[] => items.flatMap((i) =>
  i.separator || i.heading ? [] : i.children ? leaves(i.children) : [i.id ?? i.label]);

describe('the 3.0 menu plan', () => {
  it('names only commands MenuBar defines', () => {
    const defined = new Set([...source.matchAll(/\bid: '([\w.]+)'/g)].map((m) => m[1]));
    expect(plannedIds().filter((id) => !defined.has(id))).toEqual([]);
  });

  it('puts each command in one place', () => {
    const ids = plannedIds();
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });

  it('places every row MenuBar gives a menu of its own', () => {
    // The rows of each menu, and of the submenus the plan spreads out, sit at known depths.
    const start = source.indexOf('const definedMenus');
    const block = source.slice(source.indexOf('const fileMenu'), source.indexOf('\n  ];', start));
    const top: string[] = [];
    let inside: string | null = null;
    for (const line of block.split('\n')) {
      const depth = line.length - line.trimStart().length;
      const id = /\bid: '([\w.]+)'/.exec(line)?.[1];
      if (inside && depth <= 8 && !/^\s*(\{|\}|\]|icon|id|label)/.test(line)) inside = null;
      if (!id || !id.includes('.')) continue;
      if (depth <= 10) { top.push(id); inside = TAKEN_APART.has(id) ? id : null; }
      else if (inside && depth <= 14) top.push(id);
    }
    // Versions is a submenu only some scripts have, so its rows sit one step shallower.
    const inVersions = ['file.checkIn', 'file.versionHistory', 'file.drafts', 'file.readerCopies', 'file.compareWithVersion', 'file.compareWithFile'];
    const planned = new Set([...plannedIds(), ...TAKEN_APART, ...Object.keys(SAME_COMMAND), ...inVersions]);
    expect(top.length).toBeGreaterThan(90);
    expect([...new Set(top)].filter((id) => !planned.has(id))).toEqual([]);
  });
});

describe('arrangeMenus', () => {
  it('loses nothing, planned or not', () => {
    const sections: MenuSection[] = [
      { id: 'File', label: 'File', items: [item('file.save'), item('file.somethingNew')] },
      { id: 'View', label: 'View', items: [item('view.panels', [item('view.navigator'), item('view.notesPanel'), { label: 'No id', action: () => {} }])] },
      { id: 'Tools', label: 'Tools', items: [
        item('tools.storyBible'), { separator: true, label: '' }, item('tools.systemSettings'),
        item('tools.production', [item('tools.revisionMode'), item('tools.brandNew'), item('tools.lockElementNumbers')]),
        item('tools.anotherNew'),
      ] },
    ];
    const menus = arrange(sections);
    expect(menus.flatMap((m) => leaves(m.items)).sort()).toEqual(sections.flatMap((s) => leaves(s.items)).sort());
    const of = (id: string) => leaves(menus.find((m) => m.id === id)!.items);
    expect(of('File')).toEqual(['file.save', 'tools.systemSettings', 'file.somethingNew']);
    expect(of('View')).toEqual(['view.navigator', 'view.notesPanel', 'No id']);
    expect(of('Story')).toEqual(['tools.storyBible', 'tools.anotherNew']);
    expect(of('Production')).toEqual(['tools.revisionMode', 'tools.lockElementNumbers', 'tools.brandNew']);
  });

  it('lists a command that was in two menus once', () => {
    const menus = arrange([
      { id: 'File', label: 'File', items: [item('file.manageProjects')] },
      { id: 'Tools', label: 'Tools', items: [item('tools.manageProjects')] },
    ]);
    expect(menus.flatMap((m) => leaves(m.items))).toEqual(['file.manageProjects']);
  });

  it('keeps the duplicate when the one it repeats is not there', () => {
    const menus = arrange([{ id: 'Tools', label: 'Tools', items: [item('tools.manageProjects')] }]);
    expect(menus.flatMap((m) => leaves(m.items))).toEqual(['tools.manageProjects']);
  });

  it('closes up the gaps of what does not apply', () => {
    const sep: MenuItem = { separator: true, label: '' };
    const heading: MenuItem = { heading: true, label: 'Reports' };
    expect(tidy([sep, item('a'), sep, sep, item('b'), sep, heading, sep, item('c'), sep, heading]).map((i) => (i.separator ? LINE : i.id)))
      .toEqual(['a', LINE, 'b', LINE, 'c']);
  });

  it('has no line beside a line in the plan itself', () => {
    const check = (entries: PlanEntry[]) => {
      expect(entries.filter((e, i) => e === LINE && (i === 0 || i === entries.length - 1 || entries[i - 1] === LINE))).toEqual([]);
      for (const e of entries) if (typeof e === 'object' && 'menu' in e) check(e.items);
    };
    for (const id of MENU_IDS) check(MENU_PLAN[id]);
  });
});
