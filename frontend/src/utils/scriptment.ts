/**
 * A scriptment turned into script pages, as part of changing its format.
 *
 * Prose becomes Action, or notes that do not print for a writer who would
 * rather write the scene fresh with the prose beside it. Speech written into
 * the prose as a line of its own, "MARA (quietly): Who lit it?", becomes a
 * character cue, a parenthetical and dialogue. Lines already on a cue are left
 * alone, and so is anything the writer keeps other versions of: those belong
 * to the whole line.
 */
import type { Editor } from '@tiptap/core';
import type { Fragment, Node as PMNode } from '@tiptap/pm/model';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { OUTLINE_GROUP } from '../stores/templates/scriptmentTemplate';
import { versionCount } from '../editor/alternates';
import { cueName } from './scriptStatistics';

export type ProseBecomes = 'action' | 'note';

export interface ScriptmentPlan {
  prose: ProseBecomes;
  /** The names whose run-on speech becomes dialogue, as `runOnSpeakers` gives them. */
  speakers: readonly string[];
}

export interface RunOnSpeaker {
  name: string;
  lines: number;
}

type FormatLike = Pick<FormattingTemplate, 'scriptTypeGroup' | 'rules'>;

export const isScriptment = (template: Pick<FormattingTemplate, 'scriptTypeGroup'>) => template.scriptTypeGroup === OUTLINE_GROUP;

/** True when the change is from a scriptment to a format with dialogue: the moment it becomes a script. */
export function becomesScript(from: FormatLike, to: FormatLike): boolean {
  return isScriptment(from) && !isScriptment(to) && !!to.rules.character?.enabled && !!to.rules.dialogue?.enabled;
}

/** A name of up to four words, an optional direction, a colon and something said. "10:30" is a time. */
const SPEECH = /^(\s*)(\p{L}[^:：()\n]{0,39}?)\s*((?:\([^()\n]{1,60}\)\s*)*)[:：](?=\s|["“«「]|[^\p{ASCII}])\s*(?=\S)/u;
/** Kept on the cue; any other bracket is how the line is said. */
const CUE_EXTENSION = /^\((?:V\.?\s?O\.?|O\.?\s?S\.?|O\.?\s?C\.?|CONT['’]?D|PRE-?LAP|ON (?:THE )?PHONE|INTO PHONE|FILTERED|SUBTITLED)\)$/i;
/** Capitals before a colon that nobody says. */
const DIRECTION = /^(?:SUPER(?:S|IMPOSED?|IMPOSITION)?|(?:MAIN |END |OPENING |CLOSING )?(?:TITLES?|CREDITS?)(?: CARDS?)?|TITLED|INSERTS?|CARDS?|SIGNS?|CHYRONS?|CAPTIONS?|CAPTIONED|TEXT(?: MESSAGE)?|LEGEND|HEADLINE|SUBTITLE[SD]?|(?:ON[- ]?)?SCREEN(?: TEXT)?|SFX|VFX|FX|SOUND|MUSIC|SONG|NOTES?|NB|TODO|MONTAGE|SERIES OF SHOTS|INTERCUT|FLASHBACK|FLASH FORWARD|LATER|POV|LOGLINE|THEME|SETTING|TIME|DAY|(?:ACT|SCENE|PART|EPISODE|SEQUENCE|CHAPTER)\b.*|(?:INT|EXT|EST)\b.*|(?:CLOSE|WIDE|ANGLE|PUSH IN|PULL BACK)(?: ON)?\b.*|FADE\b.*|.* TO)$/;
const QUOTED = /^(["“”«„「])([^"“”«»„「」]*)(["“”»」])$/;

interface Speech {
  name: string;
  extensions: string;
  parenthetical: string;
  /** Where the spoken words start in the line. */
  at: number;
}

function speechIn(line: string): Speech | null {
  const match = SPEECH.exec(line);
  if (!match || match[2].trim().split(/\s+/).length > 4 || /[.!?,;…]$/.test(match[2].replace(/\b(?:JR|SR)\.$/i, ''))) return null;
  const brackets = match[3].match(/\([^()]*\)/g) ?? [];
  return {
    name: match[2].trim(),
    extensions: brackets.filter((b) => CUE_EXTENSION.test(b)).join(' '),
    parenthetical: brackets.filter((b) => !CUE_EXTENSION.test(b)).join(' '),
    at: match[0].length,
  };
}

/** A line's text with one character for each position, so an index in it is an offset in the node. */
function positionedText(node: PMNode): string {
  let text = '';
  node.forEach((child) => {
    text += child.isText ? child.text ?? '' : child.type.name === 'hardBreak' ? '\n' : '\uFFFC'.repeat(child.nodeSize);
  });
  return text;
}

const isProse = (node: PMNode) => node.type.name === 'action' && versionCount(node) <= 1;

/** Everyone whose speech is written into the prose, in the order they first speak. */
export function runOnSpeakers(doc: PMNode): RunOnSpeaker[] {
  const cues = new Set<string>();
  doc.descendants((node) => {
    if (node.type.name === 'character') cues.add(cueName(node.textContent));
    return !node.isTextblock;
  });
  const found = new Map<string, { count: number; sure: boolean }>();
  doc.forEach((node) => {
    if (!isProse(node)) return;
    for (const line of positionedText(node).split('\n')) {
      const speech = speechIn(line);
      if (!speech) continue;
      const name = cueName(speech.name);
      const entry = found.get(name) ?? { count: 0, sure: cues.has(name) };
      entry.count += 1;
      // In a script with capitals, a name is written in them; "The problem: ..." is prose.
      if (speech.name === speech.name.toUpperCase() && speech.name !== speech.name.toLowerCase()) entry.sure = true;
      found.set(name, entry);
    }
  });
  return [...found]
    .filter(([name, { count, sure }]) => (cues.has(name) || !DIRECTION.test(name))
      // Hindi, Arabic and others have no capitals to go by: a name comes up more than once.
      && (sure || (count > 1 && name === name.toLowerCase())))
    .map(([name, { count }]) => ({ name, lines: count }));
}

interface Piece {
  type: 'action' | 'note' | 'character' | 'parenthetical' | 'dialogue';
  content: Fragment;
}

/** What one paragraph of prose becomes, or null when it stays as it is. */
function piecesOf(node: PMNode, plan: ScriptmentPlan, speakers: ReadonlySet<string>): Piece[] | null {
  const { schema } = node.type;
  const text = positionedText(node);
  const pieces: Piece[] = [];
  let proseFrom = -1;
  const endProse = (to: number) => {
    if (proseFrom >= 0 && text.slice(proseFrom, to).trim()) pieces.push({ type: plan.prose, content: node.content.cut(proseFrom, to) });
    proseFrom = -1;
  };
  let start = 0;
  for (const line of text.split('\n')) {
    const speech = speechIn(line);
    if (speech && speakers.has(cueName(speech.name))) {
      endProse(Math.max(start - 1, 0));
      const nameAt = start + line.indexOf(speech.name);
      const name = node.content.cut(nameAt, nameAt + speech.name.length);
      pieces.push({ type: 'character', content: speech.extensions ? name.addToEnd(schema.text(` ${speech.extensions}`)) : name });
      if (speech.parenthetical) {
        const at = start + line.indexOf(speech.parenthetical);
        pieces.push({
          type: 'parenthetical',
          content: at >= start ? node.content.cut(at, at + speech.parenthetical.length) : schema.node('parenthetical', null, schema.text(speech.parenthetical)).content,
        });
      }
      const said = line.slice(speech.at).trimEnd();
      const inQuotes = QUOTED.test(said) ? 1 : 0;
      const from = start + speech.at;
      pieces.push({ type: 'dialogue', content: node.content.cut(from + inQuotes, from + said.length - inQuotes) });
    } else if (proseFrom < 0) {
      proseFrom = start;
    }
    start += line.length + 1;
  }
  if (!pieces.length && plan.prose === 'action') return null;
  endProse(text.length);
  // An empty line is somewhere to write, whatever becomes of the prose around it.
  return pieces.length ? pieces : null;
}

/** Turn the open scriptment's prose and run-on speech into script elements, as one step. True when anything changed. */
export function scriptmentToScript(editor: Editor, plan: ScriptmentPlan): boolean {
  const { state } = editor;
  const speakers = new Set(plan.speakers);
  const edits: { pos: number; node: PMNode; nodes: PMNode[] }[] = [];
  state.doc.forEach((node, pos) => {
    if (!isProse(node)) return;
    const pieces = piecesOf(node, plan, speakers);
    if (!pieces) return;
    // What was set on the paragraph (a page break before it, a bookmark) stays where it began.
    edits.push({
      pos, node, nodes: pieces.map(({ type, content }, i) => state.schema.nodes[type].create(i === 0 ? node.attrs : null, content)),
    });
  });
  if (!edits.length) return false;
  const { tr } = state;
  for (const { pos, node, nodes } of edits.reverse()) tr.replaceWith(pos, pos + node.nodeSize, nodes);
  editor.view.dispatch(tr);
  return true;
}
