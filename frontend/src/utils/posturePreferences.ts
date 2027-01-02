import { getFoldState, isFoldableDevice } from './foldPosture';
export type PostureKey = 'folded' | 'open';
/** Book posture reflows the page without replacing the writer's layout choice. */
export function currentZoomLayout(layout: 'page' | 'phone' | 'speed'): 'page' | 'phone' | 'speed' {
  if (layout === 'phone' || (isFoldableDevice() && getFoldState().fold === 'book')) return 'phone';
  return layout === 'speed' ? 'speed' : 'page';
}
export interface PostureChoices {
  toolbarMode?: 'compact' | 'comfortable' | 'hidden';
  viewLayout?: 'page' | 'phone' | 'speed';
}
export interface PosturePreferences extends PostureChoices {
  byPosture?: Partial<Record<PostureKey, PostureChoices>>;
}
export function currentPostureKey(): PostureKey | null {
  return isFoldableDevice() ? (getFoldState().size === 'phone' ? 'folded' : 'open') : null;
}
export function migratePosturePreferences(saved: PosturePreferences): PosturePreferences['byPosture'] {
  if (saved.byPosture) return saved.byPosture;
  // A pre-existing explicit choice outranks either posture's defaults.
  const choices = { toolbarMode: saved.toolbarMode, viewLayout: saved.viewLayout };
  return { folded: { ...choices }, open: { ...choices } };
}
/** `foldedBar` is what a folded screen starts with: its menu button alone, or the phone's own bars. */
export function postureChoices(saved: PosturePreferences, key: PostureKey, foldedBar: 'hidden' | 'comfortable' = 'hidden'): Required<PostureChoices> {
  const choice = migratePosturePreferences(saved)?.[key];
  return {
    toolbarMode: choice?.toolbarMode ?? (key === 'folded' ? foldedBar : 'compact'),
    viewLayout: choice?.viewLayout ?? (key === 'folded' ? 'phone' : 'page'),
  };
}
export function savePostureChoice(saved: PosturePreferences, key: PostureKey, patch: PostureChoices): PosturePreferences['byPosture'] {
  const byPosture = migratePosturePreferences(saved);
  return { ...byPosture, [key]: { ...byPosture?.[key], ...patch } };
}
