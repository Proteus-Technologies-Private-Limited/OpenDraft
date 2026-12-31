/**
 * StudioBinder (.sbx) import.
 *
 * StudioBinder does not publish the format. An export is an HTML fragment with
 * one <div class="divtypeN"> per paragraph, where N is the element type:
 *
 *   0 scene heading   1 general         2 action       3 character
 *   4 parenthetical   5 dialogue        6 transition   7 shot
 *   8 cast list       9 act            10 dual dialogue
 *  11 page break
 *
 * A scene heading also has a `data-scene`. 0, 1, 2, 3 and 5 are known from a
 * real export; the rest are known only second-hand, so the reader accepts more
 * than one shape for them and says so when it has to guess: a div may hold
 * other divs, a dual dialogue may name its sides (left / right, dual-left /
 * dual-right) or only hold two speeches, and an omitted scene may be marked on
 * the heading or on a span inside it.
 *
 * The file has no title page and no script title.
 */
import { OMITTED_TEXT } from '../editor/omitScene';
import { plainTextOf, runsToContent, type ArchiveImportResult, type ImportNode } from './importArchive';
import { inlineRuns, parseAttributes } from './importHtml';

const TYPES: Record<string, string> = {
  0: 'sceneHeading',
  // i18n-ignore import-format data key, not UI text
  1: 'general',
  2: 'action',
  3: 'character',
  4: 'parenthetical',
  5: 'dialogue',
  6: 'transition',
  7: 'shot',
  8: 'general',
  9: 'newAct',
  // Text put straight into a dual dialogue block, outside either speech.
  10: 'dialogue',
};
const DUAL = '10';
const PAGE_BREAK = '11';

/** What a dual-dialogue column may hold (editor/extensions/DualDialogue). */
const SPEECH_TYPES = new Set(['character', 'dialogue', 'parenthetical']);

/** Tags that start a line of their own. Any other tag is inline. */
const BLOCK_TAGS = new Set(['div', 'p', 'li', 'ul', 'ol', 'section', 'article', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

type Side = 'left' | 'right';

/** Where text falls: the innermost element type, and the dual dialogue and side around it. */
interface Context {
  type: string | null;
  scene: string;
  omitted: boolean;
  /** Which dual dialogue block this is in, or 0. */
  dual: number;
  side: Side | null;
}

interface Paragraph extends Context {
  html: string;
}

interface Block {
  node: ImportNode;
  dual: number;
  side: Side | null;
}

const OUTSIDE: Context = { type: null, scene: '', omitted: false, dual: 0, side: null };

export function parseStudioBinder(source: string): ArchiveImportResult {
  const html = source.replace(/^\uFEFF/, '');
  if (!/<div\b[^>]*\bdivtype\d/i.test(html)) {
    throw new Error('Not a valid StudioBinder script: the file has no screenplay elements.');
  }

  const warnings: string[] = [];
  const unknown = new Set<string>();
  const blocks: Block[] = [];
  let breakBeforeNext = false;

  for (const item of paragraphs(html)) {
    if (item === 'pageBreak') {
      breakBeforeNext = true;
      continue;
    }
    const node = paragraphNode(item, unknown);
    if (!node) continue;
    if (breakBeforeNext) {
      node.attrs = { ...node.attrs, startsNewPage: true };
      breakBeforeNext = false;
    }
    blocks.push({ node, dual: item.dual, side: item.side });
  }

  if (blocks.length === 0) {
    throw new Error('Not a valid StudioBinder script: the file has no text in it.');
  }
  if (unknown.size > 0) {
    warnings.push(`Unrecognised StudioBinder element types imported as Action: ${[...unknown].join(', ')}.`);
  }
  const { nodes, unpaired } = pairDualDialogue(blocks);
  if (unpaired > 0) {
    warnings.push(`Dual dialogue that could not be split into two speakers was imported one after the other (${unpaired}).`);
  }
  if (!keepSceneNumbers(nodes)) {
    warnings.push('The scene numbers in this file are not in order, so they were left out.');
  }
  return { doc: { type: 'doc', content: nodes }, title: '', warnings };
}

/**
 * The file as paragraphs, each with the element it belongs to. Text belongs to
 * the innermost divtype around it, so a div holding other divs gives one
 * paragraph for each, and text between them is not lost.
 */
function paragraphs(html: string): Array<Paragraph | 'pageBreak'> {
  const out: Array<Paragraph | 'pageBreak'> = [];
  const stack: Array<{ tag: string; outer: Context; startsParagraph: boolean }> = [];
  let context = OUTSIDE;
  let current: Paragraph | null = null;
  // A plain <p> or <div> inside an element is a new line of the same paragraph.
  let lineBreak = false;
  let duals = 0;

  const flush = () => {
    if (current) out.push(current);
    current = null;
    lineBreak = false;
  };
  const write = (piece: string) => {
    current ??= { ...context, html: '' };
    if (lineBreak && current.html) current.html += '<br>';
    lineBreak = false;
    current.html += piece;
  };

  const tokens = /<!--[\s\S]*?(?:-->|$)|<[!?][^>]*>|<(script|style|title)\b[\s\S]*?(?:<\/\1\s*>|$)|<(\/?)([a-z][\w:-]*)([^>]*)>|[^<]+|</gi;
  for (const token of html.matchAll(tokens)) {
    const [text, skipped, slash, name, attributes] = token;
    if (skipped || /^<[!?]/.test(text)) continue;
    if (!name) {
      // Whitespace between elements is only how the file is laid out.
      if (current || text.trim()) write(text === '<' ? '&lt;' : text);
      continue;
    }

    const tag = name.toLowerCase();
    if (!BLOCK_TAGS.has(tag)) {
      if (tag === 'html' || tag === 'head' || tag === 'body') continue;
      if (!slash && context.type === '0' && hasClass(parseAttributes(attributes), 'omitted')) {
        write('');
        current!.omitted = true;
      }
      if (current || !slash) write(text);
      continue;
    }

    if (slash) {
      const at = stack.map((open) => open.tag).lastIndexOf(tag);
      if (at < 0) continue;
      const closed = stack.splice(at);
      if (closed.some((open) => open.startsParagraph)) flush();
      else lineBreak = true;
      context = closed[0].outer;
      continue;
    }

    const attrs = parseAttributes(attributes);
    const type = /(?:^|\s)divtype(\d+)(?:\s|$)/i.exec(attrs.class ?? '')?.[1] ?? null;
    // A bare "left" outside a dual dialogue is only alignment.
    const isSide = (name: Side) => hasClass(attrs, `dual-${name}`) || (context.dual > 0 && hasClass(attrs, name));
    const side: Side | null = isSide('left') ? 'left' : isSide('right') ? 'right' : null;
    const dual = type === DUAL || (hasClass(attrs, 'dual') && !context.dual);
    const startsParagraph = type !== null || side !== null || dual;
    stack.push({ tag, outer: context, startsParagraph });
    if (!startsParagraph) {
      lineBreak = true;
      continue;
    }
    flush();
    context = {
      type: type ?? context.type,
      scene: type === null ? context.scene : (attrs['data-scene'] ?? '').trim(),
      omitted: type === null ? context.omitted : attrs['data-omitted'] === 'true',
      dual: dual ? ++duals : context.dual,
      side: side ?? (dual ? null : context.side),
    };
    if (type === PAGE_BREAK) out.push('pageBreak');
    // Kept even with no text in it: the heading holds the omitted scene's number.
    else if (type === '0' && context.omitted) write('');
  }
  flush();
  return out;
}

function hasClass(attrs: Record<string, string>, ...names: string[]): boolean {
  return (attrs.class ?? '').toLowerCase().split(/\s+/).some((name) => names.includes(name));
}

/** One paragraph as an editor block, or null when it is empty. */
function paragraphNode(paragraph: Paragraph, unknown: Set<string>): ImportNode | null {
  // StudioBinder's editor writes some ordinary spaces as non-breaking ones.
  const runs = inlineRuns(paragraph.html).map((run) => ({ ...run, text: run.text.replace(/\u00a0/g, ' ') }));
  let content = runsToContent(runs);
  const text = plainTextOf({ type: '', content }).trim();
  if (paragraph.type === '0' && paragraph.omitted && !text) content = [{ type: 'text', text: OMITTED_TEXT }];
  // Whatever a page break div says is a label, not part of the script.
  else if (!text || paragraph.type === PAGE_BREAK) return null;

  let type = TYPES[paragraph.type ?? ''];
  if (!type) {
    if (paragraph.type) unknown.add(`divtype${paragraph.type}`);
    type = 'action';
  }
  // One type covers both ends of an act; what it says tells them apart.
  if (type === 'newAct' && /^end\b/i.test(text)) type = 'endOfAct';

  const node: ImportNode = { type, content };
  if (type === 'sceneHeading') {
    const attrs: Record<string, unknown> = {};
    if (paragraph.scene) attrs.sceneNumber = paragraph.scene;
    if (paragraph.omitted) attrs.omitted = true;
    if (Object.keys(attrs).length) node.attrs = attrs;
  }
  return node;
}

/**
 * Put the two speeches of each dual dialogue side by side. Where the file does
 * not say which side a line is on, the second character starts the second
 * column. A block that does not come out as two speeches stays as ordinary
 * dialogue, so nothing in it is lost.
 */
function pairDualDialogue(blocks: Block[]): { nodes: ImportNode[]; unpaired: number } {
  const nodes: ImportNode[] = [];
  let unpaired = 0;
  for (let i = 0; i < blocks.length; ) {
    const first = blocks[i];
    if (!first.dual && !first.side) {
      nodes.push(first.node);
      i++;
      continue;
    }
    // Without a block around them, a left side after a right one is the next pair.
    let end = i + 1;
    while (end < blocks.length && blocks[end].dual === first.dual && (first.dual || (
      blocks[end].side && !(blocks[end].side === 'left' && blocks[end - 1].side === 'right')))) end++;
    const group = blocks.slice(i, end);
    i = end;

    let split = group.findIndex((block, at) => at > 0 && block.side === 'right' && group[at - 1].side !== 'right');
    if (split < 0) split = group.findIndex((block, at) => at > 0 && block.node.type === 'character');
    if (split < 0 || !group.every((block) => SPEECH_TYPES.has(block.node.type))) {
      unpaired++;
      nodes.push(...group.map((block) => block.node));
      continue;
    }
    const column = (part: Block[]): ImportNode => ({ type: 'dualDialogueColumn', content: part.map((block) => block.node) });
    const pair: ImportNode = { type: 'dualDialogue', content: [column(group.slice(0, split)), column(group.slice(split))] };
    // Only a top-level block can start a page.
    if (first.node.attrs?.startsNewPage) {
      delete first.node.attrs;
      pair.attrs = { startsNewPage: true };
    }
    nodes.push(pair);
  }
  return { nodes, unpaired };
}

/**
 * Keep `data-scene` where it reads as the script's scene numbers: 1, 2, 12A, in
 * order and each used once. Anything else may be an id of StudioBinder's own,
 * and numbers that are not a running order would arrive as locked production
 * numbers. Returns false when numbers were there but had to be left out.
 */
function keepSceneNumbers(nodes: ImportNode[]): boolean {
  const numbered = nodes.filter((node) => node.attrs?.sceneNumber);
  const numbers = numbered.map((node) => String(node.attrs!.sceneNumber).toUpperCase());
  const areNumbers = numbers.every((number) => /^[A-Z]{0,2}[1-9]\d{0,3}[A-Z]{0,2}$/.test(number));
  const value = (number: string) => parseInt(number.replace(/\D/g, ''), 10);
  const inOrder = new Set(numbers).size === numbers.length
    && numbers.every((number, i) => i === 0 || value(number) >= value(numbers[i - 1]));
  if (areNumbers && inOrder) return true;
  for (const node of numbered) {
    delete node.attrs!.sceneNumber;
    if (!Object.keys(node.attrs!).length) delete node.attrs;
  }
  return !areNumbers;
}
