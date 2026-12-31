/**
 * Branches — where each Choice and Go To of an interactive script leads, kept
 * as a `branch` attribute on the element (utils/branches).
 *
 * Two things are drawn on each: a button in the left margin that opens its
 * settings, and, once it is linked, the scene it goes to after the line's own
 * words. The button is floated like the bookmark flag, so it takes no room on
 * the page. The destination prints, so it does take room, and the page count
 * allows for it (editor/pagination).
 */
import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { t } from '../../i18n';
import { useBranchesStore } from '../../stores/branchesStore';
import {
  BELOW, BRANCH_ATTR, branchKind, branchLineAt, branchScenePos, branchTargets, readBranch, withTarget, type TargetStyle,
} from '../../utils/branches';
import { goToPosition } from '../../utils/storyPanels';
import { ELEMENT_NUMBERS_REFRESH } from './ElementNumbers';

export const branchesPluginKey = new PluginKey<DecorationSet>('branches');

type LinkState = 'linked' | 'below' | 'unlinked' | 'gone';

/** Spans, not <button>s: a destination wraps with its line, as it prints. */
function clickable(role: 'button' | 'link', className: string, label: string, run: () => void): HTMLElement {
  const el = document.createElement('span');
  el.setAttribute('role', role);
  el.className = className;
  el.contentEditable = 'false';
  el.setAttribute('aria-label', label);
  el.title = label;
  // Keep the cursor where it is, and the click from reaching the script.
  el.addEventListener('mousedown', (e) => e.preventDefault());
  el.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); run(); });
  return el;
}

const lineOf = (editor: Editor, getPos: () => number | undefined) => {
  const pos = getPos();
  return pos === undefined ? null : branchLineAt(editor.state.doc, pos);
};

function settingsButton(state: LinkState, conditional: boolean, editor: Editor | null, getPos: () => number | undefined): HTMLElement {
  const label = state === 'unlinked' ? t('story:branches.badge.unlinked')
    : state === 'gone' ? t('story:branches.badge.gone')
      : state === 'below' ? t('story:branches.badge.below') : t('story:branches.badge.linked');
  return clickable('button', `branch-badge branch-badge--${state}${conditional ? ' branch-badge--conditional' : ''}`,
    conditional ? `${label} ${t('story:branches.badge.conditional')}` : label, () => {
      const pos = editor && lineOf(editor, getPos);
      if (pos !== null && editor?.isEditable) useBranchesStore.getState().edit(pos);
    });
}

function targetLink(text: string, editor: Editor | null, getPos: () => number | undefined): HTMLElement {
  const el = clickable('link', 'branch-target', t('story:branches.goToScene'), () => {
    const pos = editor && lineOf(editor, getPos);
    if (!editor || pos === null) return;
    const { doc } = editor.state;
    const to = branchScenePos(doc, readBranch(doc.nodeAt(pos)?.attrs[BRANCH_ATTR]).to);
    if (to !== null) goToPosition(editor, to + 1);
  });
  el.textContent = text;
  el.setAttribute('aria-label', `${text}. ${t('story:branches.goToScene')}`);
  return el;
}

export function buildBranchDecorations(state: Pick<EditorState, 'doc'>, style: TargetStyle, editor: Editor | null = null): DecorationSet {
  const targets = branchTargets(state.doc, style);
  const decorations: Decoration[] = [];
  state.doc.forEach((node, offset) => {
    const kind = branchKind(node.type.name, node.attrs);
    if (kind !== 'choice' && kind !== 'goTo') return;
    const { to, needs } = readBranch(node.attrs[BRANCH_ATTR]);
    const target = targets.get(offset);
    const link: LinkState = target ? 'linked' : to === BELOW ? 'below' : to ? 'gone' : 'unlinked';
    decorations.push(Decoration.widget(offset + 1, (_view, getPos) => settingsButton(link, needs.length > 0, editor, getPos), {
      side: -1, ignoreSelection: true, marks: [], key: `branch:${link}:${needs.length > 0}`,
    }));
    if (!target) return;
    const text = withTarget(node.textContent, target).slice(node.textContent.length);
    decorations.push(Decoration.widget(offset + node.nodeSize - 1, (_view, getPos) => targetLink(text, editor, getPos), {
      side: 1, ignoreSelection: true, marks: [], key: `branch-to:${text}`,
    }));
    decorations.push(Decoration.node(offset, offset + node.nodeSize, { class: 'branch-linked' }));
  });
  return decorations.length ? DecorationSet.create(state.doc, decorations) : DecorationSet.empty;
}

export interface BranchesOptions {
  getStyle: () => TargetStyle;
}

export const Branches = Extension.create<BranchesOptions>({
  name: 'branches',

  addOptions() {
    return { getStyle: () => ({ numbers: false, capitals: true }) };
  },

  addGlobalAttributes() {
    return [{
      types: ['customElement'],
      attributes: {
        [BRANCH_ATTR]: {
          default: null,
          keepOnSplit: false,
          parseHTML: (element: HTMLElement) => {
            const value = element.getAttribute('data-branch');
            if (!value) return null;
            try { return JSON.parse(value); } catch { return null; }
          },
          renderHTML: (attributes: Record<string, unknown>) =>
            (attributes[BRANCH_ATTR] ? { 'data-branch': JSON.stringify(attributes[BRANCH_ATTR]) } : {}),
        },
      },
    }];
  },

  addProseMirrorPlugins() {
    const { getStyle } = this.options;
    const { editor } = this;
    return [new Plugin<DecorationSet>({
      key: branchesPluginKey,
      state: {
        init: (_, state) => buildBranchDecorations(state, getStyle(), editor),
        // The heading's case and whether numbers show are not in the script: a change to either asks for a refresh.
        apply: (tr, old, _before, state) => (tr.docChanged || tr.getMeta(ELEMENT_NUMBERS_REFRESH) ? buildBranchDecorations(state, getStyle(), editor) : old),
      },
      props: { decorations: (state) => branchesPluginKey.getState(state) },
    })];
  },
});
