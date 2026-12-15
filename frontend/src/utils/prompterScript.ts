/**
 * The script as a teleprompter reads it: one line per element, in reading
 * order, optionally just what is said aloud, or one speaker's lines.
 */
import type { JSONContent } from '@tiptap/react';
import { avRowNodes } from './avPdfTable';
import { jsonBlockText } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { characterKey } from './nodeText';

export type PrompterKind = 'heading' | 'action' | 'character' | 'parenthetical' | 'dialogue' | 'transition' | 'direction';

export interface PrompterLine {
  kind: PrompterKind;
  text: string;
}

export interface PrompterOptions {
  /** Only what is said aloud: cues, dialogue, lyrics and AV narration. */
  spokenOnly?: boolean;
  /** Only this character's cues and lines, by cue name. */
  speaker?: string;
}

const SCRIPT_KINDS: Record<string, PrompterKind> = {
  sceneHeading: 'heading',
  shot: 'heading',
  action: 'action',
  character: 'character',
  parenthetical: 'parenthetical',
  dialogue: 'dialogue',
  lyrics: 'dialogue',
  transition: 'transition',
};

/** How a paragraph inside an AV cell reads: narration in the audio column is spoken. */
function avKind(type: string, audio: boolean): PrompterKind {
  if (SCRIPT_KINDS[type]) return SCRIPT_KINDS[type];
  return audio && type === 'avPara' ? 'dialogue' : 'direction';
}

function rawLines(doc: JSONContent): PrompterLine[] {
  const lines: PrompterLine[] = [];
  const push = (kind: PrompterKind, node: JSONContent) => {
    const text = jsonBlockText(node).trim();
    if (text) lines.push({ kind, text });
  };
  for (const node of doc.content ?? []) {
    const type = node.type ?? '';
    if (type === 'titlePage' || isNonPrintingType(type) || type === 'screenplayImage') continue;
    if (type === 'dualDialogue') {
      for (const column of node.content ?? []) for (const child of column.content ?? []) push(SCRIPT_KINDS[child.type ?? ''] ?? 'dialogue', child);
    } else if (type === 'avBlock') {
      for (const row of avRowNodes(node)) {
        for (const para of row.video?.content ?? []) push(avKind(para.type ?? '', false), para);
        for (const para of row.audio?.content ?? []) push(avKind(para.type ?? '', true), para);
      }
    } else {
      push(SCRIPT_KINDS[type] ?? 'action', node);
    }
  }
  return lines;
}

export function prompterLines(doc: JSONContent, options: PrompterOptions = {}): PrompterLine[] {
  const lines = rawLines(doc);
  const speaker = options.speaker ? characterKey(options.speaker) : '';
  if (!speaker && !options.spokenOnly) return lines;
  const kept: PrompterLine[] = [];
  let current = '';
  for (const line of lines) {
    if (line.kind === 'character') current = characterKey(line.text);
    else if (line.kind !== 'dialogue' && line.kind !== 'parenthetical') current = '';
    if (speaker && current !== speaker) continue;
    if (options.spokenOnly && line.kind !== 'character' && line.kind !== 'dialogue') continue;
    kept.push(line);
  }
  return kept;
}

/** Everyone with a cue, in the order they first speak. */
export function prompterSpeakers(doc: JSONContent): string[] {
  return [...new Set(rawLines(doc).filter((l) => l.kind === 'character').map((l) => characterKey(l.text)).filter(Boolean))];
}
