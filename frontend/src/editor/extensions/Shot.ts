import { Node, mergeAttributes } from '@tiptap/core';
import { SHOT_COSTUMES_ATTR, readShotCostumes } from '../../utils/sceneDetails';
import { SHOT_DETAILS_ATTR, SHOT_FRAME_ATTRS, shotDetailsAttr, readShotDetails } from '../../utils/shotDetails';

export const Shot = Node.create({
  name: 'shot',
  group: 'block',
  content: 'inline*',
  defining: true,

  addAttributes() {
    return {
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
      // Size, angle, movement, lens, setup time and storyboard frame
      // (utils/shotDetails). Null until the writer sets one.
      [SHOT_DETAILS_ATTR]: {
        default: null,
        keepOnSplit: false,
        parseHTML: (el: HTMLElement) => shotDetailsAttr(readShotDetails(el.getAttribute('data-shot-details'))),
        renderHTML: (attrs: Record<string, unknown>) => {
          const details = shotDetailsAttr(readShotDetails(attrs[SHOT_DETAILS_ATTR]));
          return details ? { 'data-shot-details': JSON.stringify(details) } : {};
        },
      },
      // The storyboard frame, as an image node names its picture, so every
      // pass that finds a document's pictures finds it (utils/shotDetails).
      ...Object.fromEntries(SHOT_FRAME_ATTRS.map((name) => [name, {
        default: null,
        keepOnSplit: false,
        parseHTML: (el: HTMLElement) => el.getAttribute(`data-frame-${name.toLowerCase()}`) || null,
        renderHTML: (attrs: Record<string, unknown>) => {
          const value = attrs[name];
          return typeof value === 'string' && value ? { [`data-frame-${name.toLowerCase()}`]: value } : {};
        },
      }])),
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
