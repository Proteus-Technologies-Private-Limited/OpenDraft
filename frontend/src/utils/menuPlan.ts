/**
 * Where every menu command goes in 3.0.
 *
 * MenuBar.tsx still defines each command where it always has: its name, its
 * action, and when it can run. This file only says which menu shows it and in
 * what order, so a fix to a command never has to know about the arrangement.
 *
 * Nothing can be lost here. A command the plan does not mention goes to the
 * end of the menu it would have been in, and menuPlan.test.ts names any that
 * MenuBar defines and the plan forgot.
 */
import type { MenuItem, MenuSection } from '../components/MenuBar';

/** The menus of 3.0's bar, in order. Help is drawn by MenuBar, at the end. */
// i18n-ignore: ids, never shown
export const MENU_IDS = ['File', 'Edit', 'Format', 'View', 'Story', 'Production'] as const;
export type MenuId = typeof MENU_IDS[number];

/** A title for a group of rows, or for a submenu the plan makes. */
export type PlanLabel = 'sidePanel' | 'elementNumbers' | 'checkAndReport';

export type PlanEntry =
  | string
  | { menu: string; label: PlanLabel; items: PlanEntry[] }
  | { heading: PlanLabel };

/** A line between groups of rows. */
export const LINE = '-';

export const MENU_PLAN: Record<MenuId, PlanEntry[]> = {
  File: [
    'file.newScript', 'file.newWindow', 'file.openScript', 'file.openFile', 'file.openFolderAsProject', 'file.import', LINE,
    'file.save', 'file.saveAs', 'file.saveToFileAs', 'file.closeScript', 'file.deleteScript', LINE,
    'file.export', 'file.versions', 'file.recoverOriginalFile', 'file.backups', 'tools.collaboration', LINE,
    'file.manageProjects', 'file.pageSetup', 'file.print', 'file.printSelectedPages', LINE,
    'tools.systemSettings',
  ],
  Edit: [
    'edit.undo', 'edit.redo', LINE,
    'edit.cut', 'edit.copy', 'edit.paste', 'edit.pasteWithoutFormatting', 'edit.pasteAsFountain', 'edit.selectAll', LINE,
    'edit.findReplace', 'edit.findInEveryScript', 'edit.goToPage', LINE,
    'edit.addBookmark', 'edit.episodeMarkers', 'edit.choiceSettings', 'edit.paragraphHistory', 'edit.alternates', LINE,
    'edit.insertMacro', 'edit.spellingGrammar', 'tools.suggestChanges', 'tools.reviewSuggestions', 'edit.handwriting',
  ],
  Format: [
    'format.element', 'format.style', 'format.alignment', 'format.removeFormattingMenu', 'a11y.menu.textLanguage',
    'format.dualDialogue', 'format.startOnNewPage', LINE,
    'format.avScript', LINE,
    'format.titlePage', 'format.fonts', 'format.moresContinueds', 'format.headerFooter', 'format.footnotesEndnotes', 'format.insertImage', LINE,
    'format.genrePacing', 'format.formattingTemplate', 'format.lineSpacing', 'format.draftStyle', 'format.scriptFormatPreferences',
  ],
  View: [
    'view.script', 'view.indexCards', 'view.beatBoard', 'view.outline', 'view.parallelOutline', 'view.storyMap', 'view.splitScreen', LINE,
    'view.navigator',
    { menu: 'view.sidePanel', label: 'sidePanel', items: [ // i18n-ignore
      'view.notesPanel', 'view.characters', 'view.locations', 'view.sceneDetails', 'view.tags', 'view.dialogueTuner', 'view.suggestions',
    ] },
    'view.layout', LINE,
    'view.highlights', 'view.collapseScenes', 'a11y.menu.whereAmI', LINE,
    'view.focusMode', 'view.theme', 'view.menuToolbar', 'view.zoom',
  ],
  Story: [
    'tools.storyBible', 'tools.characterArcs', 'view.storyTimeline', 'view.visualBoards', 'tools.branchMap', 'tools.ideaInbox', LINE,
    'tools.nameIdeas', 'tools.thesaurus', 'tools.shortenScript', 'tools.houseStyle', 'tools.removeElements', LINE,
    'tools.writingGoalsSprints', 'tools.studyPractice', LINE,
    'tools.tableRead', 'tools.runLines', 'tools.teleprompter', 'tools.assetManager',
  ],
  Production: [
    'tools.revisionMode', 'tools.revisionColor', 'tools.nextRevisionColor', 'tools.showRevisionColors', 'tools.clearRevisionMarks',
    'tools.revisionSettings', 'tools.revisionCoverSheet', LINE,
    'tools.showSceneNumbers', 'tools.lockSceneNumbers', 'tools.letterScenes', 'tools.omitScene', 'tools.lockPages',
    { menu: 'tools.elementNumbers', label: 'elementNumbers', items: [ // i18n-ignore
      'tools.showElementNumbers', 'tools.lockElementNumbers', 'tools.useAutomaticElementNumbers', 'tools.editElementNumber', 'tools.elementNumbering',
    ] }, LINE,
    'tools.shootingSchedule', 'tools.budget', 'tools.storyboard', 'tools.promptBook', 'tools.musicCueSheet', LINE,
    { heading: 'checkAndReport' }, // i18n-ignore
    'scriptHealth.title', 'tools.uploadCheck', 'tools.selfCheck', 'tools.scriptStatistics', 'tools.timingReport', 'tools.reports',
  ],
};

/** Submenus of 2.x whose commands the plan spreads out: looked inside, not placed whole. */
export const TAKEN_APART: ReadonlySet<string> = new Set(['view.panels', 'tools.analytics', 'tools.production']);

/** Commands listed twice in 2.x, and the one that stays. */
export const SAME_COMMAND: Readonly<Record<string, string>> = { 'tools.manageProjects': 'file.manageProjects' };

/** Where a command of a 2.x menu goes when the plan does not say. */
// i18n-ignore: ids, never shown
const FALLBACK: Record<string, MenuId> = { File: 'File', Edit: 'Edit', Format: 'Format', View: 'View', Tools: 'Story', Production: 'Production' };

const placeIn = (sectionId: string, parentId: string | undefined): MenuId =>
  (parentId === 'tools.analytics' || parentId === 'tools.production' ? 'Production' : FALLBACK[sectionId] ?? 'Story');

/** No line first, last or twice in a row; no title with nothing under it. */
export function tidy(items: MenuItem[]): MenuItem[] {
  const out: MenuItem[] = [];
  for (const item of items) {
    if (item.separator && (out.length === 0 || out[out.length - 1].separator)) continue;
    if (item.separator && out[out.length - 1].heading) { out.pop(); if (out[out.length - 1]?.separator) continue; }
    if (item.heading && out[out.length - 1]?.heading) out.pop();
    out.push(item);
  }
  while (out.length && (out[out.length - 1].separator || out[out.length - 1].heading)) out.pop();
  return out;
}

/**
 * The 3.0 menus, made of the commands `sections` defines.
 *
 * A command that does not apply now (a format's own, a desktop-only one) is
 * simply not in `sections`, and its place closes up.
 */
export function arrangeMenus(
  sections: MenuSection[],
  names: Record<MenuId, string>,
  label: (key: PlanLabel) => string,
  icons: Partial<Record<string, MenuItem['icon']>> = {},
): MenuSection[] {
  const byId = new Map<string, MenuItem>();
  const loose: { item: MenuItem; menu: MenuId }[] = [];
  const index = (items: MenuItem[], sectionId: string, parentId?: string) => {
    for (const item of items) {
      if (item.separator) continue;
      if (item.id && TAKEN_APART.has(item.id)) { index(item.children ?? [], sectionId, item.id); continue; }
      if (item.id && !byId.has(item.id)) byId.set(item.id, item);
      else loose.push({ item, menu: placeIn(sectionId, parentId) });
      if (item.id) home.set(item.id, placeIn(sectionId, parentId));
    }
  };
  const home = new Map<string, MenuId>();
  for (const section of sections) index(section.items, section.id);
  for (const [repeat, kept] of Object.entries(SAME_COMMAND)) if (byId.has(kept)) byId.delete(repeat);

  const placed = new Set<string>();
  const build = (entries: PlanEntry[]): MenuItem[] => tidy(entries.flatMap((entry): MenuItem[] => {
    if (entry === LINE) return [{ separator: true, label: '' }];
    if (typeof entry === 'string') {
      const item = byId.get(entry);
      if (!item || placed.has(entry)) return [];
      placed.add(entry);
      return [item];
    }
    if ('heading' in entry) return [{ heading: true, label: label(entry.heading) }];
    const children = build(entry.items);
    return children.length ? [{ id: entry.menu, label: label(entry.label), icon: icons[entry.menu], children }] : [];
  }));
  const menus = MENU_IDS.map((id) => ({ id: id as string, label: names[id], items: build(MENU_PLAN[id]) }));

  for (const [id, item] of byId) if (!placed.has(id)) loose.push({ item, menu: home.get(id) ?? 'Story' });
  for (const { item, menu } of loose) menus.find((m) => m.id === menu)!.items.push(item);
  return menus;
}

/** Every id the plan places, its own submenus left out. */
export function plannedIds(): string[] {
  const out: string[] = [];
  const walk = (entries: PlanEntry[]) => entries.forEach((entry) => {
    if (typeof entry === 'string') { if (entry !== LINE) out.push(entry); }
    else if ('menu' in entry) walk(entry.items);
  });
  for (const id of MENU_IDS) walk(MENU_PLAN[id]);
  return out;
}
