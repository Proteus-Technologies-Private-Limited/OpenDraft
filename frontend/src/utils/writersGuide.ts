/**
 * Project → Writers' Guide…: what a writer new to a series needs to know, in
 * one document. The writer's own pages (premise, format, world, tone, episode
 * formula, dos and don'ts) are kept on the project; the characters come from
 * the scripts' profiles, the world from the Series Bible and the story listing
 * from the Season Board. A part with nothing in it is left out.
 *
 * It is a `CoverageReport`, so utils/scriptCoverageExport lays it out as a PDF
 * and as a Word document.
 */
import type { JSONContent } from '@tiptap/react';
import type { ProjectProperties, ScriptMeta } from '../services/api';
import { savedProfileFields, type CharacterProfile } from '../stores/editorStore';
import { t } from '../i18n';
import { characterKey, singleLine } from './nodeText';
import { roleRank } from './pitchDocument';
import type { CoverageList, CoverageReport } from './scriptCoverage';
import { plainText } from './scriptReports';
import { computeCharacterDialogue } from './scriptStatistics';
import { episodeName, readSeason, storylineName } from './seasonBoard';
import { SERIES_PAGE_PROPERTY, type SeriesPages } from './seriesPitch';
import { episodeLabels } from './seriesReports';
import { entryFields, groupEntries, type BibleEntry } from './storyBible';

/** Where the project keeps each of the writer's own pages, in the order they are asked for. */
export const GUIDE_PROPERTY = {
  logline: 'logline',
  synopsis: 'synopsis',
  format: SERIES_PAGE_PROPERTY.format,
  world: SERIES_PAGE_PROPERTY.world,
  tone: SERIES_PAGE_PROPERTY.tone,
  formula: SERIES_PAGE_PROPERTY.formula,
  dos: SERIES_PAGE_PROPERTY.dos,
  donts: SERIES_PAGE_PROPERTY.donts,
} as const satisfies Record<string, keyof ProjectProperties>;
export type GuideField = keyof typeof GUIDE_PROPERTY;
export const GUIDE_FIELDS = Object.keys(GUIDE_PROPERTY) as GuideField[];
export type GuideTexts = Record<GuideField, string>;

export function guideTexts(properties: Partial<ProjectProperties> | null | undefined): GuideTexts {
  return Object.fromEntries(GUIDE_FIELDS.map((key) => [key, properties?.[GUIDE_PROPERTY[key]] ?? ''])) as GuideTexts;
}

/** What was written, by where it is saved: the pages about the series have a save of their own, the premise is Project Properties'. */
export function guideSaves({ logline, synopsis, ...pages }: Partial<GuideTexts>): { premise: Partial<ProjectProperties>; pages: Partial<SeriesPages> } {
  return { premise: { ...(logline !== undefined && { logline }), ...(synopsis !== undefined && { synopsis }) }, pages };
}

const PROFILE_TEXTS = ['description', 'arc', 'speechPattern', 'vocabulary', 'verbalTics', 'sampleDialogue'] as const;
type ProfileText = typeof PROFILE_TEXTS[number];

export interface GuideCharacter extends Record<ProfileText, string> {
  key: string;
  name: string;
  role: string;
  age: string;
}

function savedProfiles(doc: JSONContent): CharacterProfile[] {
  let saved: unknown = (doc as Record<string, unknown>)._characterProfiles;
  if (typeof saved === 'string') {
    try { saved = JSON.parse(saved); } catch { saved = null; }
  }
  return (Array.isArray(saved) ? saved : [])
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && typeof p.name === 'string')
    .map((p) => ({ name: p.name, ...savedProfileFields(p) }) as CharacterProfile);
}

/**
 * The characters whose profiles say something, across the episodes: leads
 * first, then by how much they speak. Each script keeps profiles of its own,
 * so a detail is taken from the last episode that fills it in.
 */
export function guideCharacters(docs: readonly JSONContent[]): GuideCharacter[] {
  const found = new Map<string, GuideCharacter>();
  const lines = new Map<string, number>();
  for (const doc of docs) {
    const profiles = savedProfiles(doc);
    for (const profile of profiles) {
      const key = characterKey(profile.name);
      if (!key) continue;
      const known = found.get(key) ?? {
        key, name: profile.name, role: '', age: '', description: '', arc: '', speechPattern: '', vocabulary: '', verbalTics: '', sampleDialogue: '',
      };
      known.role = profile.role.trim() || known.role;
      known.age = profile.age.trim() || known.age;
      for (const field of PROFILE_TEXTS) known[field] = plainText(profile[field]).trim() || known[field];
      found.set(key, known);
    }
    for (const spoken of computeCharacterDialogue(doc, profiles)) {
      const key = characterKey(spoken.name);
      lines.set(key, (lines.get(key) ?? 0) + spoken.lineCount);
    }
  }
  return [...found.values()]
    .filter((c) => c.role || PROFILE_TEXTS.some((field) => c[field]))
    .sort((a, b) => roleRank(a.role) - roleRank(b.role) || (lines.get(b.key) ?? 0) - (lines.get(a.key) ?? 0));
}

/** Parts too small for a writer to need, until they are asked for. */
export const startsInGuide = (character: GuideCharacter) => !['Background', 'Day Player'].includes(character.role);

export interface GuideWorldGroup {
  key: string;
  label: string;
  entries: BibleEntry[];
  /** A guide gets passed around, so secrets and the writers' own research wait to be asked for. */
  starts: boolean;
}

export function guideWorld(entries: readonly BibleEntry[]): GuideWorldGroup[] {
  return groupEntries(entries).map(({ kind, category, entries: own }) => ({
    key: `${kind}:${category ?? ''}`,
    label: category ?? t(`story:storyBible.kinds.${kind}`),
    entries: own,
    starts: kind !== 'secret' && kind !== 'research',
  }));
}

type Scripts = readonly Pick<ScriptMeta, 'id' | 'title'>[];

/** The season as planned: each episode, its stage and what happens in each storyline. Without a board, the scripts' titles. */
export function guideStories(board: unknown, titles: Scripts, episodes: Scripts): CoverageList['list'] {
  const season = readSeason(board);
  if (!season.episodes.length) return episodeLabels(episodes.map((s) => s.title)).map((title, i) => ({ name: `${i + 1}. ${title}`, about: '' }));
  return season.episodes.map((episode, i) => ({
    name: `${i + 1}. ${episodeName(episode, i, titles)} · ${t(`projects:season.stage.${episode.stage}`)}`,
    about: season.storylines.flatMap((storyline) => {
      const beat = singleLine(season.beat(episode.id, storyline.id)).trim();
      return beat ? [`${storylineName(storyline)}: ${beat}`] : [];
    }).join('\n'),
  }));
}

export interface GuideContent {
  title: string;
  author: string;
  genre: string;
  date: string;
  texts: GuideTexts;
  characters: readonly GuideCharacter[];
  world: readonly GuideWorldGroup[];
  stories: CoverageList['list'];
  roleLabel: (role: string) => string;
}

const linesOf = (text: string) => text.split(/\n+/).map((line) => line.trim()).filter(Boolean);
const labelled = (label: string, text: string) => (text.trim() ? [t('projects:guide.labelled', { label, text: text.trim() })] : []);

export function writersGuide(content: GuideContent): CoverageReport {
  const { texts } = content;
  const paragraphs = (text: string): CoverageList['list'] => linesOf(text).map((about) => ({ name: '', about }));
  // The writer may have typed the bullets themselves.
  const bullets = (text: string): CoverageList['list'] =>
    linesOf(text).map((line) => ({ name: '', about: `• ${line.replace(/^[•*–-]\s+/, '')}` }));
  const lists: CoverageList[] = [
    { heading: t('dialogs:coverage.area.premise'), list: [...paragraphs(texts.logline), ...paragraphs(texts.synopsis)] },
    { heading: t('projects:guide.field.format'), list: paragraphs(texts.format) },
    { heading: t('dialogs:pitch.series.world'), list: paragraphs(texts.world) },
    { heading: t('dialogs:pitch.series.tone'), list: paragraphs(texts.tone) },
    { heading: t('projects:guide.field.formula'), list: paragraphs(texts.formula) },
    { heading: t('projects:guide.field.dos'), list: bullets(texts.dos) },
    { heading: t('projects:guide.field.donts'), list: bullets(texts.donts) },
    {
      heading: t('dialogs:pitch.characters'),
      list: content.characters.map((c) => ({
        name: [c.name, content.roleLabel(c.role), c.age].filter(Boolean).join(' · '),
        about: [
          c.description,
          ...(['arc', 'speechPattern', 'vocabulary', 'verbalTics', 'sampleDialogue'] as const)
            .flatMap((field) => labelled(t(`story:characters.field.${field}`), c[field])),
        ].filter(Boolean).join('\n'),
      })),
    },
    ...content.world.map((group) => ({
      heading: group.label,
      list: group.entries.map((entry) => ({
        name: entry.name,
        about: [
          entry.description.trim(),
          ...entryFields(entry).flatMap((field) => labelled(t(`story:storyBible.fields.${field}`), entry.details?.[field] ?? '')),
        ].filter(Boolean).join('\n'),
      })),
    })),
    { heading: t('projects:guide.stories'), list: content.stories },
  ];
  return {
    heading: t('projects:guide.title'),
    title: content.title,
    reader: content.author,
    facts: [
      { label: t('dialogs:submission.field.title'), value: content.title },
      { label: t('projects:properties.field.writtenBy'), value: content.author },
      { label: t('projects:properties.field.genre'), value: content.genre },
      { label: t('dialogs:coverage.date'), value: content.date },
    ].filter((fact) => fact.value.trim()),
    verdicts: [],
    grid: null,
    texts: { logline: null, synopsis: null, comments: null },
    characters: null,
    lists: lists.filter((l) => l.list.length),
  };
}
