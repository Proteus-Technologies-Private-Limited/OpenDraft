import { Node, mergeAttributes } from '@tiptap/core';
import { sceneUidPastePlugin } from '../../utils/beatScenes';
import { safeSequenceColor } from '../../utils/formatAnnotations';
import { SCENE_DETAILS_ATTR, readSceneDetails, sceneDetailsAttr } from '../../utils/sceneDetails';
import { STORYBOARD_ATTR, storyboardAttribute, storyboardPastePlugin } from '../../utils/storyboard';

export const SceneHeading = Node.create({
  name: 'sceneHeading',
  group: 'block',
  content: 'inline*',
  defining: true,

  addAttributes() {
    return {
      sceneNumber: { default: null },
      locked: { default: false },
      synopsis: { default: '' },
      sceneColor: { default: '' },
      timingOverride: { default: null },  // seconds (null = auto-calculate)
      sequenceId: { default: null },       // groups the scene under a sequence
      // The sequence's label travels on its scenes, because document-level
      // attributes are not part of the Yjs fragment that collaboration syncs.
      sequenceName: { default: null },
      sequenceColor: { default: null },
      // A scene cut after its number was locked: the heading stays, reading
      // OMITTED, so the numbers around it never move (editor/omitScene.ts).
      omitted: { default: false },
      // The plotlines this scene carries (utils/plotlines). Not copied onto a
      // heading split off this one: a new scene starts in no plotline.
      plotlines: {
        default: null,
        keepOnSplit: false,
        parseHTML: (el: HTMLElement) => {
          const raw = el.getAttribute('data-plotlines');
          const ids = raw ? raw.split(' ').filter(Boolean) : [];
          return ids.length ? ids : null;
        },
        renderHTML: (attrs: Record<string, unknown>) =>
          Array.isArray(attrs.plotlines) && attrs.plotlines.length
            ? { 'data-plotlines': attrs.plotlines.join(' ') }
            : {},
      },
      // A stable id for the scene, given the first time something links to it
      // — a Beat Board beat (utils/beatScenes) — so the link survives edits,
      // reordering and renumbering. Not copied onto a heading split off this one.
      sceneUid: {
        default: null,
        keepOnSplit: false,
        parseHTML: (el: HTMLElement) => el.getAttribute('data-scene-uid') || null,
        renderHTML: (attrs: Record<string, unknown>) =>
          typeof attrs.sceneUid === 'string' && attrs.sceneUid ? { 'data-scene-uid': attrs.sceneUid } : {},
      },
      // The scene's storyboard frames (utils/storyboard). Not copied onto a
      // heading split off this one.
      [STORYBOARD_ATTR]: storyboardAttribute,
      // Costumes, the location's look, a setting note and who is there without
      // speaking (utils/sceneDetails). Null when nothing has been entered. Not
      // copied onto a heading split off this one: a new scene starts empty.
      [SCENE_DETAILS_ATTR]: {
        default: null,
        keepOnSplit: false,
        parseHTML: (el: HTMLElement) => sceneDetailsAttr(readSceneDetails(el.getAttribute('data-scene-details'))),
        renderHTML: (attrs: Record<string, unknown>) => {
          const details = sceneDetailsAttr(readSceneDetails(attrs[SCENE_DETAILS_ATTR]));
          return details ? { 'data-scene-details': JSON.stringify(details) } : {};
        },
      },
    };
  },

  parseHTML() {
    return [{
      tag: 'div[data-type="scene-heading"]',
      getAttrs: (el) => {
        const dom = el as HTMLElement;
        return {
          synopsis: dom.getAttribute('data-synopsis') || '',
          sceneColor: dom.getAttribute('data-scene-color') || '',
          sequenceId: dom.getAttribute('data-sequence-id') || null,
          sequenceName: dom.getAttribute('data-sequence-name') || null,
          sequenceColor: safeSequenceColor(dom.getAttribute('data-sequence-color')) || null,
          omitted: dom.getAttribute('data-omitted') === 'true',
        };
      },
    }];
  },

  renderHTML({ HTMLAttributes, node }) {
    const attrs: Record<string, string> = {
      'data-type': 'scene-heading',
      class: 'screenplay-element scene-heading',
    };
    if (node.attrs.sceneNumber != null) {
      attrs['data-scene-number'] = String(node.attrs.sceneNumber);
    }
    if (node.attrs.synopsis) {
      attrs['data-synopsis'] = node.attrs.synopsis;
    }
    if (node.attrs.sceneColor) {
      attrs['data-scene-color'] = node.attrs.sceneColor;
    }
    if (node.attrs.sequenceId) {
      attrs['data-sequence-id'] = node.attrs.sequenceId;
    }
    // The name and colour travel with the id: copying a scene heading to
    // another script must not land it in a nameless, grey sequence.
    if (node.attrs.sequenceName) {
      attrs['data-sequence-name'] = node.attrs.sequenceName;
    }
    const sequenceColor = safeSequenceColor(node.attrs.sequenceColor);
    if (sequenceColor) {
      attrs['data-sequence-color'] = sequenceColor;
    }
    if (node.attrs.omitted) {
      attrs['data-omitted'] = 'true';
    }
    return [
      'div',
      mergeAttributes(HTMLAttributes, attrs),
      0,
    ];
  },

  addKeyboardShortcuts() {
    return {
      Tab: ({ editor }) => {
        if (!editor.isActive('sceneHeading')) return false;
        // Tab from scene heading goes to action
        return editor
          .chain()
          .splitBlock()
          .setNode('action')
          .run();
      },
    };
  },

  addInputRules() {
    return [];
  },

  addProseMirrorPlugins() {
    return [sceneUidPastePlugin(), storyboardPastePlugin()];
  },
});
