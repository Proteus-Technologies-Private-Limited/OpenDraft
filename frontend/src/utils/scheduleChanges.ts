/**
 * What a new draft changes for the shoot: the scenes, cast, tagged items and
 * shoot days affected, for Tools → Shooting Schedule → What Changed. The older
 * side is the script the schedule was made from (utils/scheduleBaseline), a
 * checkpoint or another draft; the newer is the script now, or a new draft
 * from another script or a file.
 *
 * The days are always the schedule's as it stands: a cut scene still on a day
 * is shown there until it is taken off, and a new one is on no day. Scenes of
 * the project's other episodes count towards a day's people and pages but are
 * not compared; the schedule keeps those up to date itself.
 */
import type { ReportTable } from '../plugins/registry';
import type { TagCategory } from '../stores/editorStore';
import { i18next, t } from '../i18n';
import { pairScenes, type ScenePair, type SceneSnapshot, type SnapshotItem } from './scheduleBaseline';
import { SCENE_DETAILS_ATTR } from './sceneDetails';
import { sceneSnapshots } from './sceneSnapshots';
import { formatEighths, plural, shootDayTitle, type ReportInput } from './scriptReports';
import { calendarDays, type ScheduledDay } from './shootingSchedule';
import { builtInCategoryName } from './tagCategoryName';

export type ChangeKind = 'new' | 'cut' | 'omitted' | 'restored' | 'changed' | 'wording';

/** What was put in and what was taken out. */
interface InOut<T = string> { added: T[]; dropped: T[] }

export interface SceneChange {
  kind: ChangeKind;
  number: string;
  /** The scene's own number before, when it has another now. */
  oldNumber: string;
  heading: string;
  /** The heading before, when it is another now. */
  oldHeading: string;
  /** Typed again in the script, so its strip no longer finds it: it has to be put on its day again. */
  lost: boolean;
  day: ScheduledDay | null;
  /** Page eighths; 0 on the side it is not shot in. */
  before: number;
  after: number;
  cast: InOut;
  items: InOut<SnapshotItem>;
}

export interface DayChange {
  day: ScheduledDay;
  /** The numbers of its scenes that changed. */
  scenes: string[];
  before: number;
  after: number;
  cast: InOut;
  items: InOut<SnapshotItem>;
}

/** Who, or what, is in other scenes than before. */
export interface Moved {
  scenes: InOut;
  days: InOut<ScheduledDay>;
}
export interface CastChange extends Moved {
  name: string;
  /** Shoot days worked. Two units on one date are one day. */
  before: number;
  after: number;
}
export interface ItemChange extends Moved { item: SnapshotItem }

export interface ScheduleChanges {
  scenes: SceneChange[];
  days: DayChange[];
  cast: CastChange[];
  items: ItemChange[];
}

const spaced = (text: string) => text.replace(/\s+/g, ' ').trim().toUpperCase();

export function scheduleChanges(
  older: readonly SceneSnapshot[], newer: readonly SceneSnapshot[], days: readonly ScheduledDay[], categories: readonly TagCategory[],
  { live = false, sinceScheduled = false }: {
    /** The newer side is the script the schedule is in, whose scenes its strips have to find. */
    live?: boolean;
    /** The older side is the schedule's own record: only what is on a day was scheduled, so of the rest only new scenes count. */
    sinceScheduled?: boolean;
  } = {},
): ScheduleChanges {
  const names = new Map(categories.map((c) => [c.id, c.name]));
  // By the category's name today, so renaming one, or adding the same one to another script, changes nothing.
  const itemKey = (i: SnapshotItem) => `${(names.get(i.categoryId) ?? i.category).trim().toLowerCase()}\u0000${i.item.toUpperCase()}`;
  function inOut<T>(before: readonly T[], after: readonly T[], key: (x: T) => string): InOut<T> {
    const olds = new Set(before.map(key));
    const news = new Set(after.map(key));
    const once = (list: readonly T[], other: ReadonlySet<string>) =>
      [...new Map(list.filter((x) => !other.has(key(x))).map((x) => [key(x), x])).values()];
    return { added: once(after, olds), dropped: once(before, news) };
  }
  const name = (s: string) => s;
  const sameNames = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

  const dayOf = new Map<string, ScheduledDay>();
  for (const d of days) for (const id of d.day.sceneIds) dayOf.set(id, d);
  const own = pairScenes(older, newer).map((pair) => {
    const { before, after } = pair;
    const day = (before?.uid && dayOf.get(before.uid)) || (after?.uid && dayOf.get(after.uid)) || null;
    // An omitted scene keeps its number, but there is nothing in it to shoot.
    const shot = (s: SceneSnapshot | undefined) => (s && !s.omitted ? s : undefined);
    const is = shot(after);
    let was = shot(before);
    // The same words measure an eighth more or less by where they fall on the page, or on other paper: no longer a scene.
    if (was && is && was.lines === is.lines && sameNames(was.cast, is.cast)) was = { ...was, eighths: is.eighths };
    return { pair, day, was, is, number: (after ?? before)!.number };
  }).filter(({ day, was }) => !sinceScheduled || !!day || !was);

  const kindOf = ({ before, after }: ScenePair, change: Omit<SceneChange, 'kind'>): ChangeKind | null => {
    if (!before || before.omitted) return !after || after.omitted ? null : before ? 'restored' : 'new';
    if (!after) return 'cut';
    if (after.omitted) return 'omitted';
    const { cast, items } = change;
    if (change.lost || change.oldHeading || change.oldNumber || change.before !== change.after
      || cast.added.length || cast.dropped.length || items.added.length || items.dropped.length) return 'changed';
    return before.lines !== after.lines ? 'wording' : null;
  };
  const scenes = own.flatMap(({ pair, day, was, is, number }): SceneChange[] => {
    const change = {
      number, day, heading: (pair.after ?? pair.before)!.heading,
      oldNumber: was?.numbered && is?.numbered && was.number !== is.number ? was.number : '',
      oldHeading: was && is && spaced(was.heading) !== spaced(is.heading) ? was.heading : '',
      lost: live && !!day && !!is && !(is.uid && dayOf.has(is.uid)),
      before: was?.eighths ?? 0, after: is?.eighths ?? 0,
      cast: inOut(was?.cast ?? [], is?.cast ?? [], name), items: inOut(was?.items ?? [], is?.items ?? [], itemKey),
    };
    const kind = kindOf(pair, change);
    return kind ? [{ kind, ...change }] : [];
  });
  // In shooting order, with what is on no day last.
  const order = (c: { day: ScheduledDay | null }) => (c.day ? days.indexOf(c.day) : days.length);
  scenes.sort((a, b) => order(a) - order(b));

  const changedDays = days.flatMap((day): DayChange[] => {
    const changed = scenes.filter((s) => s.day === day);
    if (!changed.length) return [];
    const mine = own.filter((o) => o.day === day);
    const others = Object.values(day.day.episodeScenes ?? {}).filter((s) => !s.gone && !s.omitted);
    const total = (list: ReadonlyArray<{ eighths: number } | undefined>) => list.reduce((n, s) => n + (s?.eighths ?? 0), 0);
    const guests = others.flatMap((s) => s.cast);
    return [{
      day, scenes: changed.map((c) => c.number),
      before: total([...mine.map((o) => o.was), ...others]), after: total([...mine.map((o) => o.is), ...others]),
      cast: inOut([...guests, ...mine.flatMap((o) => o.was?.cast ?? [])], [...guests, ...mine.flatMap((o) => o.is?.cast ?? [])], name),
      items: inOut(mine.flatMap((o) => o.was?.items ?? []), mine.flatMap((o) => o.is?.items ?? []), itemKey),
    }];
  });

  /** The days other episodes' scenes already need each character for. */
  const guestDays = (who: string) => days.filter((d) => Object.values(d.day.episodeScenes ?? {}).some((s) => !s.gone && !s.omitted && s.cast.includes(who)));
  /** Where something is before and after, by whether a scene has it. */
  const movedBy = (has: (s: SceneSnapshot) => boolean, also: ScheduledDay[] = []) => {
    const olds = own.filter((o) => o.was && has(o.was));
    const news = own.filter((o) => o.is && has(o.is));
    const onDays = (list: typeof own) => days.filter((d) => also.includes(d) || list.some((o) => o.day === d));
    const added = news.filter((o) => !olds.includes(o)).map((o) => o.number);
    const dropped = olds.filter((o) => !news.includes(o)).map((o) => o.number);
    const [before, after] = [onDays(olds), onDays(news)];
    return { scenes: { added, dropped }, days: inOut(before, after, (d) => d.day.id), before, after };
  };
  const dates = calendarDays(days);
  const worked = (on: ScheduledDay[]) => dates.filter((group) => group.some((d) => on.includes(d))).length;

  const people = [...new Set(scenes.flatMap((s) => [...s.cast.added, ...s.cast.dropped]))].sort((a, b) => a.localeCompare(b));
  const cast = people.map((who): CastChange => {
    const { before, after, ...moved } = movedBy((s) => s.cast.includes(who), guestDays(who));
    return { name: who, ...moved, before: worked(before), after: worked(after) };
  });
  const things = new Map(scenes.flatMap((s) => [...s.items.added, ...s.items.dropped]).map((i) => [itemKey(i), i]));
  const items = [...things].sort(([a], [b]) => a.localeCompare(b)).map(([key, item]): ItemChange => {
    const moved = movedBy((s) => s.items.some((i) => itemKey(i) === key));
    return { item, scenes: moved.scenes, days: moved.days };
  });
  return { scenes, days: changedDays, cast, items };
}

// ── The two sides ───────────────────────────────────────────────────────────

/**
 * This script against a new draft of it. A draft from another app carries no
 * tags or scene details; what it cannot say is left out of both sides, so it
 * does not read as cut, and `partial` says so.
 */
export function againstNewDraft(mine: ReportInput, draft: ReportInput): { older: SceneSnapshot[]; newer: SceneSnapshot[]; partial: boolean } {
  const noTags = draft.tags.length === 0 && mine.tags.length > 0;
  const hasDetails = (input: ReportInput) => (input.doc.content ?? []).some((n) => n.attrs?.[SCENE_DETAILS_ATTR]);
  const noDetails = !hasDetails(draft) && hasDetails(mine);
  const withoutDetails = (input: ReportInput): ReportInput => ({
    ...input,
    doc: {
      ...input.doc,
      content: (input.doc.content ?? []).map((n) => (n.attrs?.[SCENE_DETAILS_ATTR] ? { ...n, attrs: { ...n.attrs, [SCENE_DETAILS_ATTR]: null } } : n)),
    },
  });
  const older = { ...(noDetails ? withoutDetails(mine) : mine), ...(noTags ? { tags: [] } : {}) };
  // Who is in a scene without a line is found by the names in the profiles.
  const newer = { ...draft, ...(draft.characterProfiles.length ? {} : { characterProfiles: mine.characterProfiles }) };
  return { older: sceneSnapshots(older), newer: sceneSnapshots(newer), partial: noTags || noDetails };
}

// ── Tables ──────────────────────────────────────────────────────────────────

export const CHANGE_PARTS = ['days', 'scenes', 'cast', 'items'] as const;
export type ChangePart = typeof CHANGE_PARTS[number];

const dayName = (d: ScheduledDay) => [shootDayTitle(d), d.day.date].filter(Boolean).join(' · ');
const pages = (eighths: number) => (eighths ? formatEighths(eighths) : '');

function whatChanged(c: SceneChange): string {
  const details = [
    c.oldHeading && t('tools:scheduleChanges.wasHeading', { heading: c.oldHeading }),
    c.oldNumber && t('tools:scheduleChanges.wasNumber', { number: c.oldNumber }),
    c.lost && t('tools:scheduleChanges.lost'),
  ].filter(Boolean);
  if (details.length) return details.join(' ');
  switch (c.kind) {
    case 'new': return t('tools:scheduleChanges.kind.new');
    case 'cut': return t('tools:scheduleChanges.kind.cut');
    case 'omitted': return t('tools:scheduleChanges.kind.omitted');
    case 'restored': return t('tools:scheduleChanges.kind.restored');
    case 'wording': return t('tools:scheduleChanges.kind.wording');
    default: return t('tools:scheduleChanges.kind.changed');
  }
}

/** The changes as tables, by part. */
export function changeTables(changes: ScheduleChanges, categories: readonly TagCategory[]): Record<ChangePart, ReportTable> {
  const known = new Map(categories.map((c) => [c.id, c]));
  const story = i18next.getFixedT(null, ['story', 'common']) as unknown as Parameters<typeof builtInCategoryName>[0];
  const category = (i: SnapshotItem) => {
    const c = known.get(i.categoryId);
    return c ? builtInCategoryName(story, c) : i.category;
  };
  const itemList = (items: SnapshotItem[]) => items.map((i) => `${i.item} (${category(i)})`).join(', ');
  const dayList = (days: ScheduledDay[]) => days.map(dayName).join(', ');
  const column = {
    day: t('messages:reports.departments.columns.shootDay'), scene: t('messages:reports.schedule.columns.scene'),
    before: t('tools:scheduleChanges.columns.pagesBefore'), after: t('tools:scheduleChanges.columns.pagesNow'),
    castIn: t('tools:scheduleChanges.columns.castIn'), castOut: t('tools:scheduleChanges.columns.castOut'),
    itemsIn: t('tools:scheduleChanges.columns.itemsIn'), itemsOut: t('tools:scheduleChanges.columns.itemsOut'),
    scenesIn: t('tools:scheduleChanges.columns.scenesIn'), scenesOut: t('tools:scheduleChanges.columns.scenesOut'),
    daysIn: t('tools:scheduleChanges.columns.daysIn'), daysOut: t('tools:scheduleChanges.columns.daysOut'),
  };
  return {
    days: {
      title: t('tools:scheduleChanges.parts.days'),
      columns: [column.day, t('tools:scheduleChanges.columns.scenesChanged'), column.before, column.after, column.castIn, column.castOut, column.itemsIn, column.itemsOut],
      rows: changes.days.map((d) => [
        dayName(d.day), d.scenes.join(', '), pages(d.before), pages(d.after),
        d.cast.added.join(', '), d.cast.dropped.join(', '), itemList(d.items.added), itemList(d.items.dropped),
      ]),
    },
    scenes: {
      title: t('tools:scheduleChanges.parts.scenes'),
      columns: [
        column.day, column.scene, t('tools:scheduleChanges.columns.heading'), t('tools:scheduleChanges.columns.change'),
        column.before, column.after, column.castIn, column.castOut, column.itemsIn, column.itemsOut,
      ],
      rows: changes.scenes.map((s) => [
        s.day ? dayName(s.day) : t('messages:reports.schedule.unscheduled'), s.number, s.heading, whatChanged(s), pages(s.before), pages(s.after),
        s.cast.added.join(', '), s.cast.dropped.join(', '), itemList(s.items.added), itemList(s.items.dropped),
      ]),
    },
    cast: {
      title: t('tools:scheduleChanges.parts.cast'),
      columns: [
        t('messages:reports.cast.columns.character'), column.scenesIn, column.scenesOut, column.daysIn, column.daysOut,
        t('tools:scheduleChanges.columns.daysBefore'), t('tools:scheduleChanges.columns.daysNow'),
      ],
      rows: changes.cast.map((c) => [
        c.name, c.scenes.added.join(', '), c.scenes.dropped.join(', '), dayList(c.days.added), dayList(c.days.dropped), c.before, c.after,
      ]),
    },
    items: {
      title: t('tools:scheduleChanges.parts.items'),
      columns: [
        t('messages:reports.breakdown.columns.category'), t('messages:reports.breakdown.columns.item'),
        column.scenesIn, column.scenesOut, column.daysIn, column.daysOut,
      ],
      rows: changes.items.map((i) => [
        category(i.item), i.item.item, i.scenes.added.join(', '), i.scenes.dropped.join(', '), dayList(i.days.added), dayList(i.days.dropped),
      ]),
    },
  };
}

/** "3 scenes · 1 shoot day · …": how much changed, or "" when nothing did. */
export function changeSummary({ scenes, days, cast, items }: ScheduleChanges): string {
  if (!scenes.length) return '';
  return [
    plural(scenes.length, 'scene'), days.length ? plural(days.length, 'shootDay') : '',
    cast.length ? plural(cast.length, 'castMember') : '', items.length ? plural(items.length, 'taggedItem') : '',
  ].filter(Boolean).join(' · ');
}
