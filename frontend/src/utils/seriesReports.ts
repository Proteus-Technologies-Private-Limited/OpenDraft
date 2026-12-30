/**
 * Series reports: a project's scripts read together, as episodes of one
 * series — who appears in which episode, which locations recur and for how
 * long, and how long each episode runs.
 *
 * Each episode is read by its own saved settings (utils/scriptTiming,
 * savedTimingOptions), scene by scene as the script reports read one script
 * (utils/scriptReports), and the results are `ReportTable`s, so the same
 * preview and CSV/PDF export serve them.
 */
import type { JSONContent } from '@tiptap/react';
import type { ReportTable } from '../plugins/registry';
import { collectReportScript, cueName, formatEighths, type ReportPart, type ReportPreamble, type ReportScene } from './scriptReports';
import type { ScriptMeta } from '../services/api';
import { formatSceneDuration, type TimingOptions } from './scriptTiming';
import { PLUGIN_DATA_KEY, normalizePluginData } from './pluginData';
import { STORY_BIBLE_KEY, readStoryBible, type BibleEntry } from './storyBible';
import { knowledgeReport, knowledgeScenes, type KnowledgeGroup, type KnowledgeScript } from './storyKnowledge';
import { questionsReport } from './storyQuestions';
import { t } from '../i18n';
import { seriesDepartmentReport, seriesDepartments } from './departmentBreakdown';
import { nextStepsParts, nextStepsReport, roomNotesParts, roomNotesReport, type RoomSession } from './roomNotes';
import { seriesSetupsReport } from './seriesSetupsReport';
import { episodeBudgetsReport, seriesBudgetReport } from './seriesBudget';

export interface Episode {
  /** The script's id in the project, which another episode's schedule names its scenes by. */
  id?: string;
  title: string;
  /** The script as saved: its document, with its tags and the rest as `_` keys. */
  doc: JSONContent;
  timing: TimingOptions;
}

interface ReadEpisode {
  label: string;
  scenes: ReportScene[];
  preamble: ReportPreamble;
}

/**
 * A project's scripts as a series' episodes: in the project's own order,
 * whatever the list is sorted or pinned by, leaving out treatments. Scripts
 * nobody has arranged share one place in it, and are read oldest first.
 */
export function episodeScripts(scripts: ScriptMeta[]): ScriptMeta[] {
  return scripts.filter((s) => s.format !== 'treatment')
    .sort((a, b) => a.sort_order - b.sort_order || Date.parse(a.created_at) - Date.parse(b.created_at));
}

/** Episode labels for column headings: each script's title, made unique. */
export function episodeLabels(titles: string[]): string[] {
  const seen = new Map<string, number>();
  return titles.map((title) => {
    // i18n-ignore: a script's own name when it has none, as the project lists it
    const base = title.trim() || 'Untitled';
    const n = (seen.get(base.toLowerCase()) ?? 0) + 1;
    seen.set(base.toLowerCase(), n);
    return n === 1 ? base : `${base} (${n})`;
  });
}

// Every report reads the same episodes; read them once per list.
const readCache = new WeakMap<Episode[], ReadEpisode[]>();

function readEpisodes(episodes: Episode[]): ReadEpisode[] {
  const cached = readCache.get(episodes);
  if (cached) return cached;
  const labels = episodeLabels(episodes.map((e) => e.title));
  const read = episodes.map((episode, i) => ({
    label: labels[i],
    ...collectReportScript(episode.doc, episode.timing),
  }));
  readCache.set(episodes, read);
  return read;
}

/** Who is in a scene: who speaks, and who its details list as there. */
function sceneCast(scene: ReportScene): Set<string> {
  return new Set([...scene.speakers, ...scene.present.map(cueName)].filter(Boolean));
}

const locationOf = (scene: ReportScene) => scene.location || scene.heading.toUpperCase();

/** Every character, the episodes they are in and how many scenes they have in each. */
export function seriesCharacterReport(episodes: Episode[]): ReportTable {
  const read = readEpisodes(episodes);
  const byName = new Map<string, { perEpisode: number[]; speeches: number }>();
  read.forEach((episode, e) => {
    for (const scene of episode.scenes) {
      for (const name of sceneCast(scene)) {
        const entry = byName.get(name) ?? { perEpisode: read.map(() => 0), speeches: 0 };
        entry.perEpisode[e]++;
        entry.speeches += scene.dialogue.get(name)?.speeches ?? 0;
        byName.set(name, entry);
      }
    }
  });
  const rows = [...byName.entries()]
    .map(([name, entry]) => ({
      name, ...entry,
      episodes: entry.perEpisode.filter((n) => n > 0).length,
      scenes: entry.perEpisode.reduce((a, b) => a + b, 0),
    }))
    .sort((a, b) => b.episodes - a.episodes || b.scenes - a.scenes || a.name.localeCompare(b.name))
    .map((r) => [r.name, r.episodes, r.scenes, r.speeches, ...r.perEpisode.map((n) => (n > 0 ? n : ''))]);
  return {
    title: t('projects:seriesReports.characters.label'),
    summary: t('projects:seriesReports.characters.summary', { characters: rows.length, episodes: read.length }),
    columns: [
      t('messages:reports.characters.columns.character'), t('projects:seriesReports.columns.episodes'),
      t('messages:reports.characters.columns.scenes'), t('messages:reports.characters.columns.speeches'),
      ...read.map((e) => e.label),
    ],
    rows,
  };
}

/** Every location, the episodes it is in, its scenes and its length in all of them. */
export function seriesLocationReport(episodes: Episode[]): ReportTable {
  const read = readEpisodes(episodes);
  const byLocation = new Map<string, { perEpisode: number[]; eighths: number; prefixes: Set<string> }>();
  read.forEach((episode, e) => {
    for (const scene of episode.scenes) {
      const key = locationOf(scene);
      const entry = byLocation.get(key) ?? { perEpisode: read.map(() => 0), eighths: 0, prefixes: new Set<string>() };
      entry.perEpisode[e]++;
      entry.eighths += scene.eighths;
      if (scene.prefix) entry.prefixes.add(scene.prefix);
      byLocation.set(key, entry);
    }
  });
  const rows = [...byLocation.entries()]
    .map(([location, entry]) => ({
      location, ...entry,
      episodes: entry.perEpisode.filter((n) => n > 0).length,
      scenes: entry.perEpisode.reduce((a, b) => a + b, 0),
    }))
    .sort((a, b) => b.scenes - a.scenes || b.episodes - a.episodes || a.location.localeCompare(b.location))
    .map((r) => [
      r.location, [...r.prefixes].join(', '), r.episodes, r.scenes, formatEighths(r.eighths),
      ...r.perEpisode.map((n) => (n > 0 ? n : '')),
    ]);
  return {
    title: t('projects:seriesReports.locations.label'),
    summary: t('projects:seriesReports.locations.summary', { locations: rows.length, episodes: read.length }),
    columns: [
      t('messages:reports.locations.columns.location'), t('messages:reports.locations.columns.intExt'),
      t('projects:seriesReports.columns.episodes'), t('messages:reports.characters.columns.scenes'),
      t('messages:reports.locations.columns.totalLength'),
      ...read.map((e) => e.label),
    ],
    rows,
  };
}

/**
 * Each episode's length and size, in project order, with the series' totals.
 * Length is measured scene by scene, by the script's own layout — as the
 * locations report measures it — so it does not depend on when the script
 * was last saved from the editor.
 */
export function seriesEpisodeReport(episodes: Episode[]): ReportTable {
  const read = readEpisodes(episodes);
  const allCast = new Set<string>();
  const allLocations = new Set<string>();
  let eighths = 0;
  let scenes = 0;
  let seconds = 0;
  const rows: Array<Array<string | number>> = read.map((episode) => {
    const cast = new Set(episode.scenes.flatMap((s) => s.speakers));
    const locations = new Set(episode.scenes.map(locationOf));
    // A cold open before the first heading is in no scene, but it is in the episode.
    const time = episode.scenes.reduce((n, s) => n + s.seconds, episode.preamble.seconds);
    const length = episode.scenes.reduce((n, s) => n + s.eighths, episode.preamble.eighths);
    cast.forEach((c) => allCast.add(c));
    locations.forEach((l) => allLocations.add(l));
    eighths += length;
    scenes += episode.scenes.length;
    seconds += time;
    return [episode.label, formatEighths(length), episode.scenes.length, cast.size, locations.size, formatSceneDuration(time)];
  });
  if (read.length > 1) {
    rows.push([t('projects:seriesReports.episodes.total'), formatEighths(eighths), scenes, allCast.size, allLocations.size, formatSceneDuration(seconds)]);
  }
  return {
    title: t('projects:seriesReports.episodes.label'),
    summary: t('projects:seriesReports.episodes.summary', { episodes: read.length, pages: formatEighths(eighths) }),
    columns: [
      t('projects:seriesReports.columns.episode'), t('messages:reports.scenes.columns.length'),
      t('messages:reports.characters.columns.scenes'), t('messages:reports.scenes.columns.speaking'),
      t('projects:seriesReports.columns.locations'), t('messages:reports.scenes.columns.estTime'),
    ],
    rows,
  };
}

/** An episode that could not be read, so a report can say what it doesn't know. */
export type UnreadEpisode = Pick<ScriptMeta, 'id' | 'title'>;

export interface SeriesReport {
  id: string;
  label: string;
  description: string;
  /** `shared` is the Story Bible the project's scripts share, `unread` the episodes that could not be read, `room` its writers' room notes. */
  build: (episodes: Episode[], shared?: BibleEntry[], part?: string, unread?: UnreadEpisode[], room?: RoomSession[]) => ReportTable;
  /** The parts the report can be narrowed to, for these episodes. */
  parts?: (episodes: Episode[], room?: RoomSession[]) => ReportPart[];
  /** Made from what only the project's owner sees, so not offered in a project someone else shares. */
  ownerOnly?: boolean;
}

/** The episodes by the names the reports call them, as the room notes link them. */
function episodeNames(episodes: Episode[]) {
  const labels = episodeLabels(episodes.map((e) => e.title));
  return episodes.flatMap((e, i) => (e.id ? [{ id: e.id, title: labels[i] }] : []));
}

/** The shared entries against every episode in order, then each episode's own. */
function bibleGroups(episodes: Episode[], shared: BibleEntry[]): KnowledgeGroup[] {
  const scripts = episodes.map((e): KnowledgeScript => ({ id: e.id, title: e.title, scenes: knowledgeScenes(e.doc) }));
  return [
    { entries: shared, scripts },
    ...episodes.map((e, i) => ({ entries: scriptBible(e.doc), scripts: [scripts[i]], label: scripts[i].title })),
  ];
}

/** Who knows what across the series. */
export function seriesKnowledgeReport(episodes: Episode[], shared: BibleEntry[] = []): ReportTable {
  return knowledgeReport(bibleGroups(episodes, shared));
}

/** The story's questions across the series. */
export function seriesQuestionsReport(episodes: Episode[], shared: BibleEntry[] = []): ReportTable {
  return questionsReport(bibleGroups(episodes, shared));
}

/** A saved script's own Story Bible entries. */
function scriptBible(content: JSONContent): BibleEntry[] {
  return readStoryBible(normalizePluginData((content as Record<string, unknown>)[PLUGIN_DATA_KEY])[STORY_BIBLE_KEY]);
}

// Getters, so the labels follow the interface language.
export const SERIES_REPORTS: SeriesReport[] = [
  { id: 'characters', get label() { return t('projects:seriesReports.characters.label'); }, get description() { return t('projects:seriesReports.characters.description'); }, build: seriesCharacterReport },
  { id: 'locations', get label() { return t('projects:seriesReports.locations.label'); }, get description() { return t('projects:seriesReports.locations.description'); }, build: seriesLocationReport },
  { id: 'episodes', get label() { return t('projects:seriesReports.episodes.label'); }, get description() { return t('projects:seriesReports.episodes.description'); }, build: seriesEpisodeReport },
  { id: 'budget', get label() { return t('projects:seriesReports.budget.label'); }, get description() { return t('projects:seriesReports.budget.description'); }, build: seriesBudgetReport },
  { id: 'episode-budgets', get label() { return t('projects:seriesReports.budget.episodesLabel'); }, get description() { return t('projects:seriesReports.budget.episodesDescription'); }, build: episodeBudgetsReport },
  { id: 'departments', get label() { return t('messages:reports.departments.label'); }, get description() { return t('projects:seriesReports.departments.description'); }, build: (episodes, _shared, part) => seriesDepartmentReport(episodes, part), parts: (episodes) => seriesDepartments(episodes) },
  { id: 'who-knows-what', get label() { return t('story:storyBible.report.label'); }, get description() { return t('story:storyBible.report.description'); }, build: seriesKnowledgeReport },
  { id: 'setups-payoffs', get label() { return t('projects:seriesReports.setups.label'); }, get description() { return t('projects:seriesReports.setups.description'); }, build: (episodes, _shared, _part, unread) => seriesSetupsReport(episodes, unread) },
  { id: 'story-questions', get label() { return t('story:storyBible.question.report.label'); }, get description() { return t('story:storyBible.question.report.description'); }, build: seriesQuestionsReport },
  { id: 'next-steps', get label() { return t('story:room.steps.label'); }, get description() { return t('story:room.steps.description'); }, build: (episodes, _shared, part, _unread, room = []) => nextStepsReport(room, episodeNames(episodes), part), parts: (_episodes, room = []) => nextStepsParts(room), ownerOnly: true },
  { id: 'room-notes', get label() { return t('story:room.report.label'); }, get description() { return t('story:room.report.description'); }, build: (episodes, _shared, part, _unread, room = []) => roomNotesReport(room, episodeNames(episodes), part), parts: (episodes, room = []) => roomNotesParts(room, episodeNames(episodes)), ownerOnly: true },
];
