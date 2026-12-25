/**
 * The writer's answers to the questions Amazon KDP asks about AI each time a
 * book is uploaded, kept in the script's document data so the next upload
 * starts from the same answers.
 *
 * KDP asks one yes/no question, then for each of texts, images and
 * translations how much AI made and how far it was edited. Its rule
 * (https://kdp.amazon.com/help/topic/G200672390): what an AI tool created is
 * AI-generated even after substantial edits and must be declared; the writer's
 * own work that AI helped edit or brainstorm is AI-assisted and need not be.
 *
 * Only the writer can answer. The app shows what it logged beside the
 * questions, but never fills an answer in: it cannot see text pasted from
 * elsewhere, and a wrong "None" is the writer's account at risk.
 */
import { pluginRegistry } from '../plugins/registry';
import { useWritingGoalsStore } from '../stores/writingGoalsStore';
import { t } from '../i18n';

/** The script's document-data key for its KDP answers, namespaced like core's other keys. */
export const KDP_AI_KEY = 'opendraft.kdpAi';
export const KDP_AI_RULES_URL = 'https://kdp.amazon.com/help/topic/G200672390';

export const KDP_AI_KINDS = ['texts', 'images', 'translations'] as const;
export type KdpAiKind = typeof KDP_AI_KINDS[number];

const TEXT_AMOUNTS = ['none', 'someMinimal', 'someExtensive', 'entireMinimal', 'entireExtensive'] as const;
const IMAGE_AMOUNTS = ['none', 'fewMinimal', 'fewExtensive', 'manyMinimal', 'manyExtensive'] as const;
export type KdpAiAmount = typeof TEXT_AMOUNTS[number] | typeof IMAGE_AMOUNTS[number];

/** KDP's choices for each kind, in its order. */
export const KDP_AI_AMOUNTS: Record<KdpAiKind, readonly KdpAiAmount[]> = {
  texts: TEXT_AMOUNTS, images: IMAGE_AMOUNTS, translations: TEXT_AMOUNTS,
};

/** Empty until the writer has answered. */
export interface KdpAiUse extends Record<KdpAiKind, KdpAiAmount | ''> {
  /** The AI tools used, for the writer's own record. */
  tools: string;
}

export const MAX_TOOLS_LENGTH = 300;

/** Whatever a script holds as KDP answers; an answer KDP does not offer is no answer. */
export function normalizeKdpAiUse(raw: unknown): KdpAiUse {
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const answer = (kind: KdpAiKind) => KDP_AI_AMOUNTS[kind].find((a) => a === saved[kind]) ?? '';
  return {
    texts: answer('texts'),
    images: answer('images'),
    translations: answer('translations'),
    tools: typeof saved.tools === 'string' ? saved.tools.slice(0, MAX_TOOLS_LENGTH) : '',
  };
}

export const readKdpAiUse = (): KdpAiUse => normalizeKdpAiUse(pluginRegistry.getDocumentData(KDP_AI_KEY));

/** KDP's yes/no question, or null until all three kinds are answered. */
export function kdpAiUsed(use: KdpAiUse): boolean | null {
  if (KDP_AI_KINDS.some((kind) => !use[kind])) return null;
  return KDP_AI_KINDS.some((kind) => use[kind] !== 'none');
}

/** The answers as text to keep beside the KDP form. */
export function kdpAiText(use: KdpAiUse): string {
  const used = kdpAiUsed(use);
  if (used === null) return '';
  return [
    `${t('tools:kdpAi.question')} ${used ? t('common:yes') : t('common:no')}`,
    ...(used ? KDP_AI_KINDS.map((kind) => `${t(`tools:kdpAi.${kind}`)}: ${t(`tools:kdpAi.options.${use[kind] || 'unanswered'}`)}`) : []),
  ].join('\n');
}

/** Words the AI Assistant add-on put in the script from a language model, as logged on this device. */
export function aiWordsIn(scriptId: string): number {
  return useWritingGoalsStore.getState().aiInserts.reduce((n, i) => (i.script === scriptId ? n + i.words : n), 0);
}
