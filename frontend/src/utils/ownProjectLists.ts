/**
 * Project properties without the lists that have a save of their own: the
 * shared Story Bible, the Idea Inbox, the Season Board and the room notes. Properties are
 * written whole, from a copy that can be older than those lists, so every
 * other write leaves them out, which keeps what is stored.
 */
import type { ProjectProperties } from '../services/api';
import { withoutIdeas } from './ideaInbox';
import { withoutRoomNotes } from './roomNotes';
import { withoutSeasonBoard } from './seasonBoard';
import { withoutStoryBible } from './seriesBible';

export function withoutOwnLists(properties: Partial<ProjectProperties>): Partial<ProjectProperties> {
  return withoutRoomNotes(withoutSeasonBoard(withoutIdeas(withoutStoryBible(properties))));
}
