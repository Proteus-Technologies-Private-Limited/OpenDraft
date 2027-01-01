/**
 * Production reports: the script read back as tables a department can work
 * from — scenes, characters, locations, cast, the shooting schedule and the
 * tagged breakdown.
 *
 * Every report is a `ReportTable`, the same shape a plugin report returns
 * (plugins/registry), so the Reports dialog shows, and exports to CSV and PDF,
 * both kinds the same way. Pure: document and store data in, tables out.
 */
import type { JSONContent } from '@tiptap/react';
import type { ReportTable } from '../plugins/registry';
import type { CharacterProfile, TagCategory, TagItem } from '../stores/editorStore';
import { jsonBlockText, singleLine } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { computeSceneTiming, formatSceneDuration, type TimingOptions } from './scriptTiming';
import { cueName, parseHeading } from './scriptStatistics';
import { t } from '../i18n';
import { formatList } from '../i18n/format';
import { noteAnchors } from './noteAnchors';
import { isReaderNote, isReaderReply } from './noteThreads';
import type { HealthFinding } from './scriptHealth';
import { lengthLevel } from './lengthTarget';
import { sceneUidOf } from './beatScenes';
import { readSceneDetails, SCENE_DETAILS_ATTR } from './sceneDetails';
import { calendarDays, layOutSchedule, unitKey, type ScheduledDay, type ScheduleScene, type ShootDay } from './shootingSchedule';
import { scheduleConflictsReport } from './scheduleConflicts';
import type { ProductionContact } from './productionContacts';
import { budgetDetail, HIDDEN_AMOUNT, startingBudget, topSheet, type Budget } from './budget';
import { cashFlowTable } from './budgetCashFlow';
import type { ShootLog } from './shootLog';
import { takeLogParts, takeLogReport } from './shootLogReports';
import { hasMusicCues, musicCueSheetReport, type MusicCueSheet } from './musicCueSheet';
import { isStageFormat, type PromptBook } from './promptBook';
import { blockingReport, cueSheetParts, cueSheetReport } from './promptBookReports';
import type { Distribution } from './distribution';
import type { LineNotes } from './lineNotes';
import { lineNotesParts, lineNotesReport } from './lineNotesReport';
import { distributionLogReport, distributionReport } from './distributionReport';
import { ownEpisodeDays, type SeriesScript } from './seriesBudget';
import { formatNumber } from '../i18n/format';
import { dayOutOfDays } from './dayOutOfDays';
import { shotListReport, storyDaysReport } from './continuityReports';
import { characterAgesReport } from './characterAgesReport';
import { elementReport, textReport } from './elementReports';
import { repeatedPhrasesReport, wordUsageReport } from './wordUsage';
import { episodesReport } from './episodesReport';
import { hasEpisodeMarkers, isEpisodeFormat } from './episodeMarkers';
import { branchesReport } from './branchesReport';
import { hasBranches, isInteractiveFormat } from './branches';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { omittedScenesReport } from './sceneLists';
import { characterArcsReport, wantAndNeedReport } from './characterArcs';
import type { Plotline } from './plotlines';
import { plotlineBalanceReport } from './plotlineBalanceReport';
import { characterVoicesReport } from './characterVoicesReport';
import { chapterLengthsReport, dialogueTagsReport, isProse, sentenceRunsReport } from './manuscriptReports';
import { bechdelReport } from './bechdelReport';
import { firstAppearancesReport, representationReport } from './representationReports';
import { collectMusicalNumbers } from './musicalNumbers';
import { MUSICAL_ID } from '../stores/templates/musicalTemplate';
import { sceneStatusReport } from './sceneStatusReport';
import { writerSplitParts, writerSplitReport } from './writerSplit';
import { intimacyStuntReport } from './intimacyStuntReport';
import { firstPagesReport } from './firstPagesReport';
import { clearanceParts, clearanceReport } from './clearanceReport';
import { costlyScenesParts, costlyScenesReport, type UntaggedItem } from './costlyScenesReport';
import { environmentParts, environmentReport, isFilmed } from './environmentReport';
import { actorSceneParts, actorSceneReport } from './actorSceneReport';
import type { PageSpans } from './printedPages';
import { contentNotesReport } from './contentNotesReport';
import { departmentBreakdownReport, departmentsWithItems } from './departmentBreakdown';
import { toneMeetingParts, toneMeetingReport } from './toneMeetingReport';
import type { SceneFieldSetup } from './sceneStatus';
import { knowledgeReport, type KnowledgeGroup } from './storyKnowledge';
import { questionsReport } from './storyQuestions';

export { cueName };

export interface ReportInput {
  doc: JSONContent;
  characterProfiles: CharacterProfile[];
  tags: TagItem[];
  tagCategories: TagCategory[];
  /** How scene length and screen time are measured — the script's own layout. */
  timing: TimingOptions;
  /** Script and general notes, for the notes reports. Absent reads as none. */
  notes?: ReportNote[];
  generalNotes?: ReportNote[];
  /** Schema/format-aware findings prepared from the open editor snapshot. */
  healthFindings?: readonly HealthFinding[];
  /** False when the active format cannot use cue/dialogue structural checks. */
  healthDialogueChecks?: boolean;
  /** The shoot days, for the shooting schedule. Absent reads as none. */
  shootingSchedule?: ShootDay[];
  /** Cast and crew with the dates they can work, for schedule conflicts. Absent reads as none. */
  productionContacts?: ProductionContact[];
  /** The production budget; absent or null reads as an empty one. */
  budget?: Budget | null;
  /** The setups and takes logged on set; absent or null reads as none. */
  shootLog?: ShootLog | null;
  /** The music in the finished programme; absent or null reads as none. */
  musicCueSheet?: MusicCueSheet | null;
  /** The stage manager's cues and blocking; absent or null reads as none. */
  promptBook?: PromptBook | null;
  /** Who was sent which draft; absent or null reads as nobody. */
  distribution?: Distribution | null;
  /** What actors got wrong in rehearsal; absent or null reads as none. */
  lineNotes?: LineNotes | null;
  /** The open script's id in its project, and the project's other episodes, whose schedules can have its scenes. */
  scriptId?: string;
  otherEpisodes?: SeriesScript[];
  /** The script's plotlines; which scenes carry each is on the scene headings. Absent reads as none. */
  plotlines?: Plotline[];
  /** The script's scene statuses and fields; absent or null reads as the defaults. */
  sceneFieldSetup?: SceneFieldSetup | null;
  /** The Story Bible entries and the scripts they are read against. Absent reads as none. */
  knowledge?: KnowledgeGroup[];
  /** The script's title, to tell its scenes from other episodes' on the schedule. */
  title?: string;
  /** The language the script is written in, when it is known (readingLanguage in utils/documentLanguage). */
  language?: string | null;
  /** The printed page each top-level node starts on, for the clearance list, the costly scenes, the environmental impact, the first ten pages, the prompt book and line notes. */
  pages?: string[];
  /** The two characters whose voices are compared; absent for the two with the most to say. */
  voicePair?: readonly string[];
  /** What the description has that is not tagged yet, for the costly scenes and the environmental impact. Absent reads as not looked for. */
  untagged?: UntaggedItem[];
  /** The same pages counted from 1, whatever number is printed on them. */
  pageOrder?: number[];
  /** The pages each top-level node runs over, for the actor and scene chart. Absent, it estimates them. */
  pageSpans?: PageSpans;
  /** How long an actor needs to change, in seconds (utils/actorSceneReport). */
  changeTime?: number;
  /** Which of the report's parts to build (BuiltInReport.parts); absent for all of it. */
  part?: string;
}

/** One part of a report that can be read and exported on its own, such as one department's. */
export interface ReportPart {
  id: string;
  label: string;
}

/**
 * A note as the notes reports read it. Only `id`, `content` and `createdAt`
 * are certain; the rest is read when present — the anchor text of a script
 * note, the title of a general note, and the thread fields (author, replies,
 * resolved, assignee) of a script whose notes carry them. A note without
 * them reports as open, unassigned and without replies.
 */
export interface ReportNote {
  id: string;
  content: string;
  createdAt: string;
  anchorText?: string;
  title?: string;
  author?: string;
  assignee?: string;
  resolved?: boolean;
  resolvedBy?: string;
  resolvedAt?: string;
  replies?: Array<{ author?: string; content?: string; createdAt?: string; readerFeedbackId?: string }>;
  readerFeedbackIds?: string[];
  /** What the note marks in its text (utils/contentNotes). */
  contentMarks?: readonly string[];
}

export interface BuiltInReport {
  id: string;
  label: string;
  description: string;
  build: (input: ReportInput) => ReportTable;
  /** The parts the report can be narrowed to, for this script. */
  parts?: (input: ReportInput) => ReportPart[];
  /** What its list of parts calls the report itself, when it is not simply all of them. */
  whole?: string;
  /** Whether the report fits this script; left out, it always does. */
  appliesTo?: (doc: JSONContent, template: ReportTemplate) => boolean;
  /** Set when the report names pages: it reads the script as it prints, with ReportInput.pages (pageSpans for the actor and scene chart). */
  printedPages?: boolean;
}


/** One scene as the reports see it. */
export interface ReportScene {
  /** Position among the script's scenes, from 0. */
  index: number;
  /** Index of the heading among the document's top-level nodes. */
  nodeIndex: number;
  /** The printed scene number, or the scene's position when the script has none. */
  number: string;
  heading: string;
  prefix: string;
  location: string;
  timeOfDay: string;
  /** The heading's stable id (sceneUid), when it has one of its own. */
  uid: string | null;
  /** Who the scene's details list as there (utils/sceneDetails), speaking or not. */
  present: string[];
  /** Speakers, in order of first line. */
  speakers: string[];
  /** Speeches and words per speaker. */
  dialogue: Map<string, { speeches: number; words: number }>;
  words: number;
  /** Tag ids marked anywhere in the scene. */
  tagIds: Set<string>;
  /** The scene's description: every line that is not a cue, a parenthetical or dialogue. */
  action: string;
  /** Page length, in eighths of a page. */
  eighths: number;
  /** Estimated screen time, in seconds. */
  seconds: number;
}

export const countWords = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

/** Every tag id marked in a node's text. */
export function collectTagIds(node: JSONContent, out: Set<string>): void {
  for (const mark of node.marks ?? []) {
    if (mark.type === 'productionTag' && typeof mark.attrs?.tagId === 'string') out.add(mark.attrs.tagId);
  }
  for (const child of node.content ?? []) collectTagIds(child, out);
}

/**
 * The scenes of a script, with who speaks in each, its tags and its length.
 *
 * A heading with no text is no scene — the timing engine skips it too, and
 * the two have to agree scene for scene.
 */
export function collectReportScenes(doc: JSONContent, timing: TimingOptions): ReportScene[] {
  return collectReportScript(doc, timing).scenes;
}

/** A script's length before its first scene heading — a cold open's. */
export interface ReportPreamble {
  eighths: number;
  seconds: number;
}

/** The scenes of a script, as {@link collectReportScenes}, and what plays before them. */
export function collectReportScript(doc: JSONContent, timing: TimingOptions): { scenes: ReportScene[]; preamble: ReportPreamble } {
  const scenes: ReportScene[] = [];
  // A copied heading shares its id; it belongs to the first scene that has it.
  const uids = new Set<string>();
  let current: ReportScene | null = null;
  let speaker = '';

  const speak = (name: string) => {
    if (!current || !name) return;
    speaker = name;
    if (!current.dialogue.has(name)) {
      current.dialogue.set(name, { speeches: 0, words: 0 });
      current.speakers.push(name);
    }
  };
  const visit = (node: JSONContent) => {
    const type = node.type || '';
    if (!current) return;
    if (type === 'dualDialogue' || type === 'dualDialogueColumn') {
      for (const child of node.content ?? []) visit(child);
      return;
    }
    const text = jsonBlockText(node);
    const words = countWords(text);
    current.words += words;
    collectTagIds(node, current.tagIds);
    if (type === 'character') {
      speak(cueName(text));
    } else if (type === 'dialogue' && speaker) {
      const entry = current.dialogue.get(speaker);
      if (entry) {
        entry.speeches++;
        entry.words += words;
      }
    } else if (type !== 'parenthetical') {
      // Any other element ends the speech; the next line needs its own cue.
      speaker = '';
      current.action += `${text}\n`;
    }
  };

  (doc.content ?? []).forEach((node, nodeIndex) => {
    const type = node.type || '';
    if (type === 'titlePage' || isNonPrintingType(type)) return;
    if (type === 'sceneHeading') {
      const heading = singleLine(jsonBlockText(node)).trim();
      if (!heading) return;
      if (current) scenes.push(current);
      const parsed = parseHeading(heading);
      const number = node.attrs?.sceneNumber;
      let uid = sceneUidOf(node.attrs);
      if (uid && uids.has(uid)) uid = null;
      if (uid) uids.add(uid);
      current = {
        index: scenes.length,
        nodeIndex,
        number: number != null && String(number).trim() ? String(number) : String(scenes.length + 1),
        heading,
        prefix: parsed.prefix,
        location: parsed.location,
        timeOfDay: parsed.timeOfDay,
        uid,
        present: readSceneDetails(node.attrs?.[SCENE_DETAILS_ATTR]).present,
        speakers: [],
        dialogue: new Map(),
        words: countWords(heading),
        tagIds: new Set(),
        action: '',
        eighths: 0,
        seconds: 0,
      };
      collectTagIds(node, current.tagIds);
      speaker = '';
      return;
    }
    visit(node);
  });
  if (current) scenes.push(current);

  // Length on the page, from the same line count the timing report uses: a
  // page is linesPerPage lines, so a minute per page measures pages exactly.
  const pages = computeSceneTiming(doc, { ...timing, pageTimeSeconds: 60, pacingMultiplier: 1 });
  const screen = computeSceneTiming(doc, timing);
  scenes.forEach((scene, i) => {
    const auto = pages.scenes[i]?.autoEstimateSeconds ?? 0;
    scene.eighths = Math.max(1, Math.round((auto / 60) * 8));
    scene.seconds = screen.scenes[i]?.finalSeconds ?? 0;
  });
  return { scenes, preamble: { eighths: Math.round((pages.preambleSeconds / 60) * 8), seconds: screen.preambleSeconds } };
}

/** A page length in eighths, as a breakdown writes it: "1 3/8", "4/8". */
export function formatEighths(eighths: number): string {
  const whole = Math.floor(eighths / 8);
  const rest = eighths % 8;
  if (whole === 0) return `${rest}/8`;
  return rest === 0 ? String(whole) : `${whole} ${rest}/8`;
}

type CountKey = 'scene' | 'speakingCharacter' | 'location' | 'castMember' | 'taggedItem' | 'category' | 'openNote' | 'note' | 'reply'
  | 'shootDay' | 'emptyDay' | 'storyDay' | 'sceneWithoutDay' | 'changeToCheck' | 'shot';
/** "3 scenes" / "1 scene" in the interface language, plural forms included. */
export const plural = (n: number, what: CountKey): string => {
  switch (what) {
    case 'scene': return t('messages:reports.count.scene', { count: n });
    case 'speakingCharacter': return t('messages:reports.count.speakingCharacter', { count: n });
    case 'location': return t('messages:reports.count.location', { count: n });
    case 'castMember': return t('messages:reports.count.castMember', { count: n });
    case 'taggedItem': return t('messages:reports.count.taggedItem', { count: n });
    case 'category': return t('messages:reports.count.category', { count: n });
    case 'openNote': return t('messages:reports.count.openNote', { count: n });
    case 'note': return t('messages:reports.count.note', { count: n });
    case 'shootDay': return t('messages:reports.count.shootDay', { count: n });
    case 'emptyDay': return t('messages:reports.count.emptyDay', { count: n });
    case 'storyDay': return t('messages:reports.count.storyDay', { count: n });
    case 'sceneWithoutDay': return t('messages:reports.count.sceneWithoutDay', { count: n });
    case 'changeToCheck': return t('messages:reports.count.changeToCheck', { count: n });
    case 'shot': return t('messages:reports.count.shot', { count: n });
    default: return t('messages:reports.count.reply', { count: n });
  }
};

function sceneReport(input: ReportInput): ReportTable {
  const scenes = collectReportScenes(input.doc, input.timing);
  const totalEighths = scenes.reduce((n, s) => n + s.eighths, 0);
  return {
    title: t('messages:reports.scenes.label'),
    summary: t('messages:reports.scenes.summary', { scenes: plural(scenes.length, 'scene'), length: formatEighths(totalEighths) }),
    columns: [
      t('messages:reports.scenes.columns.scene'), t('messages:reports.scenes.columns.heading'), t('messages:reports.scenes.columns.intExt'), t('messages:reports.scenes.columns.location'), t('messages:reports.scenes.columns.time'), t('messages:reports.scenes.columns.length'), t('messages:reports.scenes.columns.estTime'), t('messages:reports.scenes.columns.speaking'), t('messages:reports.scenes.columns.words'),
    ],
    rows: scenes.map((s) => [
      s.number, s.heading, s.prefix, s.location, s.timeOfDay, formatEighths(s.eighths),
      formatSceneDuration(s.seconds), s.speakers.join(', '), s.words,
    ]),
  };
}

function characterReport(input: ReportInput): ReportTable {
  const scenes = collectReportScenes(input.doc, input.timing);
  const byName = new Map<string, { speeches: number; words: number; scenes: string[] }>();
  for (const scene of scenes) {
    for (const name of scene.speakers) {
      const d = scene.dialogue.get(name)!;
      const entry = byName.get(name) ?? { speeches: 0, words: 0, scenes: [] };
      entry.speeches += d.speeches;
      entry.words += d.words;
      entry.scenes.push(scene.number);
      byName.set(name, entry);
    }
  }
  const totalWords = [...byName.values()].reduce((n, e) => n + e.words, 0);
  const profiles = new Map(input.characterProfiles.map((p) => [cueName(p.name), p]));
  const rows = [...byName.entries()]
    .sort((a, b) => b[1].words - a[1].words || a[0].localeCompare(b[0]))
    .map(([name, e]) => {
      const profile = profiles.get(name);
      const share = totalWords > 0 ? `${((e.words / totalWords) * 100).toFixed(1)}%` : '0%';
      return [
        name, profile?.role ?? '', profile?.gender ?? '', e.speeches, e.words, share,
        e.scenes.length, e.scenes.join(', '),
      ];
    });
  return {
    title: t('messages:reports.characters.label'),
    summary: plural(rows.length, 'speakingCharacter'),
    columns: [
      t('messages:reports.characters.columns.character'), t('messages:reports.characters.columns.role'), t('messages:reports.characters.columns.gender'), t('messages:reports.characters.columns.speeches'), t('messages:reports.characters.columns.words'), t('messages:reports.characters.columns.share'), t('messages:reports.characters.columns.scenes'), t('messages:reports.characters.columns.sceneNumbers'),
    ],
    rows,
  };
}

function locationReport(input: ReportInput): ReportTable {
  const scenes = collectReportScenes(input.doc, input.timing);
  const byLocation = new Map<string, { prefixes: Set<string>; times: Set<string>; eighths: number; scenes: string[] }>();
  for (const s of scenes) {
    const key = s.location || s.heading.toUpperCase();
    const entry = byLocation.get(key) ?? { prefixes: new Set(), times: new Set(), eighths: 0, scenes: [] };
    if (s.prefix) entry.prefixes.add(s.prefix);
    if (s.timeOfDay) entry.times.add(s.timeOfDay);
    entry.eighths += s.eighths;
    entry.scenes.push(s.number);
    byLocation.set(key, entry);
  }
  const rows = [...byLocation.entries()]
    .sort((a, b) => b[1].scenes.length - a[1].scenes.length || a[0].localeCompare(b[0]))
    .map(([location, e]) => [
      location, [...e.prefixes].join(', '), [...e.times].join(', '), e.scenes.length,
      formatEighths(e.eighths), e.scenes.join(', '),
    ]);
  return {
    title: t('messages:reports.locations.label'),
    summary: plural(rows.length, 'location'),
    columns: [
      t('messages:reports.locations.columns.location'), t('messages:reports.locations.columns.intExt'), t('messages:reports.locations.columns.times'), t('messages:reports.locations.columns.scenes'), t('messages:reports.locations.columns.totalLength'), t('messages:reports.locations.columns.sceneNumbers'),
    ],
    rows,
  };
}

function musicalNumbersReport(input: ReportInput): ReportTable {
  return {
    title: t('messages:reports.musicalNumbers.label'),
    columns: [
      '#', t('messages:reports.musicalNumbers.columns.act'), t('messages:reports.musicalNumbers.columns.scene'),
      t('messages:reports.musicalNumbers.columns.song'), t('messages:reports.musicalNumbers.columns.singers'),
    ],
    rows: collectMusicalNumbers(input.doc).map((s) => [s.number, s.act, s.scene, s.title, s.singers.join(', ')]),
    repeatColumns: 1,
  };
}

/** Strip the HTML a profile's rich-text fields are stored in. */
export function plainText(html: string): string {
  return (html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<\/p>/gi, ' ').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ').trim();
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A name in capitals as it is written in prose: "ANNA-MARIE O'HARA" gives "Anna-Marie O'Hara". */
export const titleCase = (name: string) => name.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_m, gap: string, letter: string) => gap + letter.toUpperCase());

/**
 * A test for whether a scene's description names the character, built once per
 * character. Capitals ("SARAH") count anywhere: that is how a character is
 * introduced. Written as a name ("Sarah", "Sarah's") it counts too, but not
 * before a number ("May 1st"), and for a name that is also an everyday word
 * (WORD_NAMES) not at the start of a sentence, where the word is the likelier
 * reading: "Will she…", "Hope drains…". A lower-case "man" is a word, not MAN.
 */
export function characterMatcher(name: string): (text: string) => boolean {
  // The character before the name is matched, not looked behind at: Safari 15,
  // the app's floor, cannot parse a lookbehind (test-script/ios15_compat_scan.mjs).
  const word = (form: string) => new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRegExp(form)})(?![\\p{L}\\p{N}])`, 'gu');
  const caps = word(name.toUpperCase());
  const title = titleCase(name);
  const named = title === name.toUpperCase() ? null : word(title);
  const everyday = WORD_NAMES.has(name.toLowerCase());
  return (text) => {
    caps.lastIndex = 0;
    if (caps.test(text)) return true;
    if (!named) return false;
    for (const m of text.matchAll(named)) {
      const start = m.index + m[1].length;
      if (BEFORE_NUMBER.test(text.slice(start + m[2].length))) continue;
      if (everyday && startsSentence(text.slice(0, start))) continue;
      return true;
    }
    return false;
  };
}

/**
 * Names that are also everyday words a sentence plausibly starts with, read as
 * the word there: "Will she…", "Hope drains…", "Rain lashes the window." Plain
 * names (Jack, Max, Frank) are not here: "Jack enters." is Jack.
 */
const WORD_NAMES = new Set([
  'will', 'hope', 'may', 'june', 'april', 'august', 'summer', 'autumn', 'winter', 'dawn', 'eve', 'grace', 'faith',
  'joy', 'mark', 'bill', 'rose', 'art', 'sky', 'rain', 'storm', 'star', 'sunny', 'chance', 'page', 'rich', 'pat',
  'guy', 'chase', 'drew', 'miles', 'ivy', 'holly', 'forest', 'river',
]);

/** Abbreviations whose full stop does not end a sentence: "Mr. Maya waves." */
export const ABBREVIATION = /(?:^|[^\p{L}])(?:Mr|Mrs|Ms|Mx|Dr|St|Jr|Sr|Prof|Rev|Capt|Lt|Sgt|Col|Gen|Det|Insp)\.["“”'‘’()[\]\s]*$/u;
/** Text before a word that starts a sentence: nothing, or an end of sentence, then quotes and brackets. */
const SENTENCE_START = /(?:^|[.!?…:;\n])["“”'‘’()[\]\s]*$/u;

export function startsSentence(before: string): boolean {
  return SENTENCE_START.test(before) && !ABBREVIATION.test(before);
}

const BEFORE_NUMBER = /^\s*\p{N}/u;

/**
 * The scenes each character is in without a line: listed in the scene's
 * details as there, tagged there as Cast, or named in its description. Only
 * characters the script knows (a profile, a line, a Cast tag, a scene's cast)
 * are looked for.
 */
export function silentAppearances(scenes: ReportScene[], names: Iterable<string>, tags: TagItem[]): Map<string, ReportScene[]> {
  const castTags = new Map<string, string>();
  for (const tag of tags) {
    if (tag.categoryId === 'cast') castTags.set(tag.id, cueName(tag.name || tag.text || ''));
  }
  const out = new Map<string, ReportScene[]>();
  for (const name of names) {
    const named = characterMatcher(name);
    const silent = scenes.filter((scene) => !scene.dialogue.has(name) && (
      scene.present.includes(name)
      || [...scene.tagIds].some((id) => castTags.get(id) === name)
      || named(scene.action)
    ));
    if (silent.length) out.set(name, silent);
  }
  return out;
}

/** Every character the script knows: a profile, a line, or a Cast tag. */
export function knownCharacters(input: ReportInput, scenes: ReportScene[]): Set<string> {
  const tagged = input.tags.filter((tag) => tag.categoryId === 'cast').map((tag) => cueName(tag.name || tag.text || ''));
  return new Set<string>([
    ...input.characterProfiles.map((p) => cueName(p.name)), ...scenes.flatMap((s) => [...s.speakers, ...s.present]),
    ...tagged.filter(Boolean),
  ]);
}

function castReport(input: ReportInput): ReportTable {
  const scenes = collectReportScenes(input.doc, input.timing);
  const speaking = new Map<string, number>();
  for (const s of scenes) for (const name of s.speakers) speaking.set(name, (speaking.get(name) ?? 0) + 1);
  const names = knownCharacters(input, scenes);
  const silent = silentAppearances(scenes, names, input.tags);
  const profiles = new Map(input.characterProfiles.map((p) => [cueName(p.name), p]));
  const rows = [...names]
    .sort((a, b) => (speaking.get(b) ?? 0) - (speaking.get(a) ?? 0)
      || (silent.get(b)?.length ?? 0) - (silent.get(a)?.length ?? 0) || a.localeCompare(b))
    .map((name) => {
      const p = profiles.get(name);
      const quiet = (silent.get(name) ?? []).map((scene) => scene.number);
      return [
        name, p?.role ?? '', p?.gender ?? '', p?.age ?? '', speaking.get(name) ?? 0, quiet.length, quiet.join(', '),
        plainText(p?.description ?? ''),
      ];
    });
  return {
    title: t('messages:reports.cast.label'),
    summary: plural(rows.length, 'castMember'),
    columns: [
      t('messages:reports.cast.columns.character'), t('messages:reports.cast.columns.role'), t('messages:reports.cast.columns.gender'), t('messages:reports.cast.columns.age'), t('messages:reports.cast.columns.speakingScenes'), t('messages:reports.cast.columns.silentScenes'), t('messages:reports.cast.columns.silentSceneNumbers'), t('messages:reports.cast.columns.description'),
    ],
    rows,
  };
}

/** The script's scenes as the shooting schedule shows them, cast in or out of dialogue. */
export function scheduleScenes(input: ReportInput): ScheduleScene[] {
  const scenes = collectReportScenes(input.doc, input.timing);
  const silent = silentAppearances(scenes, knownCharacters(input, scenes), input.tags);
  const quiet = new Map<number, string[]>();
  for (const [name, list] of silent) for (const scene of list) quiet.set(scene.index, [...(quiet.get(scene.index) ?? []), name]);
  return scenes.map((scene) => ({
    uid: scene.uid, number: scene.number, heading: scene.heading, location: scene.location,
    timeOfDay: scene.timeOfDay, prefix: scene.prefix, eighths: scene.eighths, seconds: scene.seconds,
    cast: [...scene.speakers, ...(quiet.get(scene.index) ?? []).sort()],
    ...(input.doc.content?.[scene.nodeIndex]?.attrs?.omitted === true ? { omitted: true as const } : {}),
  }));
}

/** What a shoot day is called: its own name, or its number among its unit's days. */
export const shootDayName = (d: ScheduledDay): string => d.day.label || t('messages:reports.schedule.dayN', { number: d.number });

/** The day's name with its unit, unless that is the main unit. */
export const shootDayTitle = (d: ScheduledDay): string =>
  [d.day.unit, shootDayName(d)].filter(Boolean).join(' · ');

export const unitName = (unit: string | undefined): string => unit || t('messages:reports.schedule.mainUnit');

/** The Shooting Schedule as a table: all of it, or one unit's days with `part` its unitKey. */
export function scheduleReport(input: ReportInput): ReportTable {
  const all = layOutSchedule(input.shootingSchedule ?? [], scheduleScenes(input));
  const one = input.part !== undefined;
  const days = one ? all.days.filter((d) => unitKey(d.day.unit) === input.part) : all.days;
  // A scene on no day belongs to no unit.
  const unscheduled = one ? [] : all.unscheduled;
  // Columns only a schedule with more than one unit, or more than one episode, has.
  const units = all.days.some((d) => d.day.unit);
  const episodes = all.days.some((d) => d.scenes.some((s) => s.episode));
  const cells = (day: string, date: string, unit: string, episode: string, rest: string[]) =>
    [day, date, ...(units ? [unit] : []), ...(episodes ? [episode] : []), ...rest];
  const row = (day: string, date: string, unit: string, s: ScheduleScene) => cells(day, date, unit, s.episode ?? input.title ?? '', [
    s.number, [s.prefix, s.location].filter(Boolean).join(' '), s.timeOfDay, formatEighths(s.eighths), s.cast.join(', '),
  ]);
  const rows: Array<Array<string | number>> = [];
  for (const d of days) {
    const name = shootDayName(d);
    const unit = unitName(d.day.unit);
    for (const strip of d.strips) {
      rows.push(strip.kind === 'scene' ? row(name, d.day.date, unit, strip.scene)
        : cells(name, d.day.date, unit, '', [t('messages:reports.schedule.banner'), strip.text, '', '', '']));
    }
    rows.push(cells(name, d.day.date, unit, '', [t('messages:reports.schedule.dayTotal'), '', '', formatEighths(d.eighths), '']));
  }
  for (const scene of unscheduled) rows.push(row(t('messages:reports.schedule.unscheduled'), '', '', scene));
  const total = days.reduce((n, d) => n + d.eighths, 0);
  return {
    title: [t('messages:reports.schedule.label'), one && units ? unitName(days[0]?.day.unit) : ''].filter(Boolean).join(' · '),
    summary: t('messages:reports.schedule.summary', {
      days: days.length, pages: formatEighths(total), unscheduled: unscheduled.length,
    }),
    columns: [
      ...cells(t('messages:reports.schedule.columns.day'), t('messages:reports.schedule.columns.date'),
        t('tools:schedule.unit'), t('projects:seriesReports.columns.episode'), []),
      t('messages:reports.schedule.columns.scene'),
      t('messages:reports.schedule.columns.set'), t('messages:reports.schedule.columns.time'), t('messages:reports.schedule.columns.pages'),
      t('messages:reports.schedule.columns.cast'),
    ],
    rows,
  };
}

/** What a report on the schedule says while there are no shoot days: where to plan them. */
const noScheduleText = () => t('messages:reports.dayOutOfDays.noSchedule', { path: [t('menu:tools.tools'), t('menu:tools.analytics'), t('menu:tools.shootingSchedule').replace(/(…|\.\.\.)$/, '')].join(' > ') });

function conflictsReport(input: ReportInput): ReportTable {
  const { days } = layOutSchedule(input.shootingSchedule ?? [], scheduleScenes(input));
  const table = scheduleConflictsReport(days, input.productionContacts ?? []);
  return days.length ? table : { ...table, summary: noScheduleText() };
}

/** The cast against the shoot days, from the Shooting Schedule: who works when, and who is held between. */
function dayOutOfDaysReport(input: ReportInput): ReportTable {
  // Two units on one date are one day of a person's work.
  const days = calendarDays(layOutSchedule(input.shootingSchedule ?? [], scheduleScenes(input)).days);
  // A day is its number, with its name and date when it has them: names can repeat ("Mon"), numbers cannot.
  const label = (group: (typeof days)[number]) => [
    group.map((d) => [d.day.unit ? `${d.day.unit} ${d.number}` : String(d.number), d.day.label].filter(Boolean).join(' · ')).join(' + '),
    group[0].day.date,
  ].filter(Boolean).join(' · ');
  const people = dayOutOfDays(days.map((group) => new Set(group.flatMap((d) => d.scenes.flatMap((scene) => scene.cast)))));
  const empty = days.filter((group) => group.every((d) => d.scenes.length === 0)).length;
  const summary = days.length === 0
    ? noScheduleText()
    : [
      t('messages:reports.dayOutOfDays.summary', { cast: plural(people.length, 'castMember'), days: plural(days.length, 'shootDay') }),
      ...(empty ? [plural(empty, 'emptyDay')] : []),
    ].join(' · ');
  return {
    title: t('messages:reports.dayOutOfDays.label'),
    summary,
    columns: [
      '#', t('messages:reports.schedule.columns.cast'),
      ...days.map(label),
      t('messages:reports.dayOutOfDays.columns.work'), t('messages:reports.dayOutOfDays.columns.hold'),
      t('messages:reports.dayOutOfDays.columns.total'), t('messages:reports.dayOutOfDays.columns.start'),
      t('messages:reports.dayOutOfDays.columns.finish'),
    ],
    rows: people.map((p, i) => [
      i + 1, p.name, ...p.codes, p.work, p.hold, p.work + p.hold, label(days[p.first]), label(days[p.last]),
    ]),
    repeatColumns: 2,
  };
}

/** The budget's days, from the Shooting Schedule and the other episodes'. */
const daysOf = (input: ReportInput) =>
  ownEpisodeDays({ scriptId: input.scriptId ?? '', days: input.shootingSchedule ?? [], scenes: scheduleScenes(input), budget: null }, input.otherEpisodes ?? []);

function tagBreakdownReport(input: ReportInput): ReportTable {
  const scenes = collectReportScenes(input.doc, input.timing);
  const categories = new Map(input.tagCategories.map((c) => [c.id, c]));
  const order = new Map(input.tagCategories.map((c, i) => [c.id, i]));
  const scenesFor = (tagId: string) => scenes.filter((s) => s.tagIds.has(tagId)).map((s) => s.number);
  // The same element tagged twice is one item on a breakdown sheet.
  const seen = new Map<string, { item: TagItem; scenes: Set<string> }>();
  for (const tag of input.tags) {
    const name = (tag.name || tag.text || '').trim();
    if (!name) continue;
    const key = `${tag.categoryId}\u0000${name.toUpperCase()}`;
    const entry = seen.get(key) ?? { item: tag, scenes: new Set<string>() };
    for (const n of scenesFor(tag.id)) entry.scenes.add(n);
    seen.set(key, entry);
  }
  const rows = [...seen.values()]
    .sort((a, b) => (order.get(a.item.categoryId) ?? 999) - (order.get(b.item.categoryId) ?? 999)
      || (a.item.name || a.item.text).localeCompare(b.item.name || b.item.text))
    .map(({ item, scenes: sceneSet }) => [
      categories.get(item.categoryId)?.name ?? item.categoryId,
      (item.name || item.text).trim(),
      sceneSet.size,
      [...sceneSet].join(', '),
      plainText(item.notes ?? ''),
    ]);
  return {
    title: t('messages:reports.breakdown.label'),
    summary: t('messages:reports.breakdown.summary', {
      items: plural(rows.length, 'taggedItem'),
      categories: plural(new Set(rows.map((r) => r[0])).size, 'category'),
    }),
    columns: [
      t('messages:reports.breakdown.columns.category'), t('messages:reports.breakdown.columns.item'), t('messages:reports.breakdown.columns.scenes'), t('messages:reports.breakdown.columns.sceneNumbers'), t('messages:reports.breakdown.columns.notes'),
    ],
    rows,
  };
}

const isResolved = (n: ReportNote) => n.resolved === true;
const repliesOf = (n: ReportNote) => (Array.isArray(n.replies) ? n.replies : []);

/**
 * Write `@Jane_Doe` as "@Jane Doe" when Jane Doe has written in, been
 * assigned or resolved any of these notes. A mention is stored as one word;
 * on paper it reads as the name. Anything else is left as typed.
 */
export function mentionsAsNames(notes: ReportNote[]): (text: string) => string {
  const people = new Map<string, string>();
  const add = (name: string | undefined) => {
    const n = (name ?? '').trim().replace(/\s+/g, ' ');
    if (n && !people.has(n.toLowerCase())) people.set(n.toLowerCase(), n);
  };
  for (const n of notes) {
    if (!isReaderNote(n)) add(n.author);
    add(n.assignee); add(n.resolvedBy);
    for (const r of repliesOf(n)) if (!isReaderReply(r)) add(r.author);
  }
  return (text) => text.replace(/@(\S+)/g, (token, word: string) => {
    const trimmed = word.replace(/[.,;:!?)]+$/, '');
    for (const candidate of [word, trimmed]) {
      const person = candidate && people.get(candidate.replace(/_/g, ' ').toLowerCase());
      if (person) return `@${person}${word.slice(candidate.length)}`;
    }
    return token;
  });
}

/** Who wrote it, marked when that is only the name a reader of a shared copy gave. */
const writtenBy = (author: string | undefined, reader: boolean) =>
  [author, reader && t('collab:notes.readerBadge')].filter(Boolean).join(' · ');

/** Who wrote a note, as the reports print it. */
export const noteAuthorText = (note: ReportNote) => writtenBy(note.author, isReaderNote(note));

/** A date as a report prints it: the day, which sorts as text. */
const reportDate = (iso: string | undefined) => (iso ?? '').slice(0, 10);

/** Whether a note is open, or resolved with who and when. */
export function noteStatusText(note: ReportNote): string {
  if (!isResolved(note)) return t('messages:reports.notes.open');
  const status = note.resolvedBy
    ? t('messages:reports.notes.resolvedBy', { name: note.resolvedBy })
    : t('messages:reports.notes.resolved');
  return note.resolvedAt ? t('messages:reports.notes.resolvedAt', { status, date: reportDate(note.resolvedAt) }) : status;
}

/** A note's text as the reports print it, with mentions as names. */
export const plainNoteText = (input: ReportInput) => mentionsAsNames([...(input.notes ?? []), ...(input.generalNotes ?? [])]);

/** The scene a top-level node is in; null before the first heading. */
export function sceneAtNode(scenes: readonly ReportScene[], nodeIndex: number): ReportScene | null {
  let found: ReportScene | null = null;
  for (const scene of scenes) {
    if (scene.nodeIndex > nodeIndex) break;
    found = scene;
  }
  return found;
}

/**
 * Every note and its replies, one row each: the note numbered 1, 2, 3… in
 * script order with its scene, its replies 1.1, 1.2… under it. General notes
 * follow, then any note whose highlight is no longer in the script.
 */
function buildNotesReport(input: ReportInput, openOnly: boolean): ReportTable {
  const scenes = collectReportScenes(input.doc, input.timing);
  const anchors = noteAnchors(input.doc);

  type Entry = { note: ReportNote; scene: string; on: string; order: number };
  const anchored: Entry[] = [];
  const orphaned: Entry[] = [];
  (input.notes ?? []).forEach((note, i) => {
    const at = anchors.get(note.id)?.nodeIndex;
    const on = singleLine(note.anchorText ?? '').trim();
    if (at === undefined) {
      orphaned.push({ note, scene: '', on, order: i });
    } else {
      anchored.push({ note, scene: sceneAtNode(scenes, at)?.number ?? '', on, order: at * 1e6 + i });
    }
  });
  anchored.sort((a, b) => a.order - b.order);
  const general: Entry[] = (input.generalNotes ?? []).map((note, i) => ({
    note, scene: t('messages:reports.notes.general'), on: singleLine(note.title ?? '').trim(), order: i,
  }));

  const all = [...anchored, ...general, ...orphaned];
  const text = mentionsAsNames(all.map((e) => e.note));
  const listed = openOnly ? all.filter((e) => !isResolved(e.note)) : all;
  const rows: Array<Array<string | number>> = [];
  let replyCount = 0;
  listed.forEach((entry, i) => {
    const n = i + 1;
    const { note } = entry;
    rows.push([String(n), entry.scene, entry.on, noteAuthorText(note), text(note.content), noteStatusText(note), note.assignee ?? '', reportDate(note.createdAt)]);
    repliesOf(note).forEach((r, k) => {
      replyCount++;
      rows.push([`${n}.${k + 1}`, '', '', writtenBy(r.author, isReaderReply(r)), text(r.content ?? ''), '', '', reportDate(r.createdAt)]);
    });
  });

  const resolved = all.filter((e) => isResolved(e.note)).length;
  const replies = plural(replyCount, 'reply');
  return {
    title: openOnly ? t('messages:reports.openNotes.title') : t('messages:reports.notes.title'),
    summary: openOnly
      ? t('messages:reports.openNotes.summary', { notes: plural(listed.length, 'openNote'), replies })
      : t('messages:reports.notes.summary', { notes: plural(all.length, 'note'), open: all.length - resolved, resolved, replies }),
    columns: [
      t('messages:reports.notes.columns.number'), t('messages:reports.notes.columns.scene'), t('messages:reports.notes.columns.on'), t('messages:reports.notes.columns.from'), t('messages:reports.notes.columns.comment'), t('messages:reports.notes.columns.status'), t('messages:reports.notes.columns.assignedTo'), t('messages:reports.notes.columns.date'),
    ],
    rows,
  };
}

/** Pure table projection shared by the navigation dialog and production reports. */
export function healthFindingMessage(finding: HealthFinding): string {
  const { length } = finding;
  // Past the target but inside what contests accept is the lighter warning.
  const level = length && length.looseMaxPages !== undefined ? lengthLevel(length, length.pages) : 'ok';
  const suffix = level === 'loose' ? 'Loose' : level === 'beyond' ? 'Beyond' : '';
  return t(`tools:scriptHealth.${finding.check}${suffix}` as `tools:scriptHealth.${HealthFinding['check']}`, { reference: finding.reference, total: finding.total, names: finding.names && formatList(finding.names), images: finding.images,
    lines: finding.lines, pages: finding.pages !== undefined && formatNumber(finding.pages), ...length });
}

export function scriptHealthReport(findings: readonly HealthFinding[], dialogueChecks = true): ReportTable {
  return {
    title: t('tools:scriptHealth.title'),
    summary: [t('tools:scriptHealth.intro'), ...(!dialogueChecks ? [t('tools:scriptHealth.dialogueSkipped')] : []),
      t('tools:scriptHealth.summary', { count: findings.length }), t('tools:scriptHealth.excerpts')].join(' '),
    columns: [t('tools:scriptHealth.scene'), t('messages:reports.scenes.columns.heading'), t('tools:scriptHealth.finding'), t('tools:scriptHealth.excerpt')],
    rows: findings.map(finding => [finding.sceneNumber ?? '', finding.scene ?? t('tools:scriptHealth.noScene'),
      healthFindingMessage(finding), finding.excerpt]),
  };
}

// Labels and descriptions are getters: looked up when the dialog reads them, so they follow the interface language.
export const BUILT_IN_REPORTS: BuiltInReport[] = [
  { id: 'script-health', get label() { return t('tools:scriptHealth.title'); }, get description() { return t('tools:scriptHealth.intro'); }, build: input => {
    if (!input.healthFindings) throw new Error(t('tools:scriptHealth.requiresScript'));
    return scriptHealthReport(input.healthFindings, input.healthDialogueChecks);
  } },
  { id: 'chapter-lengths', get label() { return t('messages:reports.chapterLengths.label'); }, get description() { return t('messages:reports.chapterLengths.description'); }, build: (input) => chapterLengthsReport(input), printedPages: true,
    appliesTo: (_doc, template) => isProse(template) },
  { id: 'sentence-runs', get label() { return t('messages:reports.sentenceRuns.label'); }, get description() { return t('messages:reports.sentenceRuns.description'); }, build: (input) => sentenceRunsReport(input), printedPages: true,
    appliesTo: (_doc, template) => isProse(template) },
  { id: 'dialogue-tags', get label() { return t('messages:reports.dialogueTags.label'); }, get description() { return t('messages:reports.dialogueTags.description'); }, build: (input) => dialogueTagsReport(input), printedPages: true,
    appliesTo: (_doc, template) => isProse(template) },
  { id: 'scenes', get label() { return t('messages:reports.scenes.label'); }, get description() { return t('messages:reports.scenes.description'); }, build: sceneReport },
  { id: 'characters', get label() { return t('messages:reports.characters.label'); }, get description() { return t('messages:reports.characters.description'); }, build: characterReport },
  { id: 'character-voices', get label() { return t('messages:reports.characterVoices.label'); }, get description() { return t('messages:reports.characterVoices.description'); }, build: (input) => characterVoicesReport(input) },
  { id: 'character-arcs', get label() { return t('messages:reports.characterArcs.label'); }, get description() { return t('messages:reports.characterArcs.description'); }, build: (input) => characterArcsReport(input) },
  { id: 'plotlines', get label() { return t('messages:reports.plotlines.label'); }, get description() { return t('messages:reports.plotlines.description'); }, build: (input) => plotlineBalanceReport(input) },
  { id: 'want-and-need', get label() { return t('story:characters.desire.title'); }, get description() { return t('messages:reports.wantAndNeed.description'); }, build: (input) => wantAndNeedReport(input) },
  { id: 'who-knows-what', get label() { return t('story:storyBible.report.label'); }, get description() { return t('story:storyBible.report.description'); }, build: (input) => knowledgeReport(input.knowledge ?? []) },
  { id: 'story-questions', get label() { return t('story:storyBible.question.report.label'); }, get description() { return t('story:storyBible.question.report.description'); }, build: (input) => questionsReport(input.knowledge ?? []) },
  { id: 'locations', get label() { return t('messages:reports.locations.label'); }, get description() { return t('messages:reports.locations.description'); }, build: locationReport },
  { id: 'cast', get label() { return t('messages:reports.cast.label'); }, get description() { return t('messages:reports.cast.description'); }, build: castReport },
  { id: 'actor-scene', get label() { return t('messages:reports.actorScene.label'); }, get description() { return t('messages:reports.actorScene.description'); }, build: (input) => actorSceneReport(input), printedPages: true,
    parts: () => actorSceneParts(), get whole() { return t('messages:reports.actorScene.everyPage'); }, appliesTo: (_doc, template) => template.scriptTypeGroup === 'Stage' },
  { id: 'representation', get label() { return t('messages:reports.representation.label'); }, get description() { return t('messages:reports.representation.description'); }, build: (input) => representationReport(input) },
  { id: 'first-appearances', get label() { return t('messages:reports.firstAppearances.label'); }, get description() { return t('messages:reports.firstAppearances.description'); }, build: (input) => firstAppearancesReport(input) },
  { id: 'first-pages', get label() { return t('messages:reports.firstPages.label'); }, get description() { return t('messages:reports.firstPages.description'); }, build: (input) => firstPagesReport(input), printedPages: true,
    appliesTo: (_doc, template) => template.rules.character?.enabled !== false },
  { id: 'schedule', get label() { return t('messages:reports.schedule.label'); }, get description() { return t('messages:reports.schedule.description'); }, build: scheduleReport },
  { id: 'day-out-of-days', get label() { return t('messages:reports.dayOutOfDays.label'); }, get description() { return t('messages:reports.dayOutOfDays.description'); }, build: dayOutOfDaysReport },
  { id: 'schedule-conflicts', get label() { return t('messages:reports.conflicts.label'); }, get description() { return t('messages:reports.conflicts.description'); }, build: conflictsReport },
  { id: 'take-log', get label() { return t('tools:shootLog.takeLog'); }, get description() { return t('tools:shootLog.takeLogDescription'); }, build: (input) => takeLogReport(input), parts: (input) => takeLogParts(input) },
  { id: 'line-notes', get label() { return t('tools:lineNotes.title'); }, get description() { return t('tools:lineNotes.reportDescription'); }, build: (input) => lineNotesReport(input), parts: (input) => lineNotesParts(input), printedPages: true },
  { id: 'cue-sheet', get label() { return t('tools:promptBook.cueSheet'); }, get description() { return t('tools:promptBook.cueSheetDescription'); }, build: (input) => cueSheetReport(input), parts: (input) => cueSheetParts(input), printedPages: true,
    appliesTo: (_doc, template) => isStageFormat(template) },
  { id: 'blocking', get label() { return t('tools:promptBook.blocking'); }, get description() { return t('tools:promptBook.blockingDescription'); }, build: (input) => blockingReport(input), printedPages: true,
    appliesTo: (_doc, template) => isStageFormat(template) },
  { id: 'budget', get label() { return t('tools:budget.title'); }, get description() { return t('tools:budget.reportDescription'); }, build: (input) => topSheet(input.budget ?? startingBudget(), daysOf(input)) },
  { id: 'budget-detail', get label() { return t('tools:budget.detailTitle'); }, get description() { return t('tools:budget.detailDescription'); }, build: (input) => budgetDetail(input.budget ?? startingBudget(), daysOf(input)) },
  {
    id: 'budget-cash-flow', get label() { return t('tools:budget.cashFlowTitle'); }, get description() { return t('tools:budget.cashFlowDescription'); },
    build: (input) => cashFlowTable(input.budget ?? startingBudget(), daysOf(input)),
  },
  { id: 'distribution', get label() { return t('tools:distribution.reportTitle'); }, get description() { return t('tools:distribution.reportDescription'); }, build: (input) => distributionReport(input.distribution) },
  { id: 'distribution-log', get label() { return t('tools:distribution.logTitle'); }, get description() { return t('tools:distribution.logDescription'); }, build: (input) => distributionLogReport(input.distribution) },
  { id: 'breakdown', get label() { return t('messages:reports.breakdown.label'); }, get description() { return t('messages:reports.breakdown.description'); }, build: tagBreakdownReport },
  { id: 'departments', get label() { return t('messages:reports.departments.label'); }, get description() { return t('messages:reports.departments.description'); }, build: (input) => departmentBreakdownReport(input), parts: (input) => departmentsWithItems(input) },
  { id: 'intimacy-stunts', get label() { return t('messages:reports.intimacyStunts.label'); }, get description() { return t('messages:reports.intimacyStunts.description'); }, build: (input) => intimacyStuntReport(input) },
  { id: 'clearance', get label() { return t('messages:reports.clearance.label'); }, get description() { return t('messages:reports.clearance.description'); }, build: (input) => clearanceReport(input), parts: (input) => clearanceParts(input) },
  { id: 'music-cue-sheet', get label() { return t('tools:musicCues.sheet'); }, get description() { return t('tools:musicCues.about'); }, build: (input) => musicCueSheetReport(input.musicCueSheet ?? null),
    appliesTo: (_doc, template) => hasMusicCues(template) },
  { id: 'costly-scenes', get label() { return t('messages:reports.costlyScenes.label'); }, get description() { return t('messages:reports.costlyScenes.description'); }, build: (input) => costlyScenesReport(input), parts: (input) => costlyScenesParts(input), printedPages: true },
  { id: 'environment', get label() { return t('messages:reports.environment.label'); }, get description() { return t('messages:reports.environment.description'); }, build: (input) => environmentReport(input), parts: (input) => environmentParts(input), printedPages: true,
    appliesTo: (_doc, template) => isFilmed(template) },
  { id: 'clearance', get label() { return t('messages:reports.clearance.label'); }, get description() { return t('messages:reports.clearance.description'); }, build: (input) => clearanceReport(input), parts: (input) => clearanceParts(input), printedPages: true },
  { id: 'scene-status', get label() { return t('messages:reports.sceneStatus.label'); }, get description() { return t('messages:reports.sceneStatus.description'); }, build: (input) => sceneStatusReport(input) },
  { id: 'writer-split', get label() { return t('story:writerSplit.title'); }, get description() { return t('messages:reports.writerSplit.description'); }, build: (input) => writerSplitReport(input), parts: (input) => writerSplitParts(input) },
  { id: 'tone-meeting', get label() { return t('messages:reports.toneMeeting.label'); }, get description() { return t('messages:reports.toneMeeting.description'); }, build: (input) => toneMeetingReport(input), parts: (input) => toneMeetingParts(input) },
  { id: 'omitted-scenes', get label() { return t('messages:reports.omitted.label'); }, get description() { return t('messages:reports.omitted.description'); }, build: omittedScenesReport },
  { id: 'story-days', get label() { return t('messages:reports.storyDays.label'); }, get description() { return t('messages:reports.storyDays.description'); }, build: (input) => storyDaysReport(input) },
  { id: 'character-ages', get label() { return t('messages:reports.characterAges.label'); }, get description() { return t('messages:reports.characterAges.description'); }, build: (input) => characterAgesReport(input) },
  { id: 'shot-list', get label() { return t('messages:reports.shotList.label'); }, get description() { return t('messages:reports.shotList.description'); }, build: (input) => shotListReport(input) },
  { id: 'word-usage', get label() { return t('messages:reports.wordUsage.label'); }, get description() { return t('messages:reports.wordUsage.description'); }, build: (input) => wordUsageReport(input) },
  { id: 'bechdel', get label() { return t('messages:reports.bechdel.label'); }, get description() { return t('messages:reports.bechdel.description'); }, build: (input) => bechdelReport(input) },
  { id: 'repeated-phrases', get label() { return t('messages:reports.repeatedPhrases.label'); }, get description() { return t('messages:reports.repeatedPhrases.description'); }, build: (input) => repeatedPhrasesReport(input) },
  { id: 'musical-numbers', get label() { return t('messages:reports.musicalNumbers.label'); }, get description() { return t('messages:reports.musicalNumbers.description'); }, build: musicalNumbersReport,
    appliesTo: (doc, template) => template.id === MUSICAL_ID || collectMusicalNumbers(doc).length > 0 },
  { id: 'episodes', get label() { return t('messages:reports.episodes.label'); }, get description() { return t('messages:reports.episodes.description'); }, build: (input) => episodesReport(input),
    appliesTo: (doc, template) => isEpisodeFormat(template) || hasEpisodeMarkers(doc) },
  { id: 'branches', get label() { return t('story:branches.report.label'); }, get description() { return t('story:branches.report.description'); }, build: (input) => branchesReport(input),
    appliesTo: (doc, template) => isInteractiveFormat(template) || hasBranches(doc) },
  { id: 'elements', get label() { return t('messages:reports.elements.label'); }, get description() { return t('messages:reports.elements.description'); }, build: elementReport },
  { id: 'text', get label() { return t('messages:reports.text.label'); }, get description() { return t('messages:reports.text.description'); }, build: textReport },
  { id: 'notes', get label() { return t('messages:reports.notes.label'); }, get description() { return t('messages:reports.notes.description'); }, build: (input) => buildNotesReport(input, false) },
  { id: 'open-notes', get label() { return t('messages:reports.openNotes.label'); }, get description() { return t('messages:reports.openNotes.description'); }, build: (input) => buildNotesReport(input, true) },
  { id: 'content-notes', get label() { return t('messages:reports.contentNotes.label'); }, get description() { return t('messages:reports.contentNotes.description'); }, build: (input) => contentNotesReport(input) },
];

/** The built-in reports that fit this script, in menu order. */
export function reportsFor(doc: JSONContent, template: ReportTemplate | string): BuiltInReport[] {
  const tpl = typeof template === 'string' ? { id: template, rules: {} } : template;
  return BUILT_IN_REPORTS.filter((r) => !r.appliesTo || r.appliesTo(doc, tpl));
}

/** The format a report list is chosen for; a bare id has no rules to go by. */
export type ReportTemplate = Pick<FormattingTemplate, 'id' | 'rules' | 'scriptTypeGroup'>;

// ── Output ──────────────────────────────────────────────────────────────────

/** A report picture's box in the PDF, in points: 16:9, the shape of most frames. */
const REPORT_IMAGE_W = 88;
const REPORT_IMAGE_H = 49.5;
/** What a cell with a bar keeps clear for its figure, in points. */
const BAR_FIGURE = 40;

type ReportPicture = { dataUrl: string; width: number; height: number };

/** Every picture the tables name, loaded once; one that will not load is left out. */
async function loadReportImages(tables: ReportTable[]): Promise<Map<string, ReportPicture | null>> {
  const urls = new Set(tables.flatMap((table) => (table.rowImages ?? []).filter((u): u is string => !!u)));
  const out = new Map<string, ReportPicture | null>();
  if (urls.size === 0) return out;
  const { loadImageData } = await import('./imageAsset');
  await Promise.all([...urls].map(async (url) => {
    try {
      out.set(url, await loadImageData(url));
    } catch (err) {
      console.warn('[reports] could not load a picture for the PDF', err);
      out.set(url, null);
    }
  }));
  return out;
}

/** A picture fitted inside the report's picture box, centred. */
function drawReportImage(pdf: import('jspdf').jsPDF, picture: ReportPicture | null, x: number, y: number): void {
  if (!picture || picture.width <= 0 || picture.height <= 0) return;
  const scale = Math.min(REPORT_IMAGE_W / picture.width, REPORT_IMAGE_H / picture.height);
  const w = picture.width * scale;
  const h = picture.height * scale;
  try {
    pdf.addImage(picture.dataUrl, 'PNG', x + (REPORT_IMAGE_W - w) / 2, y + (REPORT_IMAGE_H - h) / 2, w, h);
  } catch (err) {
    console.warn('[reports] could not draw a picture in the PDF', err);
  }
}

/** Whether a cell is a figure of a table that formats its numbers. */
export const isFigure = (table: ReportTable, value: string | number): value is number => !!table.numberFormat && typeof value === 'number';

/** How long a cell's bar is, from 0 to 1 of the longest; null for a cell without one. */
export function barShare(table: ReportTable, value: string | number, column: number): number | null {
  if (column !== table.barColumn || !isFigure(table, value)) return null;
  const longest = table.rows.reduce((most, row) => (typeof row[column] === 'number' ? Math.max(most, row[column]) : most), 0);
  return longest > 0 ? Math.max(0, value / longest) : 0;
}

/** A cell as the preview shows it, without its money while the writer hides amounts. */
export function reportCellText(table: ReportTable, value: string | number, hideMoney = false): string {
  const hide = hideMoney && !!table.money;
  if (isFigure(table, value)) return hide ? HIDDEN_AMOUNT : formatNumber(value, table.numberFormat);
  const text = String(value ?? '');
  // Longest first: "$5" is also the start of "$500".
  return hide ? [...table.money!].sort((a, b) => b.length - a.length).reduce((s, amount) => s.replaceAll(amount, HIDDEN_AMOUNT), text) : text;
}

/**
 * A cell as the PDF can print it: its standard font has no narrow or
 * non-breaking space, which French and others group digits with, and only
 * Western digits.
 */
const pdfCellText = (table: ReportTable, value: string | number): string => (isFigure(table, value)
  ? formatNumber(value, { ...table.numberFormat, numberingSystem: 'latn' }).replace(/[\u00a0\u202f]/g, ' ').replace(/\u2212/g, '-').replace(/[\u200e\u200f\u061c]/g, '')
  : String(value ?? ''));

/**
 * A report as CSV: RFC 4180 quoting, CRLF line ends, and a byte-order mark so
 * Excel opens it as UTF-8 rather than mangling every accented name.
 */
export function reportToCsv(table: ReportTable): string {
  const cell = (v: string | number) => {
    const s = String(v ?? '');
    return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // A cell that opens with = + - @ is run as a formula by spreadsheets; a
  // character name cannot be allowed to do that.
  const safe = (v: string | number) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
  const notes = table.notes?.length ? [[], ...table.notes.map((note) => [note])] : [];
  const lines = [table.columns, ...table.rows, ...notes].map((row) => row.map((v) => cell(safe(v))).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/**
 * A report as a PDF table, landscape unless it asks for upright pages, wrapped to the page and repeating its
 * header on every page. A table too wide for the page, and that names columns
 * to repeat, is split into vertical sections that follow each other, each
 * with those leading columns again.
 */
/**
 * The tables as a PDF, one after another. A call sheet is several tables on
 * one page; a report is one.
 */
export async function reportToPdf(
  tables: ReportTable | ReportTable[], scriptTitle: string, language: string | null = null, tagged = false,
): Promise<Uint8Array> {
  const { default: jsPDF } = await import('jspdf');
  const { tagPdf, untaggedPdf } = await import('./pdfTags');
  type PdfElement = import('./pdfTags').PdfElement;
  const { setDocumentInfo } = await import('./pdfDocumentInfo');
  const pdf = new jsPDF({ unit: 'pt', format: 'letter', orientation: (Array.isArray(tables) ? tables[0] : tables)?.portrait ? 'portrait' : 'landscape' });
  const fileTitle = [(Array.isArray(tables) ? tables[0]?.title : tables.title) ?? '', scriptTitle].filter(Boolean).join(' — ');
  // Tagged as tables (utils/pdfTags): a screen reader reads each heading, then
  // the table with its column headers; the header repeated on later pages,
  // the row shading and the page numbers are skipped.
  const tags = tagged ? tagPdf(pdf, { language, title: fileTitle }) : untaggedPdf(pdf);
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 36;
  const usable = pageW - margin * 2;
  const fontSize = 8.5;
  const lineH = fontSize * 1.25;
  const pad = 3;

  const list = Array.isArray(tables) ? tables : [tables];
  const pictures = await loadReportImages(list);

  let y = margin;
  list.forEach((table, index) => {
    // Pictures sit in their own column before the first, the same on every section.
    const imgW = table.rowImages ? REPORT_IMAGE_W + pad * 2 : 0;
    const imgLines = table.rowImages ? Math.ceil((REPORT_IMAGE_H + pad * 2) / lineH) : 0;
    const textUsable = usable - imgW;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(fontSize);
    // Columns share the width by how much they hold, within limits, so a
    // heading column gets room and a count column does not hog it.
    const measure = (s: string) => pdf.getTextWidth(s);
    const repeat = Math.max(0, Math.min(Math.floor(table.repeatColumns ?? 0) || 0, table.columns.length - 1));
    // A table that repeats columns may be split, so its headers wrap between
    // words and its values are kept whole, with a point of slack against
    // rounding. Every other table keeps the widths it always had.
    const shares = !repeat && table.columnShares?.length === table.columns.length ? table.columnShares : null;
    const natural = table.columns.map((col, c) => {
      if (shares) return shares[c];
      const header = repeat ? Math.max(...col.split(/\s+/).map(measure)) : measure(col);
      const widest = Math.max(header, ...table.rows.slice(0, 200).map((r) => measure(pdfCellText(table, r[c]))));
      return Math.min(Math.max(widest + pad * 2 + (repeat ? 1 : 0), 36), textUsable * 0.4);
    });
    const sum = (cols: number[]) => cols.reduce((n, c) => n + natural[c], 0);
    const all = table.columns.map((_, c) => c);
    if (table.textColumn !== undefined && !repeat && !shares && natural[table.textColumn] !== undefined) {
      // The others keep their width and a tenth more, for headers are bold; it never takes less than a fifth of the page.
      const text = table.textColumn;
      const left = textUsable / 1.1 - sum(all.filter((c) => c !== text));
      natural[text] = Math.min(natural[text], Math.max(left, textUsable / 5));
    }
    const lead = all.slice(0, repeat);
    const split = lead.length > 0 && sum(all) > textUsable;
    if (split) {
      // Repeated columns take at most a third of the page, so each section has room for the rest.
      const leadScale = Math.min(1, textUsable / 3 / sum(lead));
      lead.forEach((c) => { natural[c] *= leadScale; });
    }
    const sections: number[][] = [];
    if (!split) {
      sections.push(all);
    } else {
      let part: number[] = [];
      for (const c of all.slice(lead.length)) {
        if (part.length && sum([...lead, ...part, c]) > textUsable) {
          sections.push([...lead, ...part]);
          part = [];
        }
        part.push(c);
      }
      sections.push([...lead, ...part]);
    }

    const wrap = (text: string, width: number): string[] =>
      pdf.splitTextToSize(text, Math.max(8, width - pad * 2)) as string[];

    // The summary is printed whole once, up to a page of it; the header repeated on later pages has its first line.
    const summaryLineH = 9 * 1.2;
    pdf.setFontSize(9);
    const sub = [index === 0 ? scriptTitle : '', table.summary].filter(Boolean).join(' — ');
    const cutLines = (lines: string[], most: number) => (lines.length > most ? [...lines.slice(0, most - 1), `${lines[most - 1]}…`] : lines);
    const summary = cutLines(sub ? pdf.splitTextToSize(sub, usable) as string[] : [], Math.floor((pageH - margin * 2 - 90) / summaryLineH));
    pdf.setFontSize(fontSize);

    sections.forEach((cols, section) => {
      // One section fills the width, as a table always has; sections of a split table keep their natural widths.
      const scale = sections.length === 1 ? textUsable / sum(cols) : Math.min(1, textUsable / sum(cols));
      const widths = cols.map((c) => natural[c] * scale);
      const tableW = imgW + widths.reduce((a, b) => a + b, 0);
      // Read once: the heading and the column headers the first time they
      // are drawn; again at the top of each page they are only repeated.
      let readHeader = true;
      let tableElement: PdfElement | null = null;
      const header = () => {
        const read = readHeader;
        readHeader = false;
        const tagIf = (role: 'H1' | 'P', draw: () => void) => (read ? tags.tag(role, draw) : draw());
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(13);
        const headingY = y;
        tagIf(section === 0 ? 'H1' : 'P', () => pdf.text(table.title, margin, headingY + 12));
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9);
        const shown = read && section === 0 ? summary : cutLines(summary, 1);
        if (shown.length) tagIf('P', () => pdf.text(shown, margin, headingY + 26, { lineHeightFactor: summaryLineH / 9 }));
        y += 36 + Math.max(0, shown.length - 1) * summaryLineH;
        pdf.setFontSize(fontSize);
        pdf.setFont('helvetica', 'bold');
        const cells = cols.map((c, i) => wrap(table.columns[c], widths[i]));
        const h = Math.max(...cells.map((l) => l.length)) * lineH + pad * 2;
        pdf.setFillColor(235, 235, 235);
        pdf.rect(margin, y, tableW, h, 'F');
        let x = margin + imgW;
        if (read) {
          tableElement = tags.element('Table');
          tags.open(tableElement);
          tags.open(tags.element('TR'));
        }
        cells.forEach((lines, i) => {
          const draw = (left: number) => lines.forEach((line, k) => pdf.text(line, left + pad, y + pad + fontSize + k * lineH));
          const left = x;
          if (read) tags.tag('TH', () => draw(left), { scope: 'Column' });
          else draw(left);
          x += widths[i];
        });
        if (read) {
          tags.close();
          tags.close();
        }
        y += h;
        repeatedH = 36 + h;
        pdf.setFont('helvetica', 'normal');
      };
      // The header as later pages repeat it, with one line of summary: what a fresh page has to give up.
      let repeatedH = 0;
      const freshRoom = () => Math.floor((pageH - margin * 2 - repeatedH - pad * 2) / lineH);

      // A table after the first starts below the one before when its heading and a row fit.
      if (section > 0 || (index > 0 && y + 90 + Math.max(0, summary.length - 1) * summaryLineH > pageH - margin)) {
        pdf.addPage();
        y = margin;
      } else if (index > 0) {
        y += 18;
      }
      header();
      if (table.rows.length === 0) {
        const emptyY = y;
        tags.tag('P', () => pdf.text(t('messages:reports.nothing'), margin + pad, emptyY + pad + fontSize));
        y += lineH + pad * 2;
      }
      table.rows.forEach((row, r) => {
        let cells = cols.map((c, i) => wrap(pdfCellText(table, row[c]), widths[i]));
        // Each cell is one element, however many pages its lines run over.
        tags.open(tableElement!);
        tags.open(tags.element('TR'));
        const cellElements = cols.map(() => tags.element('TD'));
        tags.close();
        tags.close();
        // A row taller than a page (a long call-sheet note) carries on over the next;
        // one that would fit on a fresh page starts there instead of splitting.
        let started = false;
        const picture = table.rowImages?.[r] ? pictures.get(table.rowImages[r]!) ?? null : null;
        while (cells.length) {
          // The picture's row is never split: its first part is tall enough to hold it.
          const tallest = Math.max(1, started || !picture ? 0 : imgLines, ...cells.map((l) => l.length));
          const fit = Math.floor((pageH - margin - y - pad * 2) / lineH);
          if (fit < 1 || (!started && ((fit < tallest && tallest <= freshRoom()) || (picture !== null && fit < imgLines && imgLines <= freshRoom())))) {
            pdf.addPage();
            y = margin;
            header();
            continue;
          }
          const first = !started;
          started = true;
          const lines = Math.min(tallest, fit);
          const h = lines * lineH + pad * 2;
          if (r % 2 === 1) {
            pdf.setFillColor(248, 248, 248);
            pdf.rect(margin, y, tableW, h, 'F');
          }
          if (first && picture) drawReportImage(pdf, picture, margin + pad, y + pad);
          let x = margin + imgW;
          cells.forEach((cell, i) => {
            const left = x;
            const bar = first ? barShare(table, row[cols[i]], cols[i]) : null;
            if (bar) {
              pdf.setFillColor(150, 170, 200);
              pdf.rect(left + pad, y + pad + 1, bar * Math.max(0, widths[i] - pad * 3 - BAR_FIGURE), fontSize - 0.5, 'F');
            }
            tags.mark(cellElements[i], () => cell.slice(0, lines).forEach((line, k) => {
              const baseline = y + pad + fontSize + k * lineH;
              if (isFigure(table, row[cols[i]])) pdf.text(line, left + widths[i] - pad, baseline, { align: 'right' });
              else pdf.text(line, left + pad, baseline);
            }));
            x += widths[i];
          });
          y += h;
          cells = cells.some((cell) => cell.length > lines) ? cells.map((cell) => cell.slice(lines)) : [];
        }
      });
    });
    if (table.notes?.length) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      y += 8;
      for (const note of table.notes) {
        const lines = pdf.splitTextToSize(note, usable) as string[];
        if (y + lines.length * 12 > pageH - margin) {
          pdf.addPage();
          y = margin;
        }
        const top = y;
        tags.tag('P', () => lines.forEach((line, k) => pdf.text(line, margin, top + 9 + k * 12)));
        y += lines.length * 12 + 3;
      }
    }
  });

  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p);
    pdf.setFontSize(8);
    pdf.text(`${p} / ${pages}`, pageW - margin, pageH - 18, { align: 'right' });
  }
  if (tagged) setDocumentInfo(pdf, { title: fileTitle, author: '', language, encrypted: false });
  return new Uint8Array(pdf.output('arraybuffer'));
}
