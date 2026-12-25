/** The open script's story names (utils/storyLinks), read from the stores that hold them. */
import { useEditorStore } from '../stores/editorStore';
import { useLocationStore } from '../stores/locationStore';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { useProjectStore } from '../stores/projectStore';
import { useSeriesBibleStore } from '../stores/seriesBibleStore';
import { useStoryLinksStore } from '../stores/storyLinksStore';
import type { LocationEntry } from '../services/api';
import { parseLocationFromHeading } from './locationData';
import { singleLine } from './nodeText';
import { allEntries } from './seriesBible';
import { STORY_BIBLE_KEY, readStoryBible, type BibleEntry } from './storyBible';
import { buildStoryNames, type StoryNameIndex } from './storyLinks';

const NO_LOCATIONS: readonly LocationEntry[] = [];
const NO_ENTRIES: BibleEntry[] = [];

/** The project whose Story Bible the open script shares; none for a guest in someone else's script. */
const sharingProject = () => (useStoryLinksStore.getState().guest ? null : useProjectStore.getState().currentProject?.id ?? null);

function sources() {
  const editor = useEditorStore.getState();
  const places = useLocationStore.getState();
  const projectId = useProjectStore.getState().currentProject?.id ?? null;
  const series = useSeriesBibleStore.getState();
  return [
    editor.characterProfiles,
    editor.characters,
    editor.scenes,
    // The store may still hold the last project's list.
    projectId && places.projectId === projectId ? places.locations : NO_LOCATIONS,
    usePluginDataStore.getState().data[STORY_BIBLE_KEY],
    series.projectId && series.projectId === sharingProject() ? series.entries : NO_ENTRIES,
  ] as const;
}

let last: { from: ReturnType<typeof sources>; names: StoryNameIndex } | null = null;

/** Every name the story knows now. The same index until one of its sources changes. */
export function currentStoryNames(): StoryNameIndex {
  const from = sources();
  if (last && from.every((value, i) => value === last!.from[i])) return last.names;
  const [profiles, speaking, scenes, locations, bible, shared] = from;
  const names = buildStoryNames({
    profiles,
    speaking,
    locations,
    headingLocations: [...new Set(scenes.map((s) => parseLocationFromHeading(singleLine(s.heading))))].filter(Boolean),
    bible: allEntries({ script: readStoryBible(bible), series: shared }),
  });
  last = { from, names };
  return names;
}

/** Read the Story Bible entries the project's scripts share, unless they are here already. */
async function loadSharedEntries(): Promise<void> {
  const projectId = sharingProject();
  if (!projectId) return;
  const held = useSeriesBibleStore.getState();
  if (held.projectId !== projectId || held.status === 'failed') {
    await held.load(projectId);
    return;
  }
  const reading = () => {
    const s = useSeriesBibleStore.getState();
    return s.projectId === projectId && s.status === 'loading';
  };
  if (!reading()) return;
  await new Promise<void>((resolve) => {
    const stop = useSeriesBibleStore.subscribe(() => {
      if (!reading()) { stop(); resolve(); }
    });
  });
}

/**
 * The names once the project's locations and shared Story Bible entries have
 * been read. Location Profiles and the Story Bible read them when they open;
 * before that, a location known only by its profile or an alias, or an entry
 * another script of the project shares, would be missing.
 */
export async function loadStoryNames(): Promise<StoryNameIndex> {
  const projectId = useProjectStore.getState().currentProject?.id;
  const shared = loadSharedEntries();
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
  await shared;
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
  const stops = [useEditorStore, useLocationStore, usePluginDataStore, useProjectStore, useSeriesBibleStore, useStoryLinksStore]
    .map((store) => (store.subscribe as (listener: () => void) => () => void)(check));
  return () => stops.forEach((stop) => stop());
}
