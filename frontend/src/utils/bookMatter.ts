/**
 * A book's front and back matter, as Publish as a Book keeps it in the script.
 */
import { pluginRegistry } from '../plugins/registry';
import type { BookMatter } from './bookModel';

/**
 * The script's document-data key for its front and back matter. Namespaced
 * like core's other keys, so a plugin with the id `book` can't collide with it.
 */
export const BOOK_MATTER_KEY = 'opendraft.book';

export function readBookMatter(): Partial<BookMatter> {
  const saved = pluginRegistry.getDocumentData<Partial<BookMatter>>(BOOK_MATTER_KEY);
  if (!saved || typeof saved !== 'object') return {};
  const out: Partial<BookMatter> = {};
  for (const key of ['copyright', 'dedication', 'aboutAuthor'] as const) {
    if (typeof saved[key] === 'string') out[key] = saved[key];
  }
  return out;
}
