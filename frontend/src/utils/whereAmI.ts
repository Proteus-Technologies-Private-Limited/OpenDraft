/**
 * Where the caret is, in words a screen reader can say: the element, the
 * scene, the page, and anything on the text that the page shows only as a
 * colour (revision, who wrote it, a production tag, a structure band) or not
 * at all (a passage in another language).
 *
 * `caretPlace` reads the facts from the editor state; `placeSummary` and
 * `placeDetails` put them into sentences. Kept apart so the facts can be
 * tested without i18n, and the sentences without an editor.
 */
import type { EditorState } from '@tiptap/pm/state';
import type { Mark, Node as PMNode } from '@tiptap/pm/model';
import { t } from '../i18n';
import { elementLabel, revisionColorLabel } from '../editor/elementLabels';
import { paginationPluginKey, type BreakInfo } from '../editor/pagination';
import { REVISION_ATTR } from '../editor/revisionMarks';
import { AUTHOR_ATTR } from '../editor/authorship';
import { LANG_ATTR } from '../editor/extensions/Language';
import { languageName } from './languageNames';
import { colorName } from './colorNames';

export interface CaretPlace {
  /** Element id at the caret (`dialogue`, `sceneHeading`, a custom id …). */
  element: string;
  /** 1-based scene the caret is in; 0 before the first scene heading. */
  scene: number;
  sceneCount: number;
  /** The scene's own number when it has one (locked or production numbering). */
  sceneNumber: string | null;
  sceneHeading: string;
  /** 1-based page; 0 when the script is not laid out yet. */
  page: number;
  /** The act marker the caret falls under, as written ("ACT TWO"). */
  act: string | null;
  actColor: string | null;
  sequence: string | null;
  /** The character speaking, for dialogue, parentheticals and lyrics. */
  speaker: string | null;
  revision: string | null;
  author: string | null;
  /** Production tag ids on the text at the caret. */
  tagCategories: string[];
  /** Language the text at the caret is marked as, if not the script's own. */
  language: string | null;
}

const SPEECH = new Set(['dialogue', 'parenthetical', 'lyrics']);

/** The page a document position is on, from the pagination plugin's breaks. */
export function pageAt(breaks: readonly BreakInfo[], pos: number): number {
  let page = breaks.length ? 1 : 0;
  for (const b of breaks) {
    if (b.isTitlePage) continue;
    if (b.offset > pos) break;
    page = b.pageNumber;
  }
  return page;
}

function markAttr(marks: readonly Mark[], attr: string): string | null {
  for (const mark of marks) {
    if (mark.type.name !== 'textStyle') continue;
    const value = mark.attrs?.[attr];
    if (typeof value === 'string' && value) return value;
  }
  return null;
}

/** The character whose cue the block at `index` of `container` falls under. */
function speakerBefore(container: PMNode, index: number): string | null {
  for (let i = index - 1; i >= 0; i--) {
    const node = container.child(i);
    const type = node.type.name;
    if (type === 'character') return node.textContent.replace(/\s*\(.*$/, '').trim() || null;
    if (!SPEECH.has(type)) return null;
  }
  return null;
}

/** Facts about the caret's place in the script. */
export function caretPlace(state: EditorState): CaretPlace {
  const { doc, selection } = state;
  const $pos = selection.$from;
  const pos = selection.from;
  const block = $pos.parent;
  const element = block.type.name === 'customElement'
    ? String(block.attrs?.customTypeId || 'customElement')
    : block.type.name;

  let scene = 0;
  let sceneCount = 0;
  let sceneNumber: string | null = null;
  let sceneHeading = '';
  let sequence: string | null = null;
  let act: string | null = null;
  let actColor: string | null = null;
  doc.forEach((node: PMNode, offset: number) => {
    const type = node.type.name;
    if (type === 'sceneHeading') sceneCount++;
    if (offset > pos) return;
    if (type === 'sceneHeading') {
      scene = sceneCount;
      sceneHeading = node.textContent.trim();
      sceneNumber = node.attrs?.sceneNumber != null && node.attrs.sceneNumber !== '' ? String(node.attrs.sceneNumber) : null;
      sequence = node.attrs?.sequenceId ? String(node.attrs.sequenceName || '') || null : null;
    } else if (type === 'newAct') {
      act = node.textContent.trim() || null;
      actColor = typeof node.attrs?.actColor === 'string' ? node.attrs.actColor : null;
      sequence = null;
    } else if (type === 'endOfAct') {
      // The end-of-act line itself still belongs to its act.
      if (offset + node.nodeSize <= pos) { act = null; actColor = null; }
    }
  });
  const speaker = SPEECH.has(element) ? speakerBefore($pos.node($pos.depth - 1), $pos.index($pos.depth - 1)) : null;

  const marks = selection.empty ? (state.storedMarks ?? $pos.marks()) : $pos.marks();
  const tagCategories = marks
    .filter((m) => m.type.name === 'productionTag')
    .map((m) => String(m.attrs?.categoryId ?? ''))
    .filter(Boolean);
  const inlineLang = markAttr(marks, LANG_ATTR);
  const blockLang = typeof block.attrs?.lang === 'string' && block.attrs.lang ? block.attrs.lang : null;

  const pagination = paginationPluginKey.getState(state) as { breaks?: BreakInfo[] } | undefined;
  return {
    element,
    scene,
    sceneCount,
    sceneNumber,
    sceneHeading,
    // A laid-out script shorter than a page has no breaks: it is all page 1.
    page: pagination ? pageAt(pagination.breaks ?? [], pos) || 1 : 0,
    act,
    actColor,
    sequence,
    speaker,
    revision: markAttr(marks, REVISION_ATTR),
    author: markAttr(marks, AUTHOR_ATTR),
    tagCategories,
    language: inlineLang ?? blockLang,
  };
}

/** What the caret moving to a new element or scene says. */
export function placeSummary(place: CaretPlace, elementName: string): string {
  if (!place.scene) {
    return place.page
      ? t('a11y:where.summaryNoScene', { element: elementName, page: place.page })
      : elementName;
  }
  const scene = place.sceneNumber ?? String(place.scene);
  return place.page
    ? t('a11y:where.summary', { element: elementName, scene, page: place.page })
    : t('a11y:where.summaryNoPage', { element: elementName, scene });
}

export interface PlaceNames {
  element: string;
  /** Category id → category name. */
  tagCategory: (id: string) => string | null;
  pageCount: number;
}

/** The full answer to "Where am I?". */
export function placeDetails(place: CaretPlace, names: PlaceNames): string {
  const parts: string[] = [names.element];
  if (place.speaker) parts.push(t('a11y:where.speaker', { name: place.speaker }));
  if (place.scene) {
    parts.push(t('a11y:where.scene', {
      scene: place.sceneNumber ?? String(place.scene),
      total: place.sceneCount,
      heading: place.sceneHeading || t('a11y:where.untitledScene'),
    }));
  }
  if (place.page) {
    parts.push(names.pageCount
      ? t('a11y:where.pageOf', { page: place.page, total: names.pageCount })
      : t('a11y:where.page', { page: place.page }));
  }
  if (place.act) {
    const color = place.actColor ? colorName(place.actColor) : null;
    parts.push(color ? t('a11y:where.actColored', { act: place.act, color }) : t('a11y:where.act', { act: place.act }));
  }
  if (place.sequence) parts.push(t('a11y:where.sequence', { sequence: place.sequence }));
  if (place.revision) parts.push(t('a11y:where.revision', { color: revisionColorLabel(place.revision) }));
  if (place.author) parts.push(t('a11y:where.author', { name: place.author }));
  const tags = place.tagCategories.map(names.tagCategory).filter((n): n is string => !!n);
  if (tags.length) parts.push(t('a11y:where.tags', { tags: tags.join(', ') }));
  if (place.language) parts.push(t('a11y:where.language', { language: languageName(place.language) }));
  return parts.join('. ') + '.';
}

/** The element's name as the toolbar shows it. */
export function placeElementName(place: CaretPlace, templateLabel?: string): string {
  return elementLabel(place.element, templateLabel);
}
