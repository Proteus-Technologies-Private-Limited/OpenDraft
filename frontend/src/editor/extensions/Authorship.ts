/**
 * The `author` attribute on `textStyle` (editor/authorship). Each span carries
 * its writer's name and colour; the colour shows only while View → Highlights
 * → Who Wrote What puts `show-authors` on the page.
 */
import { Extension } from '@tiptap/core';
import { AUTHOR_ATTR, authorColor, authorLine } from '../authorship';

export const Authorship = Extension.create({
  name: 'authorship',

  addGlobalAttributes() {
    return [{
      types: ['textStyle'],
      attributes: {
        [AUTHOR_ATTR]: {
          default: null,
          parseHTML: (el: HTMLElement) => el.getAttribute('data-author') || null,
          renderHTML: (attrs: Record<string, unknown>) => {
            const name = attrs[AUTHOR_ATTR];
            if (typeof name !== 'string' || !name) return {};
            return { 'data-author': name, style: `--author-color: ${authorColor(name)}; --author-line: ${authorLine(name)}` };
          },
        },
      },
    }];
  },
});
