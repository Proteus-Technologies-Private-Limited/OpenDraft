/** The open script's story names (utils/storyLinks), read from the stores that hold them. */
import { useEditorStore } from '../stores/editorStore';
import { useLocationStore } from '../stores/locationStore';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { useProjectStore } from '../stores/projectStore';
import type { LocationEntry } from '../services/api';
import { parseLocationFromHeading } from './locationData';
import { singleLine } from './nodeText';
import { STORY_BIBLE_KEY, readStoryBible } from './storyBible';
import { buildStoryNames, type StoryNameIndex } from './storyLinks';

const NO_LOCATIONS: readonly LocationEntry[] = [];

function sources() {
  const editor = useEditorStore.getState();
  const places = useLocationStore.getState();
  const projectId = useProjectStore.getState().currentProject?.id ?? null;
  return [
    editor.characterProfiles,
    editor.characters,
    editor.scenes,
    // The store may still hold the last project's list.
    projectId && places.projectId === projectId ? places.locations : NO_LOCATIONS,
    usePluginDataStore.getState().data[STORY_BIBLE_KEY],
  ] as const;
}

let last: { from: ReturnType<typeof sources>; names: StoryNameIndex } | null = null;

/** Every name the story knows now. The same index until one of its sources changes. */
export function currentStoryNames(): StoryNameIndex {
  const from = sources();
  if (last && from.every((value, i) => value === last!.from[i])) return last.names;
  const [profiles, speaking, scenes, locations, bible] = from;
  const names = buildStoryNames({
    profiles,
    speaking,
    locations,
    headingLocations: [...new Set(scenes.map((s) => parseLocationFromHeading(singleLine(s.heading))))].filter(Boolean),
    bible: readStoryBible(bible),
  });
  last = { from, names };
  return names;
}

/**
 * The names once the project's locations have been read. Location Profiles
 * reads them when it opens; before that, a location known only by its profile
 * or an alias would be missing.
 */
export async function loadStoryNames(): Promise<StoryNameIndex> {
  const projectId = useProjectStore.getState().currentProject?.id;
  if (projectId) {
    await useLocationStore.getState().load(projectId);
    // load() returns at once when another screen's read is still out.
    const reading = () => {
      const s = useLocationStore.getState();
      return s.projectId === projectId && s.loading;
    };
    if (reading()) {
      await new Promise<void>((resolve) => {
        const stop = useLocationStore.subscribe(() => {
          if (!reading()) { stop(); resolve(); }
        });
      });
    }
  }
  return currentStoryNames();
}

/** Calls `onChange` when any source of the names changes. Returns the unsubscribe. */
export function watchStoryNames(onChange: () => void): () => void {
  let before = sources();
  const check = () => {
    const now = sources();
    if (now.every((value, i) => value === before[i])) return;
    before = now;
    onChange();
  };
  const stops = [useEditorStore, useLocationStore, usePluginDataStore, useProjectStore]
    .map((store) => (store.subscribe as (listener: () => void) => () => void)(check));
  return () => stops.forEach((stop) => stop());
}
