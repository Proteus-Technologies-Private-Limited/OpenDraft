/**
 * Project properties without what has a save of its own: the shared Story
 * Bible, the Idea Inbox, the Season Board and the pages about the series.
 * Properties are written whole, from a copy that can be older than those, so
 * every other write leaves them out, which keeps what is stored.
 */
import type { ProjectProperties } from '../services/api';
import { withoutIdeas } from './ideaInbox';
import { withoutSeasonBoard } from './seasonBoard';
import { withoutStoryBible } from './seriesBible';
import { withoutSeriesPitch } from './seriesPitch';

export function withoutOwnSaves(properties: Partial<ProjectProperties>): Partial<ProjectProperties> {
  return withoutSeriesPitch(withoutSeasonBoard(withoutIdeas(withoutStoryBible(properties))));
}
