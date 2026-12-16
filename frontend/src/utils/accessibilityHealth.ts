/**
 * Script Health's accessibility checks (ATAG B.2.3, B.3.1): what would keep
 * a reader who uses a screen reader, or who cannot tell colours apart, from
 * getting everything out of a file exported from this script.
 *
 * - Pictures without alt text, wherever the project keeps them: in the script
 *   and on its title page, in AV storyboard cells, on storyboard frames, beats,
 *   mood boards, and character and location profiles (utils/altText).
 * - Text whose meaning is carried by colour alone: coloured or highlighted words.
 * - The file's title, author and language, which exports declare.
 * - Headings out of order: a section that skips a level, an empty act heading.
 * - Untagged exports: the script PDF has no structure, so the alt text of its
 *   pictures cannot reach a screen reader there.
 *
 * Every check is local and reads only what the writer has made.
 */
import type { Node as PmNode } from '@tiptap/pm/model';
import { isDescribed, readAltText } from './altText';
import { readStoryboard, STORYBOARD_ATTR } from './storyboard';
import { isNearBlack } from './inkColor';
import { clampSectionLevel } from '../editor/extensions/Section';
import { cleanAltMap, type AltTextMap } from './altText';

export type AccessibilityCheck = 'pictureNoAlt' | 'storyboardNoAlt' | 'beatPictureNoAlt' | 'boardPictureNoAlt'
  | 'characterPictureNoAlt' | 'locationPictureNoAlt' | 'colourOnly' | 'missingTitle' | 'missingAuthor'
  | 'missingLanguage' | 'headingSkipsLevel' | 'emptyAct' | 'untaggedPdf';

export interface AccessibilityFinding {
  check: AccessibilityCheck;
  position: number | null;
  excerpt: string;
  reference?: string;
  /** For headingSkipsLevel: the section's level and the one before it. */
  levels?: { level: number; previous: number };
}

/** What the checks read beyond the document itself. */
export interface AccessibilityInput {
  /** The language the writer set, or the one the text makes clear; null when neither. */
  language: string | null;
  beats: readonly { title: string; imageUrl?: string; imageAlt?: string; imageDecorative?: boolean }[];
  boards: readonly { name: string; items: readonly { type: string; alt?: string; decorative?: boolean }[] }[];
  characters: readonly { name: string; images?: readonly string[]; imageAlts?: AltTextMap }[];
  locations: readonly { name: string; imageAssetIds?: readonly string[]; imageAlts?: AltTextMap }[];
}

const BEAT_ALT = { alt: 'imageAlt', decorative: 'imageDecorative' };

/** How many of `ids` have no entry in `alts` that describes them. */
const undescribed = (ids: readonly string[] | undefined, alts: AltTextMap | undefined) => {
  const map = cleanAltMap(alts);
  return (ids ?? []).filter((id) => !isDescribed(readAltText(map[id]))).length;
};

export function accessibilityFindings(doc: PmNode, input: AccessibilityInput, excerpt: (text: string) => string): AccessibilityFinding[] {
  const findings: AccessibilityFinding[] = [];
  let pictures = 0;
  let previousLevel = 0;
  let title = '';
  let author = '';

  doc.descendants((node, pos) => {
    const type = node.type.name;
    if (type === 'screenplayImage' || type === 'avImage') {
      // An empty AV cell is a frame yet to be drawn, not a picture.
      const empty = type === 'avImage' && !node.attrs.src && !node.attrs.assetId && !node.attrs.scratchId;
      if (!empty) {
        pictures++;
        if (!isDescribed(readAltText(node.attrs))) findings.push({ check: 'pictureNoAlt', position: pos, excerpt: '' });
      }
      return false;
    }
    if (type === 'sceneHeading' || type === 'shot') {
      readStoryboard(node.attrs[STORYBOARD_ATTR]).forEach((frame, i) => {
        if (!isDescribed(readAltText(frame))) {
          findings.push({ check: 'storyboardNoAlt', position: pos + 1, excerpt: excerpt(node.textContent), reference: String(i + 1) });
        }
      });
    }
    if (type === 'titlePage' && node.attrs.field === 'title') {
      title ||= String(node.attrs.tpTitle || node.textContent).trim();
      author ||= String(node.attrs.tpWrittenBy || '').trim();
    }
    if (type === 'titlePage' && node.attrs.field === 'author' && !author) {
      // An older title page keeps the credit and the name together on one line.
      author = node.textContent.trim();
    }
    if (type === 'section') {
      const level = clampSectionLevel(node.attrs.level);
      if (level > previousLevel + 1) {
        findings.push({ check: 'headingSkipsLevel', position: pos + 1, excerpt: excerpt(node.textContent), levels: { level, previous: previousLevel } });
      }
      previousLevel = level;
    }
    if (type === 'newAct' && !node.textContent.trim()) findings.push({ check: 'emptyAct', position: pos + 1, excerpt: '' });
    if (node.isTextblock) {
      const coloured = node.content.content.some((child) => child.marks.some((mark) =>
        mark.type.name === 'highlight'
        || (mark.type.name === 'textStyle' && typeof mark.attrs.color === 'string' && mark.attrs.color && !isNearBlack(mark.attrs.color))));
      if (coloured && type !== 'titlePage') findings.push({ check: 'colourOnly', position: pos + 1, excerpt: excerpt(node.textContent) });
      return false;
    }
    return true;
  });

  if (!title) findings.push({ check: 'missingTitle', position: null, excerpt: '' });
  if (!author) findings.push({ check: 'missingAuthor', position: null, excerpt: '' });
  if (!input.language) findings.push({ check: 'missingLanguage', position: null, excerpt: '' });
  if (pictures > 0) findings.push({ check: 'untaggedPdf', position: null, excerpt: '', });

  for (const beat of input.beats) {
    if (beat.imageUrl && !isDescribed(readAltText(beat, BEAT_ALT))) {
      findings.push({ check: 'beatPictureNoAlt', position: null, excerpt: '', reference: beat.title.trim() || '—' });
    }
  }
  for (const board of input.boards) {
    const missing = board.items.filter((item) => item.type === 'image' && !isDescribed(readAltText(item))).length;
    for (let i = 0; i < missing; i++) findings.push({ check: 'boardPictureNoAlt', position: null, excerpt: '', reference: board.name.trim() || '—' });
  }
  for (const character of input.characters) {
    for (let i = undescribed(character.images, character.imageAlts); i > 0; i--) {
      findings.push({ check: 'characterPictureNoAlt', position: null, excerpt: '', reference: character.name });
    }
  }
  for (const location of input.locations) {
    for (let i = undescribed(location.imageAssetIds, location.imageAlts); i > 0; i--) {
      findings.push({ check: 'locationPictureNoAlt', position: null, excerpt: '', reference: location.name });
    }
  }
  return findings;
}
