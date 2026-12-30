/**
 * The Season Board: a season planned as a grid, its episodes against its
 * storylines, with what happens where they meet and the stage each episode has
 * reached. It belongs to the project (`properties.season_board`), so a season
 * can be planned before any script exists.
 *
 * It is kept as one flat list of records, and each cell of the grid is a record
 * of its own, because a project's lists sync record by record
 * (services/deviceProjectExtras): two cells filled in on two devices are both
 * kept, even in the same episode. Storylines and episodes read in list order.
 */
import type { ProjectProperties, ScriptMeta } from '../services/api';
import type { ReportTable } from '../plugins/registry';
import { t } from '../i18n';
import { PLOTLINE_COLORS } from './plotlines';
import { uuid } from './uuid';

/** From the writers' room to the finished episode. */
export const SEASON_STAGES = ['story', 'outline', 'script', 'prep', 'shooting', 'editing', 'finished'] as const;
export type SeasonStage = (typeof SEASON_STAGES)[number];

export interface SeasonStoryline {
  id: string;
  kind: 'storyline';
  name: string;
  color: string;
}

export interface SeasonEpisode {
  id: string;
  kind: 'episode';
  /** '' for an episode that goes by its script's title, or by its number. */
  title: string;
  stage: SeasonStage;
  /** The project's script for it; '' until there is one. */
  script_id: string;
}

/** What happens to a storyline in an episode. Its id is made of theirs (`beatId`). */
export interface SeasonBeat {
  id: string;
  kind: 'beat';
  text: string;
}

export type SeasonItem = SeasonStoryline | SeasonEpisode | SeasonBeat;
export type SeasonEdit = (items: SeasonItem[]) => SeasonItem[];
type Scripts = readonly Pick<ScriptMeta, 'id' | 'title'>[];

/** The most episodes a board is set up with. */
export const MAX_EPISODES = 60;

export const beatId = (episodeId: string, storylineId: string) => `${episodeId}:${storylineId}`;

export interface Season {
  storylines: SeasonStoryline[];
  episodes: SeasonEpisode[];
  /** What happens to the storyline in the episode; '' when nothing does. */
  beat: (episodeId: string, storylineId: string) => string;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** The board as stored, anything malformed left out. */
export function readSeason(items: unknown): Season {
  const storylines: SeasonStoryline[] = [];
  const episodes: SeasonEpisode[] = [];
  const beats = new Map<string, string>();
  for (const raw of Array.isArray(items) ? items : []) {
    const item = raw as Record<string, unknown> | null;
    if (!item || typeof item.id !== 'string' || !item.id) continue;
    const { id } = item;
    if (item.kind === 'storyline') {
      storylines.push({ id, kind: 'storyline', name: text(item.name), color: text(item.color) || PLOTLINE_COLORS[0] });
    } else if (item.kind === 'episode') {
      const stage = SEASON_STAGES.find((s) => s === item.stage) ?? 'story';
      episodes.push({ id, kind: 'episode', title: text(item.title), stage, script_id: text(item.script_id) });
    } else if (item.kind === 'beat') {
      beats.set(id, text(item.text));
    }
  }
  return { storylines, episodes, beat: (episodeId, storylineId) => beats.get(beatId(episodeId, storylineId)) ?? '' };
}

/** What an episode is called: its own title, its script's, or its number. */
export function episodeName(episode: SeasonEpisode, index: number, scripts: Scripts): string {
  return episode.title.trim() || scripts.find((s) => s.id === episode.script_id)?.title.trim()
    || t('projects:season.episodeNumber', { number: index + 1 });
}

export const storylineName = (storyline: SeasonStoryline): string => storyline.name.trim() || t('projects:season.storyline');

/** How many of the episodes a storyline is in. */
export const episodesWith = (season: Season, storylineId: string): number =>
  season.episodes.filter((e) => season.beat(e.id, storylineId).trim()).length;

/** Put records after the last of their kind, so that both kinds stay together in the list. */
function append(items: SeasonItem[], added: SeasonItem): SeasonItem[] {
  const last = items.map((i) => i.kind).lastIndexOf(added.kind);
  return last < 0 ? [...items, added] : [...items.slice(0, last + 1), added, ...items.slice(last + 1)];
}

export const newEpisode = (scriptId = ''): SeasonEpisode => ({
  id: uuid(), kind: 'episode', title: '', stage: scriptId ? 'script' : 'story', script_id: scriptId,
});

/** The next of A, B, C… Story, in the next colour. */
export function newStoryline(existing: readonly SeasonStoryline[]): SeasonStoryline {
  const taken = new Set(existing.map((s) => s.name.trim().toLowerCase()));
  const name = Array.from({ length: 26 }, (_, i) => t('projects:season.storylineName', { letter: String.fromCharCode(65 + i) }))
    .find((n) => !taken.has(n.toLowerCase())) ?? '';
  const used = new Set(existing.map((s) => s.color));
  const color = PLOTLINE_COLORS.find((c) => !used.has(c)) ?? PLOTLINE_COLORS[existing.length % PLOTLINE_COLORS.length];
  return { id: uuid(), kind: 'storyline', name, color };
}

/** A first board: three storylines and `count` episodes, the project's scripts being the first of them. */
export function newSeason(count: number, scripts: Scripts): SeasonItem[] {
  const storylines: SeasonStoryline[] = [];
  for (let i = 0; i < 3; i++) storylines.push(newStoryline(storylines));
  const total = Math.max(scripts.length, Math.min(MAX_EPISODES, Math.max(1, Math.round(count) || 1)));
  return [...storylines, ...Array.from({ length: total }, (_, i) => newEpisode(scripts[i]?.id))];
}

/** Set up the board, unless another device has already. */
export const setUpSeason = (first: SeasonItem[]): SeasonEdit => (items) => {
  const { storylines, episodes } = readSeason(items);
  return storylines.length || episodes.length ? items : first;
};

export const addItem = (added: SeasonItem): SeasonEdit => (items) =>
  (items.some((i) => i.id === added.id) ? items : append(items, added));

export const changeItem = (id: string, patch: Partial<Omit<SeasonEpisode, 'id' | 'kind'>> | Partial<Omit<SeasonStoryline, 'id' | 'kind'>>): SeasonEdit =>
  (items) => items.map((i) => (i.id === id ? { ...i, ...patch } as SeasonItem : i));

export const setBeat = (episodeId: string, storylineId: string, value: string): SeasonEdit => (items) => {
  const id = beatId(episodeId, storylineId);
  const kept = value.trim();
  if (!kept) return items.filter((i) => i.id !== id);
  const beat: SeasonBeat = { id, kind: 'beat', text: kept };
  return items.some((i) => i.id === id) ? items.map((i) => (i.id === id ? beat : i)) : [...items, beat];
};

/** Move an episode or a storyline to where another of its kind is. */
export const moveItem = (id: string, toId: string): SeasonEdit => (items) => {
  const from = items.findIndex((i) => i.id === id);
  const to = items.findIndex((i) => i.id === toId);
  if (from < 0 || to < 0) return items;
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};

const isBeatOf = (item: SeasonItem, id: string) =>
  item.kind === 'beat' && (item.id.startsWith(`${id}:`) || item.id.endsWith(`:${id}`));

/** Take out an episode or a storyline, and what happens in it. */
export const removeItem = (id: string): SeasonEdit => (items) => items.filter((i) => i.id !== id && !isBeatOf(i, id));

/** Undo `removeItem`: what it took out of `before` goes back, after whatever it stood after. */
export const restoreItem = (id: string, before: SeasonItem[]): SeasonEdit => (items) => {
  const item = before.find((i) => i.id === id);
  if (!item || items.some((i) => i.id === id)) return items;
  const ahead = before.slice(0, before.indexOf(item)).reverse().find((i) => i.kind === item.kind && items.some((n) => n.id === i.id));
  const first = items.findIndex((i) => i.kind === item.kind);
  const at = ahead ? items.findIndex((i) => i.id === ahead.id) + 1 : first < 0 ? items.length : first;
  const beats = before.filter((i) => isBeatOf(i, id) && !items.some((n) => n.id === i.id));
  return [...items.slice(0, at), item, ...items.slice(at), ...beats];
};

/** The board brought in with a project whose scripts were given new ids. */
export function withSeasonScriptIds(items: readonly SeasonItem[], ids: ReadonlyMap<string, string>): SeasonItem[] {
  return items.map((i) => (i?.kind === 'episode' && i.script_id ? { ...i, script_id: ids.get(i.script_id) ?? '' } : i));
}

/** Project properties to save without touching the board, which may have changed since they were read. */
export function withoutSeasonBoard<P extends Partial<ProjectProperties>>(properties: P): Omit<P, 'season_board'> {
  const rest = { ...properties };
  delete rest.season_board;
  return rest;
}

/** The board as a report: a row for each episode, a column for each storyline. */
export function seasonReport(items: unknown, scripts: Scripts): ReportTable {
  const season = readSeason(items);
  return {
    title: t('projects:season.report'),
    summary: t('projects:season.reportSummary', { episodes: season.episodes.length, storylines: season.storylines.length }),
    columns: [
      t('projects:season.number'), t('projects:seriesReports.columns.episode'), t('projects:season.stageColumn'),
      ...season.storylines.map(storylineName),
    ],
    repeatColumns: 3,
    rows: season.episodes.map((episode, i) => [
      i + 1, episodeName(episode, i, scripts), t(`projects:season.stage.${episode.stage}`),
      ...season.storylines.map((s) => season.beat(episode.id, s.id)),
    ]),
  };
}
