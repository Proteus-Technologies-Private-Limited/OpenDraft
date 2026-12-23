/**
 * Script Health's accessibility checks (ATAG B.2.3, B.3.1): what would keep
 * a reader who uses a screen reader, or who cannot tell colours apart, from
 * getting everything out of a file exported from this script.
 *
 * - Pictures without alt text, wherever the project keeps them: in the script
 *   and on its title page, in AV storyboard cells, on storyboard frames, beats,
 *   mood boards, and character and location profiles (utils/altText).
 * - Text whose meaning is carried by colour alone: coloured or highlighted words.
 * - A script whose language is neither set nor clear from its text.
 * - An act heading with no words, which reaches exports as an empty heading.
 *
 * Only what the writer can fix is listed. Every check is local and reads only
 * what the writer has made; Script Health can turn the group off
 * (utils/accessibilityInput).
 */
import type { Node as PmNode } from '@tiptap/pm/model';
import { isDescribed, readAltText } from './altText';
import { readStoryboard, STORYBOARD_ATTR } from './storyboard';
import { isNearBlack } from './inkColor';
import { hasBeatPicture } from './beatPictures';
import type { BeatInfo } from '../stores/editorStore';
import { cleanAltMap, type AltTextMap } from './altText';

export type AccessibilityCheck = 'pictureNoAlt' | 'storyboardNoAlt' | 'beatPictureNoAlt' | 'boardPictureNoAlt'
  | 'characterPictureNoAlt' | 'locationPictureNoAlt' | 'colourOnly' | 'missingLanguage' | 'emptyAct';

export interface AccessibilityFinding {
  check: AccessibilityCheck;
  position: number | null;
  excerpt: string;
  reference?: string;
}

/** What the checks read beyond the document itself. */
export interface AccessibilityInput {
  /** The language the writer set, or the one the text makes clear; null when neither. */
  language: string | null;
  beats: readonly (Pick<BeatInfo, 'title' | 'imageUrl' | 'imageAssetId'> & { imageAlt?: string; imageDecorative?: boolean })[];
  boards: readonly { name: string; items: readonly { type: string; alt?: string; decorative?: boolean }[] }[];
  characters: readonly { name: string; images?: readonly string[]; imageAlts?: AltTextMap }[];
  locations: readonly { name: string; imageAssetIds?: readonly string[]; imageAlts?: AltTextMap }[];
}

/** Words a script needs before a language that is neither set nor clear is flagged. */
export const LANGUAGE_CHECK_WORDS = 200;

const wordCount = (text: string) => text.split(/\s+/u).filter((w) => /\p{L}/u.test(w)).length;

const BEAT_ALT = { alt: 'imageAlt', decorative: 'imageDecorative' };

/** How many of `ids` have no entry in `alts` that describes them. */
const undescribed = (ids: readonly string[] | undefined, alts: AltTextMap | undefined) => {
  const map = cleanAltMap(alts);
  return (ids ?? []).filter((id) => !isDescribed(readAltText(map[id]))).length;
};

export function accessibilityFindings(doc: PmNode, input: AccessibilityInput, excerpt: (text: string) => string): AccessibilityFinding[] {
  const findings: AccessibilityFinding[] = [];

  doc.descendants((node, pos) => {
    const type = node.type.name;
    if (type === 'screenplayImage' || type === 'avImage') {
      // An empty AV cell is a frame yet to be drawn, not a picture.
      const empty = type === 'avImage' && !node.attrs.src && !node.attrs.assetId && !node.attrs.scratchId;
      if (!empty && !isDescribed(readAltText(node.attrs))) findings.push({ check: 'pictureNoAlt', position: pos, excerpt: '' });
      return false;
    }
    if (type === 'sceneHeading' || type === 'shot') {
      readStoryboard(node.attrs[STORYBOARD_ATTR]).forEach((frame, i) => {
        if (!isDescribed(readAltText(frame))) {
          findings.push({ check: 'storyboardNoAlt', position: pos + 1, excerpt: excerpt(node.textContent), reference: String(i + 1) });
        }
      });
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

  // Short drafts are too short to tell a language from, so they are not flagged until there is enough text.
  if (!input.language && wordCount(doc.textBetween(0, doc.content.size, ' ')) >= LANGUAGE_CHECK_WORDS) {
    findings.push({ check: 'missingLanguage', position: null, excerpt: '' });
  }

  for (const beat of input.beats) {
    if (hasBeatPicture(beat) && !isDescribed(readAltText(beat, BEAT_ALT))) {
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
