/**
 * A treatment's outline as the skeleton of a script: acts become act markers,
 * scenes become scene headings, and the words under a scene become its
 * synopsis, where the Navigator, the index cards and the outline beside the
 * script show them. Nothing the writer wrote is dropped: text with no scene to
 * belong to is kept as a synopsis of its section, or as a note under its act.
 * Neither is printed.
 *
 * A scene is a line that opens the way a scene heading does (INT., EXT.), in
 * any style. A writer who names scenes instead ("The Heist") can have every
 * heading made a scene.
 */
import type { JSONContent } from '@tiptap/core';
import { DEFAULT_PAGE_LAYOUT } from '../stores/editorStore';
import { isSystemTemplateId } from '../stores/formattingTemplateStore';
import { INDUSTRY_STANDARD_ID, type FormattingTemplate } from '../stores/formattingTypes';
import { actOutline, endOfActName } from './actStructure';

export type OutlinePartKind = 'act' | 'endOfAct' | 'scene' | 'section' | 'text';

export interface OutlinePart {
  kind: OutlinePartKind;
  /** The act, scene or section's heading; for `text`, empty. */
  heading: string;
  /** The heading level it had in the treatment, 1 for a line that was not a heading. */
  level: number;
  /** What the treatment says about it, one entry a line. */
  lines: string[];
}

interface Line {
  text: string;
  /** 1 to 3 for a heading, 0 for anything else. */
  level: number;
}

const NUMBER = String.raw`(?:(?:scene\s+)?\d+[a-z]?\s*[.):–—-]?\s+)?`;
const SCENE = new RegExp(String.raw`^${NUMBER}((?:INT\.?\s*/\s*EXT|EXT\.?\s*/\s*INT|I\s*/\s*E|E\s*/\s*I|INT|EXT)[.\s]\s*\S.*|EST\.\s*[^\s\d].*)$`, 'i');
/** "INT. KITCHEN - DAY. Maya burns the toast.": the time of day ends the heading. */
const TIMED = /^(.*?[-–—,.]\s*(?:DAY|NIGHT|MORNING|AFTERNOON|EVENING|DAWN|DUSK|SUNRISE|SUNSET|NOON|MIDNIGHT|LATER|CONTINUOUS|SAME(?: TIME)?)(?:\s*\([^)]*\))?)\s*([.:]|[-–—])\s+(\S.*)$/i;
/** Longer than this, a line is a heading with its description run on. */
const LONGEST_HEADING = 80;

const ACT_NAME = String.raw`(?:act\s+(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+|[ivx]+)|teaser|cold\s+open(?:ing)?|tag|prologue|epilogue)`;
const ACT = new RegExp(String.raw`^${ACT_NAME}\.?(?:\s*[:(–—-].*)?$`, 'i');
const END_OF_ACT = new RegExp(String.raw`^end\s+(?:of\s+)?${ACT_NAME}\.?$`, 'i');

const isAct = ({ text, level }: Line) => ACT.test(text) && (level > 0 || text.length <= LONGEST_HEADING);

function inlineText(node: JSONContent): string {
  if (typeof node.text === 'string') return node.text;
  if (node.type === 'hardBreak') return '\n';
  return (node.content ?? []).map(inlineText).join('');
}

/** The treatment as lines, list items marked the way they look. */
function linesOf(blocks: readonly JSONContent[], prefix = ''): Line[] {
  return blocks.flatMap((block): Line[] => {
    if (block.type === 'bulletList' || block.type === 'orderedList') {
      const start = typeof block.attrs?.start === 'number' ? block.attrs.start : 1;
      return (block.content ?? []).flatMap((item, i) => {
        const mark = block.type === 'orderedList' ? `${start + i}. ` : '• ';
        const indent = prefix.replace(/\S/g, ' ');
        return (item.content ?? []).flatMap((child, n) => linesOf([child], n === 0 ? indent + mark : `${indent}  `));
      });
    }
    if (block.type === 'blockquote') return linesOf(block.content ?? [], prefix);
    return inlineText(block).split('\n').flatMap((raw, i): Line[] => {
      const text = raw.replace(/\s+/g, ' ').trim();
      if (!text) return [];
      if (block.type === 'heading' && i === 0) return [{ text, level: Number(block.attrs?.level) || 1 }];
      return [{ text: (i === 0 ? prefix : prefix.replace(/\S/g, ' ')) + text, level: 0 }];
    });
  });
}

/** The scene heading a line opens with and what follows it, or null. */
function sceneOf({ text, level }: Line): { heading: string; rest: string } | null {
  const match = SCENE.exec(text.replace(/^\s*•\s+/, '').trim());
  if (!match) return null;
  const line = match[1];
  if (level > 0) return { heading: line, rest: '' };
  const timed = TIMED.exec(line);
  // "DAY - LATER" and "NIGHT - FLASHBACK" are still the heading; a sentence is not.
  if (timed && (timed[2] === '.' || timed[2] === ':' || (timed[3].length > 25 && /\p{Ll}{2}/u.test(timed[3])))) {
    return { heading: timed[1], rest: timed[3] };
  }
  if (line.length <= LONGEST_HEADING) return { heading: line, rest: '' };
  const sentence = /^((?:INT|EXT|EST|I\/E|E\/I)[^a-z]*\S.*?[^.\s]{4,})[.:]\s+(\S.*)$/i.exec(line);
  return sentence ? { heading: sentence[1], rest: sentence[2] } : { heading: line, rest: '' };
}

/** True when the treatment has lines that open like a scene heading. */
export function hasSceneLines(doc: JSONContent): boolean {
  return linesOf(doc.content ?? []).some((line) => sceneOf(line) !== null);
}

/** Read a treatment's outline. `headingsAreScenes` also makes scenes of headings that do not start INT. or EXT. */
export function readOutline(doc: JSONContent, { headingsAreScenes }: { headingsAreScenes: boolean }): OutlinePart[] {
  const lines = linesOf(doc.content ?? []);
  const namedActs = lines.some(isAct);
  const plain = (line: Line) => line.level > 0 && !isAct(line) && !END_OF_ACT.test(line.text) && !sceneOf(line);
  // Heading 1 is the treatment's Act style, so its headings are scenes only when nothing is below them anywhere.
  const sceneLevel = lines.some((line) => plain(line) && line.level > 1) ? 2 : 1;

  /** The lines under a heading, up to the next one as high. */
  const under = (index: number): Line[] => {
    const next = lines.findIndex((line, i) => i > index && line.level > 0 && line.level <= lines[index].level);
    return lines.slice(index + 1, next < 0 ? undefined : next);
  };
  const isNamedScene = (index: number) => headingsAreScenes && lines[index].level >= sceneLevel
    && plain(lines[index]) && !under(index).some((line) => line.level > 0 || sceneOf(line));

  const parts: OutlinePart[] = [];
  const start = (kind: OutlinePartKind, heading: string, level: number) => {
    parts.push({ kind, heading, level: level || 1, lines: [] });
  };
  /** The heading level of the scene being read: deeper headings are part of what is said about it. */
  let sceneAt = 0;
  lines.forEach((line, index) => {
    const { text, level } = line;
    const scene = sceneOf(line);
    if (scene) {
      start('scene', scene.heading, level);
      if (scene.rest) parts[parts.length - 1].lines.push(scene.rest);
      sceneAt = level;
    } else if (END_OF_ACT.test(text)) {
      start('endOfAct', text, level);
      sceneAt = 0;
    } else if (isAct(line)) {
      start('act', text, level);
      sceneAt = 0;
    } else if (level > 0 && !(sceneAt > 0 && level > sceneAt)) {
      if (isNamedScene(index)) {
        start('scene', text, level);
        sceneAt = level;
        return;
      }
      const inside = under(index);
      const opensScenes = level === 1 && !namedActs
        && inside.some((below, i) => sceneOf(below) !== null || isNamedScene(index + 1 + i));
      start(opensScenes ? 'act' : 'section', text, level);
      sceneAt = 0;
    } else {
      const last = parts[parts.length - 1];
      if (!last || last.kind === 'endOfAct') start('text', '', 0);
      parts[parts.length - 1].lines.push(text);
    }
  });
  return parts;
}

const block = (type: string, text = '', attrs?: Record<string, unknown>): JSONContent => ({
  type,
  ...(attrs && { attrs }),
  ...(text && { content: [{ type: 'text', text }] }),
});

/**
 * The script for an outline: a scene heading with its synopsis and an empty
 * line to write on for each scene. A format that closes its acts gets the
 * closing markers too, unless the outline has its own.
 */
export function outlineToScript(parts: readonly OutlinePart[], template: FormattingTemplate | null): JSONContent {
  const outline = template && !parts.some((part) => part.kind === 'endOfAct') ? actOutline(template) : null;
  const content: JSONContent[] = [];
  let open: string | null = null;
  const closeAct = () => {
    const end = outline && open ? endOfActName(outline, open) : null;
    if (end) content.push(block('endOfAct', end));
    open = null;
  };
  for (const part of parts) {
    const synopsis = part.lines.join('\n');
    if (part.kind === 'act') {
      closeAct();
      open = part.heading.split(/\s*[:(–—]|\s+-\s/)[0].replace(/\.$/, '').toUpperCase();
    }
    switch (part.kind) {
      case 'scene':
        content.push(block('sceneHeading', part.heading, { synopsis }), block('action'));
        break;
      case 'section':
        content.push(block('section', part.heading, { level: part.level, synopsis }));
        break;
      case 'act':
      case 'endOfAct':
        content.push(block(part.kind === 'act' ? 'newAct' : 'endOfAct', part.heading));
        content.push(...part.lines.map((line) => block('note', line)));
        break;
      case 'text':
        content.push(...part.lines.map((line) => block('note', line)));
    }
  }
  closeAct();
  return { type: 'doc', content };
}

/** The script to store: the skeleton with what its format brings to a new script. */
export function newScriptContent(parts: readonly OutlinePart[], template: FormattingTemplate | null): Record<string, unknown> {
  const format = template && template.id !== INDUSTRY_STANDARD_ID ? template : null;
  return {
    ...outlineToScript(parts, template),
    _templateId: format?.id ?? null,
    ...(format && !isSystemTemplateId(format.id) && { _templateSnapshot: JSON.parse(JSON.stringify(format)) }),
    _pageLayout: { ...DEFAULT_PAGE_LAYOUT, ...format?.pageLayout },
    _sceneHeadingSpaceBefore: null,
    ...(format?.sceneLetters && { _sceneLetters: true }),
  };
}
