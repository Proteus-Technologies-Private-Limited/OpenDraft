/**
 * Highlighting characters' lines in a PDF — an actor's copy, with their cues,
 * parentheticals and dialogue marked as with a highlighter pen.
 *
 * Works on a copy of the document: each chosen character's lines get a
 * `highlight` mark in that character's colour, which the PDF exporter draws as
 * it draws any highlight. A clean copy (text colours off) loses the writer's
 * own colours and highlights first, so only the characters' lines stand out.
 */
import type { JSONContent } from '@tiptap/react';
import { cueName } from './scriptStatistics';
import { jsonBlockText } from './nodeText';
import { isNonPrintingType } from './nonPrinting';

/** Light enough to read black text through, and told apart from each other. */
export const CHARACTER_HIGHLIGHT_COLORS = ['#fff176', '#a5d6a7', '#90caf9', '#f48fb1', '#ffcc80', '#ce93d8'] as const;

/** The colour the n-th chosen character is highlighted in. */
export function characterHighlightColor(index: number): string {
  return CHARACTER_HIGHLIGHT_COLORS[index % CHARACTER_HIGHLIGHT_COLORS.length];
}

/** Blocks that carry on the speech of the cue above them. */
const SPEECH = new Set(['parenthetical', 'dialogue', 'lyrics']);

type Mark = NonNullable<JSONContent['marks']>[number];

function withoutColours(marks: Mark[]): Mark[] {
  return marks.flatMap((mark): Mark[] => {
    if (mark.type === 'highlight') return [];
    if (mark.type !== 'textStyle' || !mark.attrs?.color) return [mark];
    const attrs = { ...mark.attrs };
    delete attrs.color;
    return [{ ...mark, attrs }];
  });
}

const withoutHighlights = (marks: Mark[]): Mark[] => marks.filter((mark) => mark.type !== 'highlight');

function paint(node: JSONContent, colour: string | null, clean: boolean): JSONContent {
  if (!node.content) return node;
  return {
    ...node,
    content: node.content.map((child) => {
      if (child.type !== 'text') return child;
      let marks = child.marks ?? [];
      // A clean copy loses the writer's colours; otherwise only a character's
      // highlight takes the place of the writer's, and text colour stays.
      if (clean) marks = withoutColours(marks);
      else if (colour) marks = withoutHighlights(marks);
      if (colour) marks = [...marks, { type: 'highlight', attrs: { color: colour } }];
      return marks.length ? { ...child, marks } : { ...child, marks: undefined };
    }),
  };
}

/** Blocks that hold other blocks rather than text. A cue's speech never runs out of one. */
const CONTAINERS = new Set(['dualDialogue', 'dualDialogueColumn', 'avBlock', 'avRow', 'avCell']);

/**
 * `names` are character names as speakingCharacters() gives them; each is
 * highlighted in characterHighlightColor(its index).
 *
 * `cues` is the same document before labels were written into its text
 * (withElementNumbers' inlineAsText): cue names are read from it, so a
 * numbered cue still matches. It must have the same blocks as `doc`.
 */
export function highlightCharacterLines(
  doc: JSONContent, names: readonly string[], options: { clean: boolean; cues?: JSONContent },
): JSONContent {
  const colours = new Map(names.map((name, i) => [cueName(name), characterHighlightColor(i)]));
  const walk = (content: JSONContent[], source: JSONContent[]): JSONContent[] => {
    let colour: string | null = null;
    return content.map((node, i) => {
      if (CONTAINERS.has(node.type ?? '')) {
        colour = null;
        return { ...node, content: walk(node.content ?? [], source[i]?.content ?? []) };
      }
      // Off the page, so it does not come between a cue and its speech.
      if (isNonPrintingType(node.type)) return node;
      if (node.type === 'character') colour = colours.get(cueName(jsonBlockText(source[i] ?? node))) ?? null;
      else if (!SPEECH.has(node.type ?? '')) colour = null;
      return paint(node, colour, options.clean);
    });
  };
  return { ...doc, content: walk(doc.content ?? [], (options.cues ?? doc).content ?? []) };
}
