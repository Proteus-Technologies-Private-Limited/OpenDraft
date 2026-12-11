import { Node, mergeAttributes } from '@tiptap/core';
import { SHOT_COSTUMES_ATTR, readShotCostumes } from '../../utils/sceneDetails';
import { STORYBOARD_ATTR, storyboardAttribute } from '../../utils/storyboard';
import { SHOT_DETAILS_ATTR, shotDetailsAttr, readShotDetails } from '../../utils/shotDetails';

export const Shot = Node.create({
  name: 'shot',
  group: 'block',
  content: 'inline*',
  defining: true,

  addAttributes() {
    return {
      // This shot's storyboard frames (utils/storyboard).
      [STORYBOARD_ATTR]: storyboardAttribute,
      // Which of a character's scene costumes this shot shows, by character
      // (utils/sceneDetails). Null unless the writer picked one.
      [SHOT_COSTUMES_ATTR]: {
        default: null,
        keepOnSplit: false,
        parseHTML: (el: HTMLElement) => {
          const picked = readShotCostumes(el.getAttribute('data-shot-costumes'));
          return Object.keys(picked).length ? picked : null;
        },
        renderHTML: (attrs: Record<string, unknown>) => {
          const picked = readShotCostumes(attrs[SHOT_COSTUMES_ATTR]);
          return Object.keys(picked).length ? { 'data-shot-costumes': JSON.stringify(picked) } : {};
        },
      },
      // Size, angle, movement, lens and setup time (utils/shotDetails). Null until the writer sets one.
      [SHOT_DETAILS_ATTR]: {
        default: null,
        keepOnSplit: false,
        parseHTML: (el: HTMLElement) => shotDetailsAttr(readShotDetails(el.getAttribute('data-shot-details'))),
        renderHTML: (attrs: Record<string, unknown>) => {
          const details = shotDetailsAttr(readShotDetails(attrs[SHOT_DETAILS_ATTR]));
          return details ? { 'data-shot-details': JSON.stringify(details) } : {};
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="shot"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'shot',
        class: 'screenplay-element shot',
      }),
      0,
    ];
  },

  addKeyboardShortcuts() {
    return {};
  },
});
