// Fountain format exporter
import { TEXT_MESSAGE_ID } from '../stores/formattingTypes';
import { branchKind } from './branches';
import { pluginDataFountainBlock } from './pluginData';
import { writerLanguage } from './documentLanguage';
import type { PluginDocumentData } from '../stores/pluginDataStore';
import type { JSONContent } from '@tiptap/react';
import { jsonBlockRuns, mergeRuns, singleLine } from './nodeText';
import { sanitizeExportFilename } from './exportFilename';
import { clampSectionLevel } from '../editor/extensions/Section';
import { DEFAULT_TITLE_PAGE_CREDIT } from './titlePageBlocks';
import { readCustomTitleFields } from './customTitlePage';
import { blockRevision, fountainRevisionNote } from './revisionExport';
import type { RevisionSettings } from '../editor/revisionColors';
import { bookmarkOf, fountainAlternateNotes, fountainBookmarkNote, fountainSequenceNote } from './formatAnnotations';

export interface FountainExportOptions {
  /** The marks revised lines are written with; absent writes `*`. */
  revisionSettings?: RevisionSettings | null;
  /** False leaves `#12#` scene numbers out — hidden numbers, kept on the
   *  scenes while locked, are not printed ones. Absent writes them. */
  sceneNumbersVisible?: boolean;
  /** Plugins' own data for this script (`_pluginData`), written as a boneyard
   *  block at the end that OpenDraft reads back and every app skips. */
  pluginData?: PluginDocumentData | null;
  /** The language the writer set for this script; absent reads it from `doc`
   *  or, for the open script, the editor (utils/documentLanguage). */
  language?: string | null;
}

/**
 * Escape the characters Fountain reads as emphasis markup, so text the writer
 * actually typed survives a re-import. Without this a line like `5 * 3 * 2`
 * comes back italic, and a stray `**` re-parses as bold.
 *
 * The spec's convention is the Markdown one — a leading backslash. The backslash
 * itself is escaped first, or escaping `*` would corrupt an existing `\`.
 */
function escapeFountain(text: string): string {
  return text.replace(/[\\*_]/g, (char) => `\\${char}`);
}

/**
 * Wrap `text` in emphasis delimiters, keeping any leading or trailing
 * whitespace *outside* them.
 *
 * Fountain requires the character adjacent to a delimiter to be non-space —
 * `**word **` is not bold, it is four literal asterisks around some text. A mark
 * applied over a selection that happened to include its trailing space must
 * therefore emit `**word** `, never `**word **`.
 *
 * A run that is entirely whitespace carries no emphasis worth encoding, so it is
 * returned untouched rather than becoming an empty `****`.
 */
function wrapEmphasis(text: string, delimiter: string): string {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  if (!match) return text;
  const [, lead, core, trail] = match;
  if (core === '') return text;
  return `${lead}${delimiter}${core}${delimiter}${trail}`;
}

/**
 * Marked-up text of a node. A hard break becomes a real newline: the Fountain
 * spec takes "every carriage return as intent", so a newline inside Action,
 * Dialogue, General or Lyrics is exactly the right encoding. Break runs are
 * never wrapped in emphasis delimiters.
 *
 * Runs are merged before marking up, so a block that arrived from FDX or OSF as
 * several same-styled runs emits one `**…**` pair rather than several abutting
 * ones. Bold is applied before italic so the two together produce the spec's
 * `***bold italic***`.
 */
function getTextContent(node: JSONContent, stripBold = false): string {
  if (!node.content) return '';
  return mergeRuns(jsonBlockRuns(node))
    .map((run) => {
      if (run.isBreak) return '\n';
      let text = escapeFountain(run.text);
      if (run.bold && !stripBold) text = wrapEmphasis(text, '**');
      if (run.italic) text = wrapEmphasis(text, '*');
      if (run.underline) text = wrapEmphasis(text, '_');
      return text;
    })
    .join('');
}

/**
 * Elements whose formatting template already renders them bold.
 *
 * Fountain cannot express "a bold scene heading": `**INT. HOUSE**` is no longer
 * a scene heading, because the spec allows nothing before the `INT`. FDX and
 * Fade In bold their headings by default, so their importers attach a real bold
 * mark to every one — emitting it would force a `.` onto every heading in the
 * file, and any reader that lost the force would see character cues instead.
 *
 * The boldness is presentational and the receiving application restores it from
 * its own element settings, so it is dropped rather than encoded. Mirrors
 * `TYPE_PROVIDED_BOLD` in docxImporter, which already made this call.
 */
const TYPE_PROVIDED_BOLD = new Set(['sceneHeading', 'newAct', 'endOfAct', 'showEpisode', 'shot']);

/**
 * Text for an element that must occupy exactly one line. A newline in a scene
 * heading, character cue, transition or act marker changes how Fountain parses
 * the block — a transition's `> ` prefix would stop applying, and a second line
 * under a cue would be read as dialogue. Collapse instead.
 */
function lineText(node: JSONContent): string {
  return singleLine(getTextContent(node, TYPE_PROVIDED_BOLD.has(node.type ?? '')));
}

/**
 * Text for a dialogue-family element. A hard break that produces an *empty*
 * line would terminate the dialogue block, because Fountain ends dialogue at a
 * blank line. Two trailing spaces is the spec's convention for "this blank line
 * is intentional, keep the block going".
 */
function dialogueText(node: JSONContent): string {
  return getTextContent(node)
    .split('\n')
    .map((line) => (line.trim() === '' ? '  ' : line))
    .join('\n');
}

// ── Forcing syntax ──────────────────────────────────────────────────────────
//
// Fountain infers an element's type from the shape of its line, so a line whose
// shape disagrees with the type we mean must carry a forcing character. These
// mirror the rules in fountainParser — keep the two in step.

/** Scene-heading prefixes the parser recognises without a forcing `.`. */
const SCENE_HEADING_RE = /^(INT\.|EXT\.|EST\.|INT\.\/EXT\.|I\/E\.)/;

/** The parser's all-caps-ending-in-`TO:` transition heuristic. */
const TRANSITION_RE = /^[A-Z\s]+TO:$/;

/**
 * Leading characters the parser reads as a forcing sigil or block marker.
 *
 * `#` joined the list when Sections did: without it a line of Action that opens
 * with a hash — a hashtag, a scene number a writer typed by hand — came back as
 * a section heading and vanished from the printed page.
 */
const SIGIL_RE = /^[!~.>@=#]/;

/**
 * The opening of a Fountain note, which has no escape in the spec — so Action
 * containing one has to be forced with `!`, or the brackets and everything
 * between them are lifted out of the line as an annotation on the way back in.
 *
 * The boneyard's `/*` needs no equivalent: `escapeFountain` backslashes every
 * asterisk, so the marker can never survive into the output intact.
 */
const NOTE_MARKER_RE = /\[\[/;

/** Mirrors `isCharacterLine` in fountainParser. */
function parsesAsCharacter(line: string): boolean {
  const cleaned = line.replace(/\(.*\)/, '').trim();
  return cleaned.length > 0 && cleaned === cleaned.toUpperCase() && /[A-Z]/.test(cleaned);
}

/**
 * Prefix `!` when a line of Action would otherwise be re-read as something
 * else. An all-caps line of description is the common case — without the force
 * it comes back as a character cue and everything under it becomes dialogue.
 *
 * Applied per line, because a hard break inside Action produces several lines
 * and the parser judges each one on its own.
 */
function actionText(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed === '') return line;
      const ambiguous =
        SIGIL_RE.test(trimmed) ||
        NOTE_MARKER_RE.test(trimmed) ||
        SCENE_HEADING_RE.test(trimmed.toUpperCase()) ||
        TRANSITION_RE.test(trimmed) ||
        parsesAsCharacter(trimmed);
      return ambiguous ? `!${line}` : line;
    })
    .join('\n');
}

/**
 * A scene heading the parser would not recognise on its own — `47 EXT. FOO`,
 * `BLACK SCREEN` — needs the forcing period, or it re-imports as a character
 * cue and drags the following action into dialogue. The scene number is
 * re-attached in the spec's trailing `#…#` form rather than being dropped.
 */
function sceneHeadingLine(node: JSONContent, withNumber = true): string {
  let heading = lineText(node).toUpperCase();
  const sceneNumber = node.attrs?.sceneNumber;
  if (withNumber && typeof sceneNumber === 'string' && sceneNumber.trim() !== '') {
    heading = `${heading} #${sceneNumber.trim()}#`;
  }
  // `..X` is not a forced heading — the parser reads a second dot as literal —
  // so a heading that already opens with a period is left for the `!`-free path.
  if (!SCENE_HEADING_RE.test(heading) && !heading.startsWith('.')) {
    heading = `.${heading}`;
  }
  return heading;
}

/**
 * Fountain has no General element. Forced Action is the closest fit: Action is
 * the one element whose leading whitespace the spec says to retain ("tabs and
 * spaces are retained in Action elements"), and forcing every line stops
 * indented or all-caps General text being re-read as a cue.
 *
 * Unconditional rather than the `actionText` "only if ambiguous" test, because
 * General exists precisely to hold text that does not follow screenplay shape —
 * guessing which of its lines are safe is the behaviour the element opts out of.
 */
/**
 * One paragraph of an AV cell, as Fountain lines.
 *
 * The four AV paragraph types have no Fountain equivalent and are forced
 * Action, which is the downgrade this export has always made — forcing matters,
 * because an unforced all-caps line preceded by a blank one is a character cue
 * and would silently pull the next paragraph into dialogue.
 *
 * The screenplay elements a cell can also hold DO have a Fountain form, and get
 * it. Fountain is a single column and cannot say "these two are side by side",
 * so the column note above is what marks them; within that, a cue is a cue and
 * dialogue is dialogue.
 */
function avCellFountainLines(para: JSONContent): string[] {
  const text = getTextContent(para);
  switch (para.type) {
    case 'character':
      return ['', characterLine(para)];
    case 'parenthetical': {
      const p = lineText(para);
      return [p.startsWith('(') ? p : `(${p})`];
    }
    case 'dialogue':
      return [dialogueText(para)];
    case 'lyrics':
      return [`~${text}`];
    case 'transition':
      return ['', `> ${lineText(para)}`, ''];
    case 'general':
      return [generalText(text)];
    default:
      // avPara, avShot, avDirection, avGraphic, action, sceneHeading, shot —
      // all forced Action. A scene heading inside one cell of one row is not a
      // scene in the script's own outline, and writing it as one would put a
      // phantom scene in every reader's navigator.
      return text.trim() === '' ? [] : [actionText(text)];
  }
}

function generalText(text: string): string {
  return text
    .split('\n')
    .map((line) => (line.trim() === '' ? line : `!${line}`))
    .join('\n');
}

/**
 * Prefix `@` when a cue would not be recognised as one — a name with no letters
 * (`5`), or one shaped like a transition (`CUT TO:`).
 */
function characterLine(node: JSONContent, suffix = ''): string {
  const cue = lineText(node).toUpperCase();
  const needsForce = !parsesAsCharacter(cue) || TRANSITION_RE.test(cue) || SIGIL_RE.test(cue);
  return `${needsForce ? '@' : ''}${cue}${suffix}`;
}

/**
 * Elements that continue the dialogue block they are in.
 *
 * Fountain ends a dialogue block at a blank line, so a blank line may only be
 * written where the block is actually meant to end. The exporter used to put
 * one after every Dialogue node — and a speech is several nodes whenever it
 * came from the Fountain parser, which makes one node per line. Saved and
 * reopened, every line of a speech after the first came back as Action.
 */
const DIALOGUE_FAMILY = new Set(['dialogue', 'parenthetical', 'lyrics']);

/** Does the block after this one belong to the same dialogue block? */
function continuesDialogue(next: JSONContent | undefined): boolean {
  return !!next && DIALOGUE_FAMILY.has(next.type ?? '');
}

/**
 * The `=` lines for an element's synopsis.
 *
 * A synopsis is stored as one string and may hold several lines — the parser
 * files every `=` line it finds under the same heading. Each needs its own `=`
 * on the way out: a raw newline would end the synopsis and turn the rest into
 * Action.
 */
function synopsisLines(node: JSONContent): string[] {
  const synopsis = node.attrs?.synopsis;
  if (typeof synopsis !== 'string' || synopsis.trim() === '') return [];
  return synopsis.split('\n').map((line) => `= ${line.trim()}`);
}

/**
 * Elements whose bookmark and alternates have no line of their own to sit on:
 * a note is already nothing but a note, and the containers are annotated
 * through their children (dual dialogue) or flattened to Action (AV).
 */
const NO_ELEMENT_NOTES = new Set(['titlePage', 'note', 'screenplayImage', 'dualDialogue', 'avBlock']);

/**
 * The notes that carry an element's bookmark, its other versions and, for a
 * scene, its sequence label — things Fountain has no syntax for (see
 * utils/formatAnnotations). Notes are not printed, so the script itself reads
 * exactly as it does without them.
 */
function elementNotes(node: JSONContent): string[] {
  if (!node.type || NO_ELEMENT_NOTES.has(node.type)) return [];
  const notes: string[] = [];
  const bookmark = bookmarkOf(node);
  if (bookmark) notes.push(fountainBookmarkNote(bookmark));
  const sequence = fountainSequenceNote(node);
  if (sequence) notes.push(sequence);
  notes.push(...fountainAlternateNotes(node, (version) => getTextContent(version)));
  return notes;
}

/**
 * Put notes at the end of the first line an element wrote from `from` on. The
 * first, because a bookmark marks where the element starts, and a speech or
 * paragraph with breaks in it comes back from Fountain as one element per
 * line. An element that wrote no text has no line to carry them.
 */
function appendToFirstLine(lines: string[], from: number, notes: string[]): void {
  if (notes.length === 0) return;
  for (let k = from; k < lines.length; k++) {
    const physical = lines[k].split('\n');
    const at = physical.findIndex((line) => line.trim() !== '' && line !== '===');
    if (at < 0) continue;
    physical[at] = `${physical[at]} ${notes.join(' ')}`;
    lines[k] = physical.join('\n');
    return;
  }
}

/**
 * The title page's fields, keyed by their Fountain names (Title, Credit,
 * Author, Source, Draft, Draft date, Contact, Copyright, Notes, WGA
 * registration), in that order. Shared with the plain text and HTML exports.
 */
export function titlePageEntries(content: readonly JSONContent[]): Record<string, string> {
  const titlePageMeta: Record<string, string> = {};
  const customTitle = readCustomTitleFields(content);
  const titleFields = customTitle ?? content.find(node =>
    node.type === 'titlePage' && node.attrs?.field === 'title',
  )?.attrs;
  if (titleFields) {
    if (titleFields.tpTitle) titlePageMeta['Title'] = titleFields.tpTitle;
    if (titleFields.tpGenre) titlePageMeta['Genre'] = titleFields.tpGenre;
    if (titleFields.tpWrittenBy) {
      titlePageMeta['Credit'] = titleFields.tpCredit || DEFAULT_TITLE_PAGE_CREDIT;
    }
    if (titleFields.tpWrittenBy) titlePageMeta['Author'] = titleFields.tpWrittenBy;
    if (titleFields.tpBasedOn && (!customTitle || titleFields.tpWrittenBy)) titlePageMeta['Source'] = titleFields.tpBasedOn;
    if (titleFields.tpDraft) titlePageMeta['Draft'] = titleFields.tpDraft;
    if (titleFields.tpDraftDate) titlePageMeta['Draft date'] = titleFields.tpDraftDate;
    if (titleFields.tpContact) titlePageMeta['Contact'] = titleFields.tpContact;
    if (titleFields.tpCopyright) titlePageMeta['Copyright'] = titleFields.tpCopyright;
    const notes = customTitle && !titleFields.tpWrittenBy
      ? [titleFields.tpCredit, titleFields.tpBasedOn, titleFields.tpNotes].filter(Boolean).join('\n')
      : titleFields.tpNotes;
    if (notes) titlePageMeta['Notes'] = notes;
    if (titleFields.tpWgaRegistration) titlePageMeta['WGA registration'] = titleFields.tpWgaRegistration;
  }
  return titlePageMeta;
}

export function exportFountain(doc: JSONContent, options: FountainExportOptions = {}): string {
  const lines: string[] = [];

  if (!doc.content) return '';

  // The script's language rides on the title page (utils/documentInfoFormats).
  const language = options.language !== undefined ? options.language : writerLanguage(doc);
  const titlePageMeta = { ...titlePageEntries(doc.content), ...(language ? { Language: language } : {}) };
  const customTitle = readCustomTitleFields(doc.content);
  if (Object.keys(titlePageMeta).length > 0) {
    for (const [key, value] of Object.entries(titlePageMeta)) {
      // A value that runs over several lines is written the way the spec says
      // to write one — the first line after the key, the rest indented under
      // it. A contact block used to be flattened to a literal `\n`, which
      // nothing converts back, so the address came home with the escape in it.
      const [first, ...rest] = value.split('\n');
      lines.push(`${key}: ${first}`);
      for (const line of rest) {
        if (customTitle && !line.trim()) continue;
        lines.push(`    ${line}`);
      }
    }
    lines.push('');
  }

  doc.content.forEach((node, index) => {
    const text = getTextContent(node);
    const next = doc.content?.[index + 1];
    // Where this element's lines start, so a revised one can be marked on its
    // last line once it is written (see utils/revisionExport).
    const firstLine = lines.length;

    // A manual page break before this element — Fountain spells it `===`.
    if (node.attrs?.startsNewPage && node.type !== 'titlePage') {
      lines.push('');
      lines.push('===');
      lines.push('');
    }

    switch (node.type) {
      case 'titlePage':
        // Already handled above
        break;
      case 'screenplayImage':
        // Fountain is plain text — no image representation. Skip.
        break;
      case 'sceneHeading':
        lines.push('');
        lines.push(sceneHeadingLine(node, options.sceneNumbersVisible !== false));
        lines.push(...synopsisLines(node));
        lines.push('');
        break;
      case 'action':
        // Centred Action is Fountain's `>text<`, and the only way to say
        // "centred" in the format. Written as plain Action it came back flush
        // left, so the centring survived neither a save nor a re-open.
        if (node.attrs?.textAlign === 'center') {
          lines.push('');
          lines.push(`> ${singleLine(text).trim()} <`);
          lines.push('');
          break;
        }
        lines.push(actionText(text));
        lines.push('');
        break;
      // Fountain's two non-printing elements. Neither is Action: written as
      // Action a Section prints on the page it exists to stay off, which is
      // what issue #82 saw on the way in.
      case 'section': {
        const level = clampSectionLevel(node.attrs?.level);
        lines.push('');
        lines.push(`${'#'.repeat(level)} ${lineText(node)}`.trimEnd());
        lines.push(...synopsisLines(node));
        lines.push('');
        break;
      }
      case 'note':
        lines.push('');
        lines.push(`[[${text.trim()}]]`);
        lines.push('');
        break;
      case 'general':
        lines.push(generalText(text));
        lines.push('');
        break;
      case 'character':
        lines.push('');
        lines.push(characterLine(node));
        break;
      case 'parenthetical': {
        const p = lineText(node);
        lines.push(p.startsWith('(') ? p : `(${p})`);
        break;
      }
      case 'dialogue':
        lines.push(dialogueText(node));
        if (!continuesDialogue(next)) lines.push('');
        break;
      case 'transition':
        lines.push('');
        lines.push(`> ${lineText(node)}`);
        lines.push('');
        break;
      // Fountain has no Shot or act-marker element, so these round-trip as
      // Action either way. Forcing them keeps that downgrade honest: an
      // unforced all-caps line preceded by a blank one is a *character cue*,
      // which would silently pull the following paragraph into dialogue.
      case 'shot':
      case 'newAct':
      case 'endOfAct':
      case 'showEpisode':
        lines.push('');
        lines.push(actionText(lineText(node).toUpperCase()));
        lines.push('');
        break;
      // Cast List was missing from this switch entirely and fell through to the
      // `default` branch, which writes the text raw. A cast list is a run of
      // names in capitals, so it came back as a character cue with the
      // paragraph under it as that character's dialogue. It is Action like the
      // rest of them, forced, and it keeps its own lines rather than being
      // collapsed onto one — a cast list is a list.
      case 'castList':
        lines.push('');
        lines.push(actionText(text));
        lines.push('');
        break;
      case 'lyrics':
        lines.push(`~${text}`);
        break;
      case 'dualDialogue':
        if (node.content) {
          node.content.forEach((col, colIndex) => {
            if (col.type === 'dualDialogueColumn' && col.content) {
              col.content.forEach((child, childIndex) => {
                const childFirstLine = lines.length;
                if (child.type === 'character') {
                  lines.push('');
                  // Second column character gets ^ marker — it must stay on the
                  // character line, which is why the cue is collapsed first.
                  lines.push(characterLine(child, colIndex === 1 ? ' ^' : ''));
                } else if (child.type === 'parenthetical') {
                  const p = lineText(child);
                  lines.push(p.startsWith('(') ? p : `(${p})`);
                } else if (child.type === 'dialogue') {
                  lines.push(dialogueText(child));
                  if (!continuesDialogue(col.content?.[childIndex + 1])) lines.push('');
                } else if (child.type === 'lyrics') {
                  lines.push(`~${lineText(child)}`);
                  if (!continuesDialogue(col.content?.[childIndex + 1])) lines.push('');
                }
                appendToFirstLine(lines, childFirstLine, elementNotes(child));
              });
            }
          });
        }
        break;
      // Fountain is a single column of text and has no way to say "these two
      // paragraphs are side by side", so an AV script is flattened to the rows
      // in order, each cell's paragraphs as forced Action. Before this the
      // whole block matched nothing and `getTextContent` returned '' for it, so
      // exporting an AV script to Fountain wrote an empty file.
      //
      // Which column a paragraph came from is kept as a note: `[[Video]]` is
      // not printed, so it labels the file for a human reading it without
      // putting a word into the script itself.
      //
      // A cell holds ordinary screenplay elements too when the active template
      // allows it, and those keep their own Fountain form — see
      // `avCellFountainLines`. Forcing a Character cue to Action, as every cell
      // paragraph used to be, turned an on-camera interview into two lines of
      // description and lost the only thing marking it as speech.
      case 'avBlock':
        for (const row of node.content ?? []) {
          if (row.type !== 'avRow') continue;
          for (const cell of row.content ?? []) {
            if (cell.type !== 'avCell') continue;
            const side = (cell.attrs as { side?: string } | undefined)?.side === 'audio'
              ? 'Audio'
              : 'Video';
            const paras = (cell.content ?? []).flatMap(avCellFountainLines);
            if (paras.every((para) => para.trim() === '')) continue;
            lines.push('');
            lines.push(`[[${side}]]`);
            lines.push(...paras);
          }
          lines.push('');
        }
        break;
      // Fountain has no text message, choice, jump or ending, so each is Action. The blank line keeps a
      // reply off the message before it, and one in capitals ("LOL") is
      // forced, or it would come back as a character cue.
      case 'customElement':
        if (node.attrs?.customTypeId === TEXT_MESSAGE_ID || branchKind(node.type, node.attrs)) {
          lines.push(actionText(text));
          lines.push('');
        } else {
          lines.push(text);
        }
        break;
      default:
        lines.push(text);
        break;
    }

    appendToFirstLine(lines, firstLine, elementNotes(node));

    if (node.type !== 'titlePage' && node.type !== 'note' && node.type !== 'section') {
      const revision = blockRevision(node);
      if (revision !== null) {
        for (let k = lines.length - 1; k >= firstLine; k--) {
          if (lines[k].trim() === '' || lines[k] === '===') continue;
          lines[k] = `${lines[k]} ${fountainRevisionNote(revision, options.revisionSettings)}`;
          break;
        }
      }
    }
  });

  const pluginBlock = pluginDataFountainBlock(options.pluginData);
  if (pluginBlock) lines.push('', pluginBlock);

  return lines.join('\n');
}

export async function downloadFountain(doc: JSONContent, title: string = 'Untitled', options: FountainExportOptions = {}) {
  const text = exportFountain(doc, options);
  const filename = `${sanitizeExportFilename(title)}.fountain`;
  const { saveFile } = await import('./fileOps');
  await saveFile(text, filename, [{ name: 'Fountain', extensions: ['fountain'] }]);
}
