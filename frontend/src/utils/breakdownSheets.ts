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
import { collectReportScenes, formatEighths, type ReportInput, type ReportScene } from './scriptReports';
import { formatSceneDuration } from './scriptTiming';
import { blankLine, generalLine } from './storyExport';
import { readSceneDetails, SCENE_DETAILS_ATTR } from './sceneDetails';
import { characterKey } from './nodeText';
import { t } from '../i18n';

/** A labelled line ("Location: HARBOUR OFFICE"), left out when there is nothing to say. */
const field = (label: string, value: string): JSONContent[] => (value.trim() ? [generalLine(`${label}: ${value.trim()}`)] : []);

/** Who is in the scene, speakers first, each with the costumes the scene gives them. */
function castLines(scene: ReportScene, input: ReportInput, details: ReturnType<typeof readSceneDetails>): string[] {
  const profiles = new Map(input.characterProfiles.map((p) => [characterKey(p.name), p]));
  const silent = scene.present.map(characterKey).filter((name) => name && !scene.speakers.includes(name));
  return [...scene.speakers, ...silent].map((name) => {
    const costumes = (details.costumes[name] ?? [])
      .map((ref) => profiles.get(name)?.costumes?.find((c) => c.id === ref.costumeId)?.name ?? '')
      .filter(Boolean);
    const who = silent.includes(name) ? t('messages:breakdownSheets.notSpeaking', { name }) : name;
    return costumes.length ? t('messages:breakdownSheets.wearing', { name: who, costumes: costumes.join(', ') }) : who;
  });
}

/** The elements tagged in the scene, by category in the script's own order. Cast tags are the cast. */
function taggedLines(scene: ReportScene, input: ReportInput): Array<{ category: string; items: string[] }> {
  const out: Array<{ category: string; items: string[] }> = [];
  for (const category of input.tagCategories) {
    if (category.id === 'cast') continue;
    const items = [...new Set(input.tags
      .filter((tag) => tag.categoryId === category.id && scene.tagIds.has(tag.id))
      .map((tag) => (tag.name || tag.text).trim())
      .filter(Boolean))];
    if (items.length) out.push({ category: category.name, items });
  }
  return out;
}

/** Every scene's sheet, each on its own page. */
export function breakdownSheetDocument(input: ReportInput, scriptTitle: string): JSONContent {
  const content: JSONContent[] = [];
  collectReportScenes(input.doc, input.timing).forEach((scene, i) => {
    const attrs = input.doc.content?.[scene.nodeIndex]?.attrs ?? {};
    const details = readSceneDetails(attrs[SCENE_DETAILS_ATTR]);
    const title = generalLine(t('messages:breakdownSheets.sheetTitle', { title: scriptTitle }).toUpperCase(), ['bold', 'underline']);
    content.push(i > 0 ? { ...title, attrs: { startsNewPage: true } } : title);
    content.push(blankLine());
    content.push(generalLine(`${scene.number}.  ${scene.heading}`, ['bold']));
    content.push(...field(t('messages:reports.locations.columns.intExt'), scene.prefix));
    content.push(...field(t('messages:breakdownSheets.location'), scene.location));
    content.push(...field(t('messages:breakdownSheets.timeOfDay'), scene.timeOfDay));
    content.push(...field(t('messages:breakdownSheets.length'), t('messages:breakdownSheets.lengthValue', {
      pages: formatEighths(scene.eighths), time: formatSceneDuration(scene.seconds),
    })));
    content.push(...field(t('messages:breakdownSheets.synopsis'), typeof attrs.synopsis === 'string' ? attrs.synopsis : ''));
    content.push(...field(t('messages:breakdownSheets.setting'), details.setting));

    const cast = castLines(scene, input, details);
    const tagged = taggedLines(scene, input);
    const sections = [
      ...(cast.length ? [{ category: t('messages:breakdownSheets.cast'), items: cast }] : []),
      ...tagged,
    ];
    for (const section of sections) {
      content.push(blankLine());
      content.push(generalLine(section.category.toUpperCase(), ['bold']));
      for (const item of section.items) content.push(generalLine(`• ${item}`));
    }
    if (tagged.length === 0) {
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
