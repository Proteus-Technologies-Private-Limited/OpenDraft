/**
 * Intimacy and Stunt Scenes report, for Tools → Analytics → Reports: every
 * scene with something tagged Intimacy or Stunts, who is in it, what the
 * intimacy requires (utils/intimacy) and the tag's notes, so an intimacy
 * coordinator or stunt coordinator can plan from one list.
 */
import type { ReportTable } from '../plugins/registry';
import { collectReportScenes, formatEighths, plainText, plural, scheduleScenes, type ReportInput } from './scriptReports';
import { INTIMACY_CATEGORY_ID, intimacyRequirementLabel, isIntimacyCategory, readIntimacyRequirements } from './intimacy';
import { t } from '../i18n';

export function intimacyStuntReport(input: ReportInput): ReportTable {
  const intimacyIds = new Set([INTIMACY_CATEGORY_ID, ...input.tagCategories.filter(isIntimacyCategory).map((c) => c.id)]);
  const intimacy = input.tags.filter((tag) => intimacyIds.has(tag.categoryId));
  const stunts = input.tags.filter((tag) => tag.categoryId === 'stunts');
  const tagged = [
    ...intimacy.map((tag) => ({ tag, category: t('story:tags.category.intimacy') })),
    ...stunts.map((tag) => ({ tag, category: t('story:tags.category.stunts') })),
  ];
  const scenes = collectReportScenes(input.doc, input.timing);
  const casts = scheduleScenes(input).map((scene) => scene.cast);
  const cells = ({ tag, category }: (typeof tagged)[number], cast: string[]) => [
    category,
    (tag.name || tag.text || '').trim(),
    cast.join(', '),
    readIntimacyRequirements(tag.intimacy).map(intimacyRequirementLabel).join(', '),
    plainText(tag.notes ?? ''),
  ];

  const rows = scenes.flatMap((scene, i) => tagged
    .filter(({ tag }) => scene.tagIds.has(tag.id))
    .map((entry) => [scene.number, scene.heading, formatEighths(scene.eighths), ...cells(entry, casts[i])]));
  // Tagged before the first scene, or its words since cut: still listed, so nothing that needs planning goes missing.
  for (const entry of tagged) {
    if (scenes.some((scene) => scene.tagIds.has(entry.tag.id))) continue;
    rows.push(['', t('messages:reports.intimacyStunts.noScene'), '', ...cells(entry, [])]);
  }

  const sceneCount = (tags: typeof intimacy) =>
    plural(scenes.filter((scene) => tags.some((tag) => scene.tagIds.has(tag.id))).length, 'scene');
  return {
    title: t('messages:reports.intimacyStunts.label'),
    summary: t('messages:reports.intimacyStunts.summary', { intimacy: sceneCount(intimacy), stunts: sceneCount(stunts) }),
    columns: [
      t('messages:reports.scenes.columns.scene'),
      t('messages:reports.scenes.columns.heading'),
      t('messages:reports.scenes.columns.length'),
      t('messages:reports.breakdown.columns.category'),
      t('messages:reports.breakdown.columns.item'),
      t('messages:reports.schedule.columns.cast'),
      t('story:tags.intimacy.requirements'),
      t('messages:reports.breakdown.columns.notes'),
    ],
    rows,
  };
}
