/**
 * What an Intimacy tag asks of the production, in the terms SAG-AFTRA's
 * intimacy coordinator protocols use: nudity, simulated sex, a closed set and
 * an intimacy coordinator. Anything more specific belongs in the tag's notes.
 */
import type { TagCategory } from '../stores/editorStore';
import { t } from '../i18n';

export const INTIMACY_CATEGORY_ID = 'intimacy';

export const INTIMACY_REQUIREMENTS = ['nudity', 'simulatedSex', 'closedSet', 'coordinator'] as const;
export type IntimacyRequirement = (typeof INTIMACY_REQUIREMENTS)[number];

export function intimacyRequirementLabel(requirement: IntimacyRequirement): string {
  switch (requirement) {
    case 'nudity': return t('story:tags.intimacy.nudity');
    case 'simulatedSex': return t('story:tags.intimacy.simulatedSex');
    case 'closedSet': return t('story:tags.intimacy.closedSet');
    case 'coordinator': return t('story:tags.intimacy.coordinator');
  }
}

/** A tag's requirements in their fixed order; a saved value the app does not know is left out. */
export function readIntimacyRequirements(value: unknown): IntimacyRequirement[] {
  return Array.isArray(value) ? INTIMACY_REQUIREMENTS.filter((r) => value.includes(r)) : [];
}

/** The built-in Intimacy category, or one the writer made under that name before it was built in. */
export function isIntimacyCategory(category: TagCategory): boolean {
  if (category.isBuiltIn) return category.id === INTIMACY_CATEGORY_ID;
  const name = category.name.trim().toLowerCase();
  return name === 'intimacy' || name === t('story:tags.category.intimacy').toLowerCase();
}
