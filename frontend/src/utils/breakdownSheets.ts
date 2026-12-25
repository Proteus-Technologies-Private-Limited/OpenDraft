/**
 * Breakdown sheets: the script broken down scene by scene, one page each, as
 * a production lists what every scene needs — where and when it is set, how
 * long it runs, who is in it and what they wear, and every element tagged in
 * it, by category.
 *
 * Built from what the script already records (Production Tags, Scene
 * Details, character profiles) and printed by the screenplay PDF exporter as
 * plain General lines, as the Outline export is (utils/storyExport), so every
 * language and face the exporter writes works here too.
 */
import type { JSONContent } from '@tiptap/react';
import type { PageLayout } from '../stores/editorStore';
import { collectReportScenes, formatEighths, scheduleScenes, type ReportInput, type ReportScene } from './scriptReports';
import { formatSceneDuration } from './scriptTiming';
import { blankLine, generalLine } from './storyExport';
import { readSceneDetails, SCENE_DETAILS_ATTR } from './sceneDetails';
import { ageLabel, ageOn, birthDates } from './characterAges';
import { reportSceneDates } from './characterAgesReport';
import { characterKey } from './nodeText';
import { t } from '../i18n';

/** A labelled line ("Location: HARBOUR OFFICE"), left out when there is nothing to say. */
const field = (label: string, value: string): JSONContent[] => (value.trim() ? [generalLine(`${label}: ${value.trim()}`)] : []);

/** The scene's cast, each person once: a cue with an extension and the same name in the action are one. */
export function sceneCast(scene: ReportScene, cast: string[]): string[] {
  // Someone who speaks under one cue ("SAM (YOUNG)") and is named in the action as SAM is one person, speaking.
  const speaking = new Set(scene.speakers.map(characterKey));
  return cast.filter((name) => scene.speakers.includes(name) || !speaking.has(characterKey(name)));
}

/**
 * Who is in the scene — as the Cast Report and the Shooting Schedule find
 * them: speakers first, then those there without a line (in the scene's
 * details, tagged as Cast, or named in the action) — each with the costumes
 * the scene gives them, and when a change happens.
 */
function castLines(scene: ReportScene, cast: string[], input: ReportInput, details: ReturnType<typeof readSceneDetails>, date: string | undefined): string[] {
  const profiles = new Map(input.characterProfiles.map((p) => [characterKey(p.name), p]));
  return sceneCast(scene, cast).map((name) => {
    // A cue's own extension ("SAM (YOUNG)") is part of who speaks, not of whose costumes these are.
    const key = characterKey(name);
    const costumes = (details.costumes[key] ?? []).flatMap((ref, i) => {
      const costume = profiles.get(key)?.costumes?.find((c) => c.id === ref.costumeId)?.name;
      if (!costume) return [];
      return [i > 0 && ref.when.trim() ? t('messages:breakdownSheets.changeWhen', { costume, when: ref.when.trim() }) : costume];
    });
    const named = scene.speakers.includes(name) ? name : t('messages:breakdownSheets.notSpeaking', { name });
    const age = ageOn(profiles.get(key)?.birthDate, date);
    const who = age ? `${named} · ${ageLabel(age)}` : named;
    return costumes.length ? t('messages:breakdownSheets.wearing', { name: who, costumes: costumes.join(', ') }) : who;
  });
}

/** The elements tagged in the scene, by category in the script's own order. Cast tags are the cast. */
export function taggedElements(scene: ReportScene, input: ReportInput): Array<{ id: string; category: string; items: string[] }> {
  const out: Array<{ id: string; category: string; items: string[] }> = [];
  for (const category of input.tagCategories) {
    if (category.id === 'cast') continue;
    // The same element tagged twice, in any case, is one item — as the Breakdown Report counts it.
    const items = [...new Map(input.tags
      .filter((tag) => tag.categoryId === category.id && scene.tagIds.has(tag.id))
      .map((tag) => (tag.name || tag.text).trim())
      .filter(Boolean)
      .map((name) => [name.toUpperCase(), name] as const)).values()];
    if (items.length) out.push({ id: category.id, category: category.name, items });
  }
  return out;
}

/** Every scene's sheet, each on its own page. */
export function breakdownSheetDocument(input: ReportInput, scriptTitle: string): JSONContent {
  const content: JSONContent[] = [];
  const casts = scheduleScenes(input).map((s) => s.cast);
  const scenes = collectReportScenes(input.doc, input.timing);
  const dates = reportSceneDates(input, scenes);
  // A year in a heading is printed only where it is used, for ages; a date typed for the scene always is.
  const anyBirth = birthDates(input.characterProfiles).size > 0;
  scenes.forEach((scene, i) => {
    const attrs = input.doc.content?.[scene.nodeIndex]?.attrs ?? {};
    const details = readSceneDetails(attrs[SCENE_DETAILS_ATTR]);
    const title = generalLine(t('messages:breakdownSheets.sheetTitle', { title: scriptTitle }).toUpperCase(), ['bold', 'underline']);
    content.push(i > 0 ? { ...title, attrs: { startsNewPage: true } } : title);
    content.push(blankLine());
    content.push(generalLine(`${scene.number}.  ${scene.heading}`, ['bold']));
    content.push(...field(t('messages:reports.locations.columns.intExt'), scene.prefix));
    content.push(...field(t('messages:breakdownSheets.location'), scene.location));
    content.push(...field(t('messages:breakdownSheets.timeOfDay'), scene.timeOfDay));
    // A date is worth a line where the writer gives one, or the heading does and ages use it; one carried from another scene is not.
    if (dates[i] && (dates[i].source === 'own' || (dates[i].source === 'heading' && anyBirth))) content.push(...field(t('story:sceneDetails.storyDate'), dates[i].date));
    content.push(...field(t('messages:breakdownSheets.length'), t('messages:breakdownSheets.lengthValue', {
      pages: formatEighths(scene.eighths), time: formatSceneDuration(scene.seconds),
    })));
    content.push(...field(t('messages:breakdownSheets.synopsis'), typeof attrs.synopsis === 'string' ? attrs.synopsis : ''));
    content.push(...field(t('messages:breakdownSheets.setting'), details.setting));

    const cast = castLines(scene, casts[i] ?? scene.speakers, input, details, dates[i]?.date);
    const tagged = taggedElements(scene, input);
    const sections = [
      ...(cast.length ? [{ category: t('messages:breakdownSheets.cast'), items: cast }] : []),
      ...tagged,
    ];
    for (const section of sections) {
      content.push(blankLine());
      content.push(generalLine(section.category.toUpperCase(), ['bold']));
      for (const item of section.items) content.push(generalLine(`• ${item}`));
    }
    // Anything tagged, Cast tags included, is something tagged.
    if (scene.tagIds.size === 0) {
      content.push(blankLine());
      content.push(generalLine(t('messages:breakdownSheets.nothingTagged'), ['italic']));
    }
  });
  return { type: 'doc', content };
}

/** The script's page without its header and footer, which belong to the script, not to its breakdown. */
export function breakdownLayout(base: PageLayout): PageLayout {
  const empty = { left: '', center: '', right: '' };
  return { ...base, headerContent: empty, footerContent: empty };
}
