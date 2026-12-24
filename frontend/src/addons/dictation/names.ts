import type { Editor } from '@tiptap/core';
import { t } from '../../i18n';
import { formatList } from '../../i18n/format';
import { spellChecker } from '../../editor/spellchecker';
import { useEditorStore } from '../../stores/editorStore';
import { useLocationStore } from '../../stores/locationStore';
import { useProjectStore } from '../../stores/projectStore';
import { collectNames, correctNames, type NameChange } from './utils/names';

export interface DictationNames {
  /** For recognisers on this device that can be told what to expect. */
  hints: string[];
  /** Spell misheard names as the script does. */
  correct(text: string): { text: string; changes: NameChange[] };
}

/** Which words were changed, for the writer. */
export function nameChangesText(changes: readonly NameChange[]): string {
  return t('addons:dictation.names.matched', { names: formatList([...new Set(changes.map(({ heard, name }) => `${heard} → ${name}`))]) });
}

/** The open script's characters and places. Call it when a recording starts. */
export function scriptNames(editor: Editor, language: string): DictationNames {
  // Without a dictionary for the spoken language every word counts as ordinary,
  // so only capitalised words that sound just like a name are changed.
  const code = language.slice(0, 2).toLowerCase();
  const covered = spellChecker.isReady() && spellChecker.getEnabledLanguages().some((lang) =>
    lang.slice(0, 2).toLowerCase() === code && spellChecker.getLoadedLanguages().some((loaded) => loaded.code === lang));
  const isWord = (word: string) => !covered || spellChecker.check(word);
  const project = useProjectStore.getState().currentProject?.id;
  if (project) void useLocationStore.getState().load(project);
  const locations = () => {
    const places = useLocationStore.getState();
    return places.projectId === project ? places.locations : [];
  };
  const doc = editor.getJSON();
  const characters = useEditorStore.getState().characterProfiles;
  let known = locations();
  let names = collectNames({ doc, characters, locations: known }, isWord);
  return {
    hints: names.map(({ name }) => name),
    correct: (text) => {
      // Collected once per recording, unless the project's locations arrived meanwhile.
      const now = locations();
      if (now !== known && now.length) {
        known = now;
        names = collectNames({ doc, characters, locations: known }, isWord);
      }
      return correctNames(text, names, isWord);
    },
  };
}
