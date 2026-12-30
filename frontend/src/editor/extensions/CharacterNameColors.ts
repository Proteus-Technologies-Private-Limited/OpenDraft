/**
 * Draws each character cue in its character's colour while View → Highlights →
 * Character Name Colors is on (utils/characterNameColors).
 *
 * Decorations only: the script, its undo history and every export are left
 * alone, and the colour itself is in an `@media screen` rule, so printing the
 * page is unchanged too.
 *
 * Node decorations rather than inline ones, so that a colour the writer gave
 * the text, a revision or a suggestion still shows over the character's.
 */
import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { characterKey } from '../../utils/nodeText';
import { CHARACTER_NAME_PALETTE, assignNameColors, readableOn } from '../../utils/characterNameColors';

export interface NameColorConfig {
  /** The page's colour, which the names have to read on. */
  paper: string;
  minContrast: number;
  /** Colours the writer chose, by character key. */
  chosen: ReadonlyMap<string, string>;
}

interface Cue { from: number; node: PMNode; name: string }

interface NameColorState {
  /** null while the view is off. */
  config: NameColorConfig | null;
  /** Each name's place in the palette. */
  assigned: ReadonlyMap<string, number>;
  /** Each name's colour as drawn. */
  colors: ReadonlyMap<string, string>;
  /** A new name is being typed; it gets its colour when the caret leaves it. */
  typing: boolean;
  /** Cues that are blocks of the script itself. */
  top: DecorationSet;
  /** Cues inside another block: dual dialogue, a two-column script's table. */
  nested: DecorationSet;
  nestedCues: readonly Cue[];
}

export const characterNameColorsKey = new PluginKey<NameColorState>('characterNameColors');
const nestedKey = new PluginKey('characterNameColorsNested');

const OFF: NameColorState = {
  config: null, assigned: new Map(), colors: new Map(), typing: false,
  top: DecorationSet.empty, nested: DecorationSet.empty, nestedCues: [],
};

/** Every coloured cue, for tests. */
export function characterNameDecorations(state: EditorState): Decoration[] {
  const own = characterNameColorsKey.getState(state) ?? OFF;
  return [...own.top.find(), ...own.nested.find()].sort((a, b) => a.from - b.from);
}

const isCue = (node: PMNode) => node.type.name === 'character';

/** Unchanged blocks are the same objects after an edit, so a name is worked out once. */
const nameCache = new WeakMap<PMNode, string>();
function cueKey(node: PMNode): string {
  let name = nameCache.get(node);
  if (name === undefined) nameCache.set(node, name = characterKey(node.textContent));
  return name;
}

function findCues(doc: PMNode): { top: Cue[]; nested: Cue[] } {
  const top: Cue[] = [];
  const nested: Cue[] = [];
  const add = (list: Cue[], node: PMNode, from: number) => {
    const name = cueKey(node);
    if (name) list.push({ from, node, name });
  };
  doc.forEach((block, offset) => {
    if (isCue(block)) add(top, block, offset);
    else if (!block.isTextblock) {
      block.descendants((node, pos) => {
        if (isCue(node)) add(nested, node, offset + 1 + pos);
        return !node.isTextblock;
      });
    }
  });
  return { top, nested };
}

const draw = (cue: Cue, color: string) => Decoration.node(cue.from, cue.from + cue.node.nodeSize, {
  class: 'character-name-color', style: `--character-name-color: ${color}`,
});

/**
 * A set of decorations on blocks of the document itself, in order.
 *
 * `DecorationSet.create` and `.map` both search the document from its start for
 * every decoration: 1,300 cues in a 3,000-block script cost 10–20 ms on every
 * key. These positions come straight from a walk of the same document, so there
 * is nothing to search for, and ProseMirror's own (internal) constructor takes
 * them as they are.
 */
const blockDecorations = (sorted: Decoration[]): DecorationSet => (sorted.length
  ? new (DecorationSet as unknown as new (local: Decoration[], children: never[]) => DecorationSet)(sorted, [])
  : DecorationSet.empty);

function sameEntries(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): boolean {
  return a.size === b.size && [...a].every(([key, value]) => b.get(key) === value);
}

/** `typingAt` is where the cue being typed in starts; `tr` is given for an edit under the same config. */
function build(doc: PMNode, config: NameColorConfig, prev: NameColorState, typingAt: number | null, tr?: Transaction): NameColorState {
  const found = findCues(doc);
  const cues = [...found.top, ...found.nested].sort((a, b) => a.from - b.from);

  // Each letter of a new name would otherwise count as a character of its own
  // and take a colour, changing it with every key.
  const current = typingAt === null ? undefined : cues.find((c) => c.from === typingAt);
  const typing = !!current && !prev.assigned.has(current.name) && !config.chosen.has(current.name)
    && !cues.some((c) => c !== current && c.name === current.name);
  const shown = (list: Cue[]) => (typing ? list.filter((c) => c !== current) : list);

  const names = [...new Set(shown(cues).map((c) => c.name))];
  const assigned = assignNameColors(names.filter((name) => !config.chosen.has(name)), prev.assigned);
  const colors = tr && sameEntries(assigned, prev.assigned) && names.every((name) => prev.colors.has(name)) ? prev.colors
    : new Map(names.map((name) => [
      name,
      readableOn(config.chosen.get(name) ?? CHARACTER_NAME_PALETTE[assigned.get(name) ?? 0], config.paper, config.minContrast),
    ]));

  const nestedCues = shown(found.nested);
  const nestedUnchanged = !!tr && colors === prev.colors && nestedCues.length === prev.nestedCues.length
    && nestedCues.every((c, i) => c.node === prev.nestedCues[i].node);
  let nested = nestedUnchanged ? prev.nested.map(tr.mapping, doc) : null;
  // A block can be moved whole, which mapping sees as deleted and inserted.
  if (!nested || nested.find().length !== nestedCues.length) {
    nested = DecorationSet.create(doc, nestedCues.map((c) => draw(c, colors.get(c.name)!)));
  }
  return {
    config, assigned, colors, typing, nested, nestedCues,
    top: blockDecorations(shown(found.top).map((c) => draw(c, colors.get(c.name)!))),
  };
}

/** Where the cue holding the caret starts, or null when the caret is not in one. */
function cueAtCaret(state: EditorState): number | null {
  const { $head } = state.selection;
  return $head.depth > 0 && isCue($head.parent) ? $head.before() : null;
}

/** Whether an edit stayed inside the block at `pos`: typing, not a script being loaded. */
function isWithinBlock(tr: Transaction, pos: number): boolean {
  const end = pos + (tr.doc.nodeAt(pos)?.nodeSize ?? 0);
  return tr.mapping.maps.every((map, i) => {
    const rest = tr.mapping.slice(i + 1);
    let within = true;
    map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      if (rest.map(newStart, -1) < pos || rest.map(newEnd, 1) > end) within = false;
    });
    return within;
  });
}

export const CharacterNameColors = Extension.create({
  name: 'characterNameColors',

  addProseMirrorPlugins() {
    return [
      new Plugin<NameColorState>({
        key: characterNameColorsKey,
        state: {
          init: () => OFF,
          apply(tr, prev, _old, state): NameColorState {
            try {
              const next = tr.getMeta(characterNameColorsKey) as NameColorConfig | null | undefined;
              if (next === null) return OFF;
              if (next) return build(state.doc, next, prev, null);
              if (!prev.config) return prev;
              const caret = cueAtCaret(state);
              if (tr.docChanged) return build(state.doc, prev.config, prev, caret !== null && isWithinBlock(tr, caret) ? caret : null, tr);
              if (prev.typing && tr.selectionSet) return build(state.doc, prev.config, prev, caret, tr);
              return prev;
            } catch (err) {
              // Names without a colour are still names: never stop an edit for this.
              console.warn('[characterNameColors] could not colour the names', err);
              return { ...OFF, config: prev.config, assigned: prev.assigned };
            }
          },
        },
        props: { decorations: (state) => characterNameColorsKey.getState(state)?.top },
      }),
      new Plugin({
        key: nestedKey,
        props: { decorations: (state) => characterNameColorsKey.getState(state)?.nested },
      }),
    ];
  },
});
