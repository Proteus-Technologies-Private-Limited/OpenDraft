/**
 * Display text for formatting templates.
 *
 * A built-in template is identified by its stable id; the name, description,
 * group and tagline stored on the template are the English source and stay as
 * they are (a name may be saved or compared). What the writer reads is looked
 * up here by id, with the stored English as the fallback. A writer's own
 * template has no entry, so what they typed is shown verbatim.
 *
 * The tables hold functions, never strings, so `t()` runs at render time in the
 * current language — not once at import.
 */

import { t } from '../i18n';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { elementLabel } from '../editor/elementLabels';

interface SystemText {
  name: () => string;
  description: () => string;
  tagline?: () => string;
  /** Built-in elements this format calls something else: New Act is Episode in a vertical series. */
  elements?: Record<string, () => string>;
}

const SYSTEM_TEXT: Record<string, SystemText> = {
  __industry_standard__: {
    name: () => t('templates:system.industryStandard.name'),
    description: () => t('templates:system.industryStandard.description'),
  },
  __one_hour_drama__: {
    name: () => t('templates:system.oneHourDrama.name'),
    description: () => t('templates:system.oneHourDrama.description'),
    tagline: () => t('templates:system.oneHourDrama.tagline'),
  },
  __half_hour_single_cam__: {
    name: () => t('templates:system.halfHourSingleCam.name'),
    description: () => t('templates:system.halfHourSingleCam.description'),
    tagline: () => t('templates:system.halfHourSingleCam.tagline'),
  },
  __vertical_series__: {
    name: () => t('templates:system.verticalSeries.name'),
    description: () => t('templates:system.verticalSeries.description'),
    tagline: () => t('templates:system.verticalSeries.tagline'),
    elements: { newAct: () => t('templates:system.verticalSeries.episode') },
  },
  __multicam_sitcom__: {
    name: () => t('templates:system.multicamSitcom.name'),
    description: () => t('templates:system.multicamSitcom.description'),
    tagline: () => t('templates:system.multicamSitcom.tagline'),
  },
  __animation__: {
    name: () => t('templates:system.animation.name'),
    description: () => t('templates:system.animation.description'),
    tagline: () => t('templates:system.animation.tagline'),
  },
  __stage_play__: {
    name: () => t('templates:system.stagePlay.name'),
    description: () => t('templates:system.stagePlay.description'),
    tagline: () => t('templates:system.stagePlay.tagline'),
  },
  __stage_play_uk__: {
    name: () => t('templates:system.stagePlayUk.name'),
    description: () => t('templates:system.stagePlayUk.description'),
    tagline: () => t('templates:system.stagePlayUk.tagline'),
  },
  __musical__: {
    name: () => t('templates:system.musical.name'),
    description: () => t('templates:system.musical.description'),
    tagline: () => t('templates:system.musical.tagline'),
  },
  __radio_play__: {
    name: () => t('templates:system.radioPlay.name'),
    description: () => t('templates:system.radioPlay.description'),
    tagline: () => t('templates:system.radioPlay.tagline'),
  },
  __bbc_radio_drama__: {
    name: () => t('templates:system.bbcRadioDrama.name'),
    description: () => t('templates:system.bbcRadioDrama.description'),
    tagline: () => t('templates:system.bbcRadioDrama.tagline'),
  },
  __bbc_radio_sitcom__: {
    name: () => t('templates:system.bbcRadioSitcom.name'),
    description: () => t('templates:system.bbcRadioSitcom.description'),
    tagline: () => t('templates:system.bbcRadioSitcom.tagline'),
  },
  __podcast__: {
    name: () => t('templates:system.podcast.name'),
    description: () => t('templates:system.podcast.description'),
    tagline: () => t('templates:system.podcast.tagline'),
  },
  __comic__: {
    name: () => t('templates:system.comic.name'),
    description: () => t('templates:system.comic.description'),
    tagline: () => t('templates:system.comic.tagline'),
  },
  __av_script__: {
    name: () => t('templates:system.avScript.name'),
    description: () => t('templates:system.avScript.description'),
    tagline: () => t('templates:system.avScript.tagline'),
  },
  __manuscript__: {
    name: () => t('templates:system.manuscript.name'),
    description: () => t('templates:system.manuscript.description'),
    tagline: () => t('templates:system.manuscript.tagline'),
  },
  __short_story__: {
    name: () => t('templates:system.shortStory.name'),
    description: () => t('templates:system.shortStory.description'),
    tagline: () => t('templates:system.shortStory.tagline'),
  },
  __interactive__: {
    name: () => t('templates:system.interactive.name'),
    description: () => t('templates:system.interactive.description'),
    tagline: () => t('templates:system.interactive.tagline'),
  },
  __scriptment__: {
    name: () => t('templates:system.scriptment.name'),
    description: () => t('templates:system.scriptment.description'),
    tagline: () => t('templates:system.scriptment.tagline'),
    elements: { action: () => t('templates:system.scriptment.prose') },
  },
};

/** The stored (English) label of each element a built-in format renames, as its rules have it. */
const SYSTEM_ELEMENT_LABELS: Record<string, Record<string, string>> = {
  __vertical_series__: { newAct: 'Episode' }, // i18n-ignore: the rule's stored label, matched not shown
  __scriptment__: { action: 'Prose' }, // i18n-ignore: the rule's stored label, matched not shown
};

const GROUP_TEXT: Record<string, () => string> = {
  TV: () => t('templates:group.tv'),
  Stage: () => t('templates:group.stage'),
  Audio: () => t('templates:group.audio'),
  Comics: () => t('templates:group.comics'),
  AV: () => t('templates:group.av'),
  Prose: () => t('templates:group.prose'),
  Interactive: () => t('templates:group.interactive'),
  Outline: () => t('templates:group.outline'),
};

function systemText(tpl: Pick<FormattingTemplate, 'id' | 'category'>): SystemText | null {
  if (tpl.category !== 'system') return null;
  return Object.prototype.hasOwnProperty.call(SYSTEM_TEXT, tpl.id) ? SYSTEM_TEXT[tpl.id] : null;
}

function safe(read: () => string, fallback: string): string {
  try {
    return read() || fallback;
  } catch (err) {
    console.warn('[templateLabels] could not translate template text', err);
    return fallback;
  }
}

/** Name to show for a template: translated if built in, as typed if the writer's own. */
export function templateName(tpl: Pick<FormattingTemplate, 'id' | 'name' | 'category'>): string {
  const s = systemText(tpl);
  return s ? safe(s.name, tpl.name) : tpl.name;
}

export function templateDescription(tpl: Pick<FormattingTemplate, 'id' | 'description' | 'category'>): string {
  const s = systemText(tpl);
  return s ? safe(s.description, tpl.description) : tpl.description;
}

/** The picker-card line: the tagline when the template has one, else its description. */
export function templateTagline(
  tpl: Pick<FormattingTemplate, 'id' | 'description' | 'category' | 'scriptTypeTagline'>,
): string {
  const s = systemText(tpl);
  if (s && tpl.scriptTypeTagline && s.tagline) return safe(s.tagline, tpl.scriptTypeTagline);
  return tpl.scriptTypeTagline || templateDescription(tpl);
}

/** A built-in format's rename that a copy of it still carries, matched by the rule's stored label. */
function copiedRename(id: string, label: string | undefined): (() => string) | undefined {
  if (!label) return undefined;
  for (const [templateId, text] of Object.entries(SYSTEM_TEXT)) {
    const rename = text.elements?.[id];
    if (rename && SYSTEM_ELEMENT_LABELS[templateId]?.[id] === label) return rename;
  }
  return undefined;
}

/** Label for one of a template's elements: the format's own name for it where it renames a built-in one. */
export function templateElementLabel(
  tpl: Pick<FormattingTemplate, 'id' | 'category' | 'rules'>,
  id: string,
): string {
  const fallback = tpl.rules[id]?.label;
  // A copy of a built-in format (Line Spacing, Edit Document Format, Duplicate)
  // is the writer's own, but still calls the element what the original did.
  const rename = systemText(tpl)?.elements?.[id] ?? copiedRename(id, fallback);
  return rename ? safe(rename, fallback ?? id) : elementLabel(id, fallback);
}

export function templateGroup(tpl: Pick<FormattingTemplate, 'category' | 'scriptTypeGroup'>): string | undefined {
  const g = tpl.scriptTypeGroup;
  if (!g) return g;
  if (tpl.category === 'system' && Object.prototype.hasOwnProperty.call(GROUP_TEXT, g)) {
    return safe(GROUP_TEXT[g], g);
  }
  return g;
}
