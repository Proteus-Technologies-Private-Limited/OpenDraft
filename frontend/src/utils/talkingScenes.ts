/**
 * Script Health's check for talk: a speech that runs long, and a stretch of
 * dialogue with nothing to look at in between.
 *
 * Both are measured in the lines pagination breaks them into, so the numbers
 * are the ones on the page, in any language.
 */
import type { Node as PmNode } from '@tiptap/pm/model';
import { besidePlacements, charsPerLineFor, getPageMetrics, type TemplateHints } from '../editor/pagination';
import { SUGGEST_DELETE } from '../editor/suggestions';
import type { PageLayout } from '../stores/editorStore';
import { isTitlePageRuleId } from '../stores/formattingTypes';
import { dualCharsPerLine, dualDialogueLineCount } from './dualDialogue';
import { fontScaleOf } from './fontScale';
import { lineMultiplierFor } from './lineSpacing';
import { isNonPrintingType } from './nonPrinting';
import { getTextLines } from './wrapText';

export type TalkingCheck = 'longSpeech' | 'talkingScene';

export interface TalkingFinding {
  check: TalkingCheck;
  position: number;
  /** What is said first. */
  excerpt: string;
  /** For longSpeech: its lines of dialogue. */
  lines?: number;
  /** For talkingScene: its length, to a tenth of a page. */
  pages?: number;
}

export interface TalkingLimits {
  /** A speech of more lines than this is listed. */
  speechLines: number;
  /** So is a longer stretch of dialogue than this, in pages. */
  dialoguePages: number;
}

export interface TalkingInput extends TalkingLimits {
  layout: PageLayout;
  hints: TemplateHints;
}

/** The text without what a suggestion strikes out. */
function textOf(node: PmNode): string {
  let text = '';
  node.forEach((child) => {
    if (child.type.name === 'hardBreak') text += '\n';
    else if (!child.marks.some((mark) => mark.type.name === SUGGEST_DELETE)) text += child.text ?? '';
  });
  return text;
}

interface Speech { position: number; lines: number; said: string }

export function talkingFindings(doc: PmNode, { speechLines, dialoguePages, layout, hints }: TalkingInput): TalkingFinding[] {
  const findings: TalkingFinding[] = [];
  const scale = fontScaleOf(layout);
  const { linesPerPage } = getPageMetrics(layout);
  /** Speech set on its character name's line shares that much of its height with it. */
  const shared = new Map(besidePlacements(doc, hints, scale).map(({ index, nameLines }) => [index, nameLines]));

  let speech: Speech | null = null;
  /** A name that nothing has been said under yet: its place, and its height with the space above. */
  let cue: { position: number; lines: number } | null = null;
  let stretch: { position: number; lines: number; said: string; speeches: number } | null = null;

  const listIfLong = ({ position, lines, said }: Speech) => {
    if (lines > speechLines) findings.push({ check: 'longSpeech', position, excerpt: said, lines });
  };
  const endSpeech = () => {
    if (speech) listIfLong(speech);
    speech = null;
    cue = null;
  };
  const endStretch = () => {
    endSpeech();
    // One speech alone is not a conversation; its length is the other check's.
    if (stretch && stretch.speeches > 1 && stretch.lines > dialoguePages * linesPerPage) {
      const pages = Math.ceil((stretch.lines / linesPerPage) * 10 - 1e-6) / 10;
      findings.push({ check: 'talkingScene', position: stretch.position, excerpt: stretch.said, pages });
    }
    stretch = null;
  };
  /** `space` is the blank line above, which the first line of a stretch does not count. */
  const goOn = (position: number, lines: number, space: number, said: string, speeches: number) => {
    if (!stretch) stretch = { position, lines, said, speeches };
    else {
      stretch.lines += space + lines;
      stretch.speeches += speeches;
      stretch.said ||= said;
    }
  };

  doc.forEach((node, offset, index) => {
    const type = node.type.name;
    const position = offset + 1;
    if (type === 'titlePage' || isNonPrintingType(type) || isTitlePageRuleId(type)) return;
    const space = hints.spaceBefore[type] ?? 0;

    if (type === 'dualDialogue') {
      endSpeech();
      const columns: { type: string; text: string }[][] = [];
      let first = '';
      let speeches = 0;
      node.forEach((column, columnOffset) => {
        const blocks: { type: string; text: string }[] = [];
        const own: Speech = { position: position + columnOffset + 2, lines: 0, said: '' };
        column.forEach((child) => {
          const text = textOf(child);
          blocks.push({ type: child.type.name, text });
          if (child.type.name !== 'dialogue' || !text.trim()) return;
          own.lines += getTextLines(text, dualCharsPerLine('dialogue'));
          own.said ||= text;
        });
        columns.push(blocks);
        if (own.said) speeches++;
        first ||= own.said;
        listIfLong(own);
      });
      if (speeches) goOn(position + 2, dualDialogueLineCount(columns), space, first, speeches);
      return;
    }

    const text = textOf(node);
    // An empty line is where the cursor rests; it shows nothing.
    if (!text.trim() && type !== 'sceneHeading' && type !== 'screenplayImage') return;
    const printed = getTextLines(text, charsPerLineFor(hints, type, type, scale));
    const height = printed * lineMultiplierFor(hints, type, type);
    if (type === 'character') {
      endSpeech();
      cue = { position, lines: space + height };
    } else if (type === 'dialogue' || type === 'parenthetical') {
      const isDialogue = type === 'dialogue';
      const starts = isDialogue && !speech?.said;
      const from = cue?.position ?? position;
      if (cue) goOn(cue.position, cue.lines - (stretch ? 0 : hints.spaceBefore.character ?? 0), 0, '', 0);
      cue = null;
      speech ??= { position: from, lines: 0, said: '' };
      if (isDialogue) {
        speech.lines += printed;
        speech.said ||= text;
      }
      goOn(position, height - Math.min(height, shared.get(index) ?? 0), space, isDialogue ? text : '', starts ? 1 : 0);
    } else {
      // Action, a new scene, a shot, a picture, a song, a text message: something else to look at.
      endStretch();
    }
  });
  endStretch();
  return findings;
}
