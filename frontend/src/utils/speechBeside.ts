/**
 * Speech beside the name: the two-column dialogue layout of Malayalam and other
 * Indian-language screenplays (issue #481).
 *
 *                       DENNY:  What time is it?
 *                    PRIYALAL:  However long it takes... nobody asks
 *                               when I sleep or when I wake up.
 *
 * The character name sits in a left column and the speech starts on the SAME
 * line, in its own column to the right. The document is unchanged — still
 * Character, then Parenthetical/Dialogue/Lyrics — so every export, report and
 * import treats it as an ordinary script; only the layout differs.
 *
 * A template turns it on with `speechBeside` on its Character rule. Doing so
 * also makes that template's own indents drive pagination and the PDF and Word
 * exports, which otherwise wrap every format on the standard screenplay columns:
 * a speech beside a name cannot be drawn on columns where the two overlap.
 * Templates without it are left exactly as they were.
 *
 * One rule of arithmetic is shared by the editor, pagination and the PDF, so a
 * page ends in the same place in all three. The first speech element after the
 * name is lifted by the name's height and is at least as tall as the name:
 *
 *   group height = max(name lines, first speech lines) + the rest of the speech
 */

import { CHOICE_ID, GO_TO_ID, TEXT_MESSAGE_ID } from '../stores/formattingTypes';

/** The elements that can start beside a character name — a speech's own parts. */
export const BESIDE_SPEECH_IDS: readonly string[] = ['parenthetical', 'dialogue', 'lyrics'];

/** Elements that stand in their rule's column in every template: see templateColumns. */
export const OWN_COLUMN_IDS: ReadonlySet<string> = new Set([TEXT_MESSAGE_ID, CHOICE_ID, GO_TO_ID]);

/** Final Draft Courier ≈ 10.33 characters to the inch, as pagination counts them. */
const FD_CPI = 10.33;

/** The fields of a template rule this module reads. */
export interface BesideRuleSource {
  enabled?: boolean;
  leftIndent?: number;
  rightIndent?: number;
  speechBeside?: boolean;
}

/** The part of a formatting template this module reads. */
export interface BesideSource {
  rules?: Record<string, BesideRuleSource | undefined>;
}

/** Element columns in inches from the page's left edge: [left, right]. */
export type ElementColumns = Record<string, [number, number]>;

/** True when the template lays a speech out beside the character name. */
export function speechBesideOn(source: BesideSource | null | undefined): boolean {
  const character = source?.rules?.character;
  return !!character && character.enabled !== false && character.speechBeside === true;
}

function columnOf(rule: BesideRuleSource | undefined): [number, number] | null {
  const left = rule?.leftIndent;
  const right = rule?.rightIndent;
  if (typeof left !== 'number' || typeof right !== 'number') return null;
  if (!Number.isFinite(left) || !Number.isFinite(right) || right - left < 0.1) return null;
  return [left, right];
}

/**
 * The template's own column for each element, or null to keep the standard
 * screenplay columns. Only a template that sets the speech beside the name
 * opts into its own columns — see the module comment. A text message, choice
 * and jump are the exception: there is no standard column for them to keep, so
 * their rule's is used in every template that has them on.
 */
export function templateColumns(source: BesideSource | null | undefined): ElementColumns | null {
  const beside = speechBesideOn(source);
  const columns: ElementColumns = {};
  for (const [id, rule] of Object.entries(source?.rules ?? {})) {
    if (!beside && (!OWN_COLUMN_IDS.has(id) || rule?.enabled === false)) continue;
    const column = columnOf(rule);
    if (column) columns[id] = column;
  }
  return beside || Object.keys(columns).length ? columns : null;
}

/**
 * The speech elements that start beside the name: those whose column begins
 * at or right of where the name's column ends. One that would overlap the name
 * keeps to its own line below it, as in any other template.
 */
export function besideSpeechIds(source: BesideSource | null | undefined): Set<string> {
  const ids = new Set<string>();
  if (!speechBesideOn(source)) return ids;
  const name = columnOf(source?.rules?.character);
  if (!name) return ids;
  for (const id of BESIDE_SPEECH_IDS) {
    const rule = source?.rules?.[id];
    if (rule?.enabled === false) continue;
    const column = columnOf(rule);
    // A hundredth of an inch of slack: 3.5 and 3.50000001 are the same indent.
    if (column && column[0] >= name[1] - 0.01) ids.add(id);
  }
  return ids;
}

/**
 * Characters to a line in a column, at 12pt — the same measure pagination and
 * the PDF use for the standard columns (`Math.round(width × 10.33)`).
 */
export function columnCharsPerLine(column: [number, number]): number {
  return Math.max(1, Math.round((column[1] - column[0]) * FD_CPI));
}

/**
 * Whether a speech carried over a page turn goes on beside its "NAME (CONT'D)"
 * line, the way it starts beside the name itself:
 *
 *            NAME (CONT'D)   The rest of the speech, in its own
 *                            column, from the same line.
 *
 * It does when the element that opens the new page is one that sits beside the
 * name (`besideSpeechIds`) and the label fits on one line of the name's column;
 * a label that would wrap keeps a line of its own above the speech, as in any
 * other format. Editor, pagination and PDF all ask this one question, so the
 * continued page holds the same lines in all three.
 */
export function continuesBesideName(
  besideIds: ReadonlySet<string> | null | undefined,
  continuingTypeName: string,
  label: string,
  nameCharsPerLine: number,
): boolean {
  if (!besideIds || besideIds.size === 0 || !besideIds.has(continuingTypeName)) return false;
  return label.trim().length <= nameCharsPerLine;
}
