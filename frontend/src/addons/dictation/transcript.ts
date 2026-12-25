import { t } from '../../i18n';
import { formatList } from '../../i18n/format';
import { nameChangesText, type DictationNames } from './names';
import type { DictationSettings } from './settings';
import { removeFillers } from './utils/fillers';
import type { NameChange } from './utils/names';

export interface TidiedTranscript { text: string; changes: NameChange[]; removed: string[] }

/** A final transcript as it goes to the writer: without fillers if they asked for that, and with the script's names. */
export function tidyTranscript(heard: string, { fillers, commands, language }: DictationSettings, names: DictationNames): TidiedTranscript {
  // "Literal" asks for exactly the words that follow.
  const exact = commands && /^\s*literal\s/i.test(heard);
  const { text, removed } = fillers && !exact ? removeFillers(heard, language, names.hints) : { text: heard, removed: [] };
  return { ...names.correct(text), removed };
}

/** What was changed, for the writer; empty when nothing was. */
export function tidiedText({ changes, removed }: Pick<TidiedTranscript, 'changes' | 'removed'>): string {
  return [
    removed.length ? t('addons:dictation.fillers.removed', { words: formatList([...new Set(removed)]) }) : '',
    changes.length ? nameChangesText(changes) : '',
  ].filter(Boolean).join(' ');
}
