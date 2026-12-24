import type { Editor } from '@tiptap/core';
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
  const names = () => {
    const places = useLocationStore.getState();
    return collectNames({
      doc: editor.getJSON(),
      characters: useEditorStore.getState().characterProfiles,
      locations: places.projectId === project ? places.locations : [],
    }, isWord);
  };
  // Read again for the result: the project's locations may have loaded while recording.
  return { hints: names().map(({ name }) => name), correct: (text) => correctNames(text, names(), isWord) };
}
