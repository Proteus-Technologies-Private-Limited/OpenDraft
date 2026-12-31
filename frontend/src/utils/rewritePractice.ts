/**
 * Rewrite practice: learn how a scene works by rebuilding it. The writer notes
 * a short hint for each thing that happens in it, rewrites it from the hints
 * with the scene hidden, then compares the two. With the hints shuffled, they
 * put them in order first, which practises structure.
 *
 * A practice works on a copy of the scene taken when it starts, so nothing in
 * the script is ever written to, and the comparison is with the scene the
 * hints were made from even if it has changed since. Practices are kept in the
 * script's document data under `rewritePractice`.
 */
import type { JSONContent } from '@tiptap/react';
import type { Node as PmNode } from '@tiptap/pm/model';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import type { LinkableScene } from './beatScenes';
import { isNonPrintingType } from './nonPrinting';
import { jsonBlockText } from './nodeText';

export const PRACTICE_KEY = 'rewritePractice';

/** The elements a practice can hold; anything else, such as AV cell text, is kept as General. */
export const PRACTICE_ELEMENTS: ReadonlySet<string> = new Set([
  'sceneHeading', 'action', 'character', 'dialogue', 'parenthetical', 'transition', 'general', 'shot',
  'newAct', 'endOfAct', 'lyrics', 'showEpisode', 'castList', 'customElement',
]);

export interface RewritePractice {
  id: string;
  /** The scene as it was named when the practice started. */
  number: string;
  heading: string;
  /** When it started, as an ISO date and time. */
  started: string;
  /** The copy of the scene. */
  scene: JSONContent[];
  /** One hint a line, as typed. */
  hints: string;
  /** Shuffled hints in the order the writer has them now, by their place in `hintLines`; null when not shuffled. */
  order: number[] | null;
  rewrite: JSONContent[];
  /** Whether the scene has been hidden to rewrite it. */
  hidden: boolean;
}

const KEPT_MARKS = new Set(['bold', 'italic', 'underline']);
const KEPT_ATTRS = ['customTypeId', 'customLabel', 'lang', 'dir'];
const isInline = (node: JSONContent) => node.type === 'text' || node.type === 'hardBreak';
const hasText = (block: JSONContent) => jsonBlockText(block).trim() !== '';

/** Plain script lines from any script content: text, element and basic emphasis, with columns read one after the other. */
export function practiceBlocks(nodes: unknown): JSONContent[] {
  if (!Array.isArray(nodes)) return [];
  return nodes.flatMap((node: JSONContent | null): JSONContent[] => {
    if (!node || typeof node !== 'object' || typeof node.type !== 'string' || isNonPrintingType(node.type)) return [];
    const children = Array.isArray(node.content) ? node.content.filter(Boolean) : [];
    if (children.some((child) => !isInline(child) && Array.isArray(child.content))) return practiceBlocks(children);
    const content = children.filter((child) => (child.type === 'text' ? typeof child.text === 'string' && child.text : isInline(child)))
      .map((child) => {
        const marks = child.marks?.filter((mark) => KEPT_MARKS.has(mark.type)).map(({ type }) => ({ type }));
        return { type: child.type, ...(child.type === 'text' ? { text: child.text } : {}), ...(marks?.length ? { marks } : {}) };
      });
    const attrs = Object.fromEntries(KEPT_ATTRS.filter((key) => node.attrs?.[key]).map((key) => [key, node.attrs![key]]));
    return [{
      type: PRACTICE_ELEMENTS.has(node.type) ? node.type : 'general',
      ...(Object.keys(attrs).length ? { attrs } : {}),
      ...(content.length ? { content } : {}),
    }];
  });
}

/** A copy of the scene: from its heading to the next heading or act line, without suggestions nobody accepted. */
export function copyScene(doc: PmNode, scene: LinkableScene): JSONContent[] {
  const nodes: JSONContent[] = [];
  let done = false;
  doc.forEach((node, pos) => {
    if (pos < scene.pos || done) return;
    if (pos > scene.pos && ['sceneHeading', 'newAct', 'endOfAct'].includes(node.type.name)) done = true;
    else nodes.push(node.toJSON() as JSONContent);
  });
  return practiceBlocks(withoutSuggestionsJSON({ type: 'doc', content: nodes }).content).filter(hasText);
}

/** Whether there is anything under the heading to rewrite. */
export const canPractise = (blocks: readonly JSONContent[]): boolean =>
  blocks.some((block) => block.type !== 'sceneHeading' && hasText(block));

/** The empty page a rewrite starts from: the scene's heading and a blank line. */
export function blankRewrite(scene: readonly JSONContent[]): JSONContent[] {
  const heading = scene[0]?.type === 'sceneHeading' ? [scene[0]] : [];
  return [...heading, { type: 'action' }];
}

export function newPractice(id: string, scene: LinkableScene, blocks: JSONContent[], now: Date): RewritePractice {
  return {
    id, number: scene.number, heading: scene.heading, started: now.toISOString(),
    scene: blocks, hints: '', order: null, rewrite: blankRewrite(blocks), hidden: false,
  };
}

/** Whether anything was written beyond the page the rewrite started from. */
export const hasRewrite = (practice: Pick<RewritePractice, 'scene' | 'rewrite'>): boolean => {
  const text = (blocks: readonly JSONContent[]) => blocks.map(jsonBlockText).join('\n').trim();
  return text(practice.rewrite) !== '' && text(practice.rewrite) !== text(blankRewrite(practice.scene));
};

export const hintLines = (hints: string): string[] => hints.split('\n').map((line) => line.trim()).filter(Boolean);

/** The practice with its hints retyped. A shuffled order goes when the hints it was made for do. */
export function withHints(practice: RewritePractice, hints: string): RewritePractice {
  const same = hintLines(hints).join('\n') === hintLines(practice.hints).join('\n');
  return { ...practice, hints, order: same ? practice.order : null };
}

/** `count` places in a random order that is never the one they started in, when there are two or more. */
export function shuffledOrder(count: number, random: () => number = Math.random): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (count > 1 && order.every((place, i) => place === i)) order.push(order.shift()!);
  return order;
}

/** The order with the hint at `from` moved up or down one. */
export function moveHint(order: readonly number[], from: number, by: 1 | -1): number[] {
  const next = [...order];
  const to = from + by;
  if (to >= 0 && to < next.length) [next[from], next[to]] = [next[to], next[from]];
  return next;
}

const PRINTED_IN_CAPITALS = new Set(['sceneHeading', 'character', 'transition', 'shot']);

/**
 * A side of the comparison. Headings, names and transitions show in capitals
 * however they were typed, so "Anna" for "ANNA" is not a difference.
 */
export function comparisonDoc(blocks: readonly JSONContent[]): JSONContent {
  return {
    type: 'doc',
    content: blocks.filter(hasText).map((block) => (PRINTED_IN_CAPITALS.has(block.type ?? '')
      ? { ...block, content: block.content?.map((child) => (child.text ? { ...child, text: child.text.toUpperCase() } : child)) }
      : block)),
  };
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** The practices a script holds, whatever a file or collaborator sent, newest first. */
export function readPractices(raw: unknown): RewritePractice[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.flatMap((value: Partial<RewritePractice> | null) => {
    if (!value || typeof value !== 'object' || !text(value.id) || seen.has(value.id!)) return [];
    const scene = practiceBlocks(value.scene);
    if (!canPractise(scene)) return [];
    seen.add(value.id!);
    const hints = text(value.hints);
    const places = hintLines(hints).map((_, i) => i);
    const order = Array.isArray(value.order) && value.order.length === places.length && places.every((i) => value.order!.includes(i))
      ? [...value.order] : null;
    const rewrite = practiceBlocks(value.rewrite);
    return [{
      id: value.id!, number: text(value.number), heading: text(value.heading), started: text(value.started),
      scene, hints, order, rewrite: rewrite.length ? rewrite : blankRewrite(scene), hidden: value.hidden === true,
    }];
  }).sort((a, b) => b.started.localeCompare(a.started));
}

/** The saved practices with this one added, or in place of its earlier self. */
export const withPractice = (raw: unknown, practice: RewritePractice): RewritePractice[] =>
  [practice, ...readPractices(raw).filter((p) => p.id !== practice.id)];

/** Whether the script holds this practice exactly as it was last kept, so it is still the script the practice came from. */
export const holdsPractice = (raw: unknown, practice: RewritePractice): boolean => {
  const held = readPractices(raw).find((p) => p.id === practice.id);
  return !!held && JSON.stringify(held) === JSON.stringify(readPractices([practice])[0]);
};

/** The saved practices without one; undefined, which clears the entry, when it was the last. */
export function withoutPractice(raw: unknown, id: string): RewritePractice[] | undefined {
  const left = readPractices(raw).filter((p) => p.id !== id);
  return left.length ? left : undefined;
}
