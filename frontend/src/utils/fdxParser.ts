// Final Draft XML (.fdx) parser — full formatting & layout support
import { readFdxPluginData } from './pluginData';
import { readFdxLanguage } from './documentInfoFormats';
import type { PluginDocumentData } from '../stores/pluginDataStore';
import { isNumberableElementId } from './elementNumbers';
import { uuid } from './uuid';
import { isDocumentFont, isDocumentSize } from './fonts';
import { buildTitlePageBlocks, type TitlePageFields } from './titlePageBlocks';
import { DEFAULT_PAGE_LAYOUT } from '../stores/editorStore';
import { FORMAT_ELEMENT_LABELS } from '../stores/formattingTypes';
import { parseFDXRevisions, type FDXRevisionImport } from './fdxRevisions';
import { fdxParagraphAnnotations } from './formatAnnotations';
import { importedLineSpacing, type ImportedLineSpacing } from './lineSpacing';

interface TipTapMark {
  type: string;
  attrs?: Record<string, unknown>;
}

interface TipTapNode {
  type: string;
  content?: TipTapNode[];
  text?: string;
  marks?: TipTapMark[];
  attrs?: Record<string, unknown>;
}

// Outline element types — used for beat board import (not rendered as script elements)
const OUTLINE_TYPES = new Set(['Outline 1', 'Outline 2', 'Outline 3', 'Outline 4', 'Outline Body', 'Summary', 'Note']);

const FDX_TYPE_MAP: Record<string, string> = {
  'Scene Heading': 'sceneHeading',
  'Action': 'action',
  'Character': 'character',
  'Dialogue': 'dialogue',
  'Parenthetical': 'parenthetical',
  'Transition': 'transition',
  'General': 'general',
  'Shot': 'shot',
  'New Act': 'newAct',
  'End of Act': 'endOfAct',
  'Lyrics': 'lyrics',
  'Show/Episode': 'showEpisode',
  'Cast List': 'castList',
  // Aliases
  'Slug': 'sceneHeading',
  'Scene Action': 'action',
  'Dialog': 'dialogue',
  'Singing': 'lyrics',
};

/** Custom (non-built-in) element ids used by script-type templates.
 *  These import as customElement nodes; mapping is symmetric for export. */
const FDX_CUSTOM_TYPE_MAP: Record<string, { customTypeId: string; customLabel: string }> = {
  'Sound Effect': { customTypeId: 'soundEffect', customLabel: 'Sound Effect' },
  'SoundEffect':  { customTypeId: 'soundEffect', customLabel: 'Sound Effect' },
  'SFX':          { customTypeId: 'soundEffect', customLabel: 'Sound Effect' },
  'Music Cue':    { customTypeId: 'musicCue',    customLabel: 'Music Cue' },
  'MusicCue':     { customTypeId: 'musicCue',    customLabel: 'Music Cue' },
  'Stage Direction': { customTypeId: 'stageDirection', customLabel: 'Stage Direction' },
  'StageDirection':  { customTypeId: 'stageDirection', customLabel: 'Stage Direction' },
  'Scene Characters': { customTypeId: 'sceneCharacters', customLabel: 'Scene Characters' },
  ...Object.fromEntries(Object.entries(FORMAT_ELEMENT_LABELS).map(([customTypeId, customLabel]) => [customLabel, { customTypeId, customLabel }])),
};

/** Inverse of FDX_CUSTOM_TYPE_MAP keyed by customTypeId — used by FDX exporter. */
export const CUSTOM_TYPE_TO_FDX: Record<string, string> = {
  soundEffect: 'Sound Effect',
  musicCue: 'Music Cue',
  stageDirection: 'Stage Direction',
  sceneCharacters: 'Scene Characters',
  ...FORMAT_ELEMENT_LABELS,
};

/** Resolve an FDX paragraph Type to either a built-in element id or a custom-element descriptor. */
export function resolveFdxType(fdxType: string): { kind: 'builtin'; id: string } | { kind: 'custom'; customTypeId: string; customLabel: string } | null {
  const builtIn = FDX_TYPE_MAP[fdxType];
  if (builtIn) return { kind: 'builtin', id: builtIn };
  const custom = FDX_CUSTOM_TYPE_MAP[fdxType];
  if (custom) return { kind: 'custom', ...custom };
  return null;
}

const FDX_ALIGNMENT_MAP: Record<string, string> = {
  'Left': 'left',
  'Center': 'center',
  'Right': 'right',
  'Justify': 'justify',
};

export interface FDXPageLayout {
  pageWidth: number;    // inches
  pageHeight: number;   // inches
  topMargin: number;    // points
  bottomMargin: number; // points
  headerMargin: number; // points
  footerMargin: number; // points
  leftMargin: number;   // inches (Action LeftIndent)
  rightMargin: number;  // inches (pageWidth - Action RightIndent)
  // From <HeaderAndFooter>. Absent when the file carries no such block, so the
  // importer leaves the document's own defaults in place rather than blanking
  // a header the file never spoke about.
  headerContent?: { left: string; center: string; right: string };
  footerContent?: { left: string; center: string; right: string };
  headerStartPage?: number;
  footerStartPage?: number;
  startingPageNumber?: number;
}

/** Final Draft's dynamic header fields, mapped back to OpenDraft's tokens. */
const FDX_LABEL_TO_TOKEN: Record<string, string> = {
  'page #': '{page}',
  'last page #': '{pages}',
  // i18n-ignore template field token, not UI text
  title: '{title}',
  date: '{date}',
};

/** One header/footer paragraph as a template string, fields and all. */
function hfParagraphTemplate(p: Element): string {
  let out = '';
  for (const child of Array.from(p.childNodes)) {
    if (child.nodeType !== 1) continue;
    const el = child as Element;
    if (el.tagName === 'DynamicLabel') {
      const token = FDX_LABEL_TO_TOKEN[(el.getAttribute('Type') || '').toLowerCase()];
      if (token) out += token;
    } else if (el.tagName === 'Text') {
      out += el.textContent || '';
    }
  }
  return out;
}

/**
 * Read `<HeaderAndFooter>` back into the three-slot model.
 *
 * Final Draft aligns each paragraph rather than splitting a line into slots, so
 * alignment is what decides which slot a paragraph lands in; an unaligned
 * paragraph falls to the left, which is where Final Draft draws it.
 */
export function parseHeaderAndFooter(xmlDoc: Document): Partial<FDXPageLayout> {
  // getElementsByTagName rather than a CSS selector: this runs against the
  // browser DOM in the app and against a lightweight XML DOM in tests, and only
  // the former implements querySelector.
  const el = xmlDoc.getElementsByTagName('HeaderAndFooter')[0];
  if (!el) return {};

  const readBand = (tag: 'Header' | 'Footer') => {
    const band = el.getElementsByTagName(tag)[0];
    const slots = { left: '', center: '', right: '' };
    if (!band) return slots;
    for (const p of Array.from(band.getElementsByTagName('Paragraph'))) {
      const align = (p.getAttribute('Alignment') || 'Left').toLowerCase();
      const key = align === 'center' ? 'center' : align === 'right' ? 'right' : 'left';
      const text = hfParagraphTemplate(p);
      if (!text) continue;
      // More than one paragraph on the same edge: keep both, on one line.
      slots[key] = slots[key] ? `${slots[key]} ${text}` : text;
    }
    return slots;
  };

  const isYes = (attr: string, fallback: boolean): boolean => {
    const v = el.getAttribute(attr);
    if (v === null) return fallback;
    return v.toLowerCase() === 'yes';
  };
  const startingPageNumber = Math.max(1, parseInt(el.getAttribute('StartingPage') || '1', 10) || 1);
  // "…FirstPage=No" means skip the opening page, which in OpenDraft's model is
  // a start page one past the number that page carries.
  const startFrom = (visibleOnFirst: boolean) =>
    visibleOnFirst ? startingPageNumber : startingPageNumber + 1;

  const headerVisible = isYes('HeaderVisible', true);
  const footerVisible = isYes('FooterVisible', false);

  return {
    headerContent: headerVisible ? readBand('Header') : { left: '', center: '', right: '' },
    footerContent: footerVisible ? readBand('Footer') : { left: '', center: '', right: '' },
    headerStartPage: startFrom(isYes('HeaderFirstPage', false)),
    footerStartPage: startFrom(isYes('FooterFirstPage', true)),
    startingPageNumber,
  };
}

export interface FDXCastMember {
  name: string;
  description: string;
}

export interface FDXCharacterHighlight {
  name: string;
  color: string;
  highlighted: boolean;
}

export interface FDXTagCategory {
  catId: string;
  name: string;
  color: string;
}

export interface FDXTagItem {
  tagId: string;
  catId: string;
  label: string;
}

export interface FDXBeatColumn {
  id: string;
  title: string;
  position: number;
  width: number;
}

export interface FDXBeat {
  id: string;
  title: string;
  description: string;
  columnId: string;
  position: number;
  color: string;
  imageUrl: string;
  cardWidth: number;
  cardHeight: number;
  x: number;
  y: number;
  imageHeight: number;
}

export interface FDXParseResult {
  doc: TipTapNode;
  pageLayout: FDXPageLayout | null;
  /**
   * The typeface the script is written in, from the element settings.  Final
   * Draft records it per element rather than on the text, so a script set in
   * anything but Courier arrives with no font on a single run.
   */
  documentFont: { family: string; size: string };
  castList: FDXCastMember[];
  characterHighlighting: FDXCharacterHighlight[];
  tagCategories: FDXTagCategory[];
  tagItems: FDXTagItem[];
  beats: FDXBeat[];
  beatColumns: FDXBeatColumn[];
  /** The file's revisions, mapped to OpenDraft's colours; null when it has none. */
  revisions: FDXRevisionImport | null;
  /**
   * Line spacing from the element settings' `Spacing`, as a script-wide value
   * and per-element multipliers (utils/lineSpacing); null when the whole
   * script is single-spaced, which is nearly every file.
   */
  lineSpacing: ImportedLineSpacing | null;
  /** Plugins' own data from `<OpenDraftPluginData>`; empty for other apps' files. */
  pluginData: PluginDocumentData;
  /** The script's language from `<OpenDraftDocumentInfo>`; null for other apps' files. */
  language: string | null;
}

/** One `<ElementSettings>`: its Type and its ParagraphSpec's `Spacing`. */
export interface FDXElementSpacing { type: string; spacing: string | null }

/**
 * The line spacing an .fdx's element settings describe (utils/lineSpacing), or
 * null for a single-spaced file. Built-in elements only, the first definition
 * of each winning, as Final Draft reads them.
 */
export function lineSpacingFromElementSettings(settings: readonly FDXElementSpacing[]): ImportedLineSpacing | null {
  const spacings: Record<string, string | null> = {};
  for (const { type, spacing } of settings) {
    const resolved = resolveFdxType(type);
    if (resolved?.kind === 'builtin' && !(resolved.id in spacings)) spacings[resolved.id] = spacing;
  }
  return importedLineSpacing(spacings);
}

/** How an .fdx styles one of its elements, in a formatting template's terms. */
export interface FDXElementStyle {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  textTransform: 'uppercase' | 'none';
  textAlign: 'left' | 'center' | 'right' | 'justify';
  marginTop: number;
  startsNewPage: boolean;
}

/**
 * The style of each built-in element an .fdx defines, by element id. Its
 * indents are left out: exports lay these elements on the standard columns.
 */
export function fdxElementStyles(xmlString: string): Record<string, FDXElementStyle> {
  const xmlDoc = new DOMParser().parseFromString(xmlString, 'text/xml');
  const out: Record<string, FDXElementStyle> = {};
  for (const el of Array.from(xmlDoc.getElementsByTagName('ElementSettings'))) {
    const resolved = resolveFdxType(el.getAttribute('Type') || '');
    const font = el.getElementsByTagName('FontSpec')[0];
    const spec = el.getElementsByTagName('ParagraphSpec')[0];
    if (resolved?.kind !== 'builtin' || resolved.id in out || !font || !spec) continue;
    const style = (font.getAttribute('Style') || '').split('+').map((s) => s.trim());
    const space = Number.parseFloat(spec.getAttribute('SpaceBefore') || '0');
    out[resolved.id] = {
      bold: style.includes('Bold'),
      italic: style.includes('Italic'),
      underline: style.includes('Underline'),
      textTransform: style.includes('AllCaps') ? 'uppercase' : 'none',
      textAlign: (FDX_ALIGNMENT_MAP[spec.getAttribute('Alignment') || ''] ?? 'left') as FDXElementStyle['textAlign'],
      marginTop: Number.isFinite(space) && space > 0 ? space : 0,
      startsNewPage: spec.getAttribute('StartsNewPage') === 'Yes',
    };
  }
  return out;
}

/**
 * The title-page fields read off an .fdx title page's lines, top to bottom.
 * Final Draft keeps no field names there, so this goes by what each line looks like.
 */
const GENRE_LINE = /\b(play|comedy|drama|tragedy|tragicomedy|musical|farce|melodrama|opera|operetta|revue|monologue|thriller|satire|romance|fantasy|mystery|pantomime|in\s+(one|two|three|four|five|\d+)\s+acts?)\b/i;

export function titlePageFieldsFromLines(tpTexts: readonly string[]): Record<string, string> {
  // Heuristic: first line is title, look for "Written by" / "by" pattern for author
  const tpAttrs: Record<string, string> = { field: 'title', tpTitle: '', tpGenre: '', tpWrittenBy: '', tpBasedOn: '', tpDraft: '', tpDraftDate: '', tpContact: '', tpCopyright: '', tpWgaRegistration: '', tpNotes: '' };
  if (tpTexts.length > 0) tpAttrs.tpTitle = tpTexts[0];
  for (let i = 1; i < tpTexts.length; i++) {
    const t = tpTexts[i];
    const credit = (line: string | undefined) => !!line && /^(written\s+by|by)$/i.test(line);
    if (i === 1 && credit(tpTexts[i + 1]) && GENRE_LINE.test(t)) {
      // A line between the title and the credit naming a kind of play ("A Comedy
      // in Two Acts") is the genre, as the FDX export writes it. Any other line
      // there, such as a TV episode title, is not.
      tpAttrs.tpGenre = t;
    } else if (/^(written\s+by|by)$/i.test(t) && i + 1 < tpTexts.length) {
      tpAttrs.tpWrittenBy = tpTexts[i + 1];
      i++; // skip next
    } else if (/^(based\s+on|from)/i.test(t)) {
      tpAttrs.tpBasedOn = t;
    } else if (/copyright|\u00a9/i.test(t)) {
      tpAttrs.tpCopyright = t;
    } else if (/draft/i.test(t)) {
      tpAttrs.tpDraft = t;
    } else if (/@|\.com|phone|\d{3}[-.)\s]\d{3}/i.test(t)) {
      tpAttrs.tpContact = tpAttrs.tpContact ? `${tpAttrs.tpContact}\n${t}` : t;
    }
  }
  return tpAttrs;
}

export function parseFDX(xmlString: string): TipTapNode {
  return parseFDXFull(xmlString).doc;
}

export function parseFDXFull(xmlString: string): FDXParseResult {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlString, 'text/xml');
  const nodes: TipTapNode[] = [];

  // Browsers report malformed XML by substituting a <parsererror> element
  // rather than throwing, and every query below then finds nothing — a broken
  // or truncated file came in as a blank script that replaced the open one.
  const parseError = xmlDoc.getElementsByTagName('parsererror')[0];
  if (parseError) {
    throw new Error(
      // Chrome wraps the error line in a <div> between headings of its own.
      `Not a valid Final Draft file: ${(parseError.querySelector('div') ?? parseError).textContent?.trim().split('\n')[0] || 'malformed XML'}`,
    );
  }
  if (xmlDoc.documentElement?.tagName !== 'FinalDraft') {
    throw new Error('Not a Final Draft file: missing <FinalDraft> root element.');
  }

  // --- Parse PageLayout ---
  /**
   * Final Draft writes the typeface on every element's FontSpec, not on the
   * text.  Action is the base screenplay element, so it is the document's
   * font; Scene Heading covers the odd file that omits Action.
   */
  const fontSpec =
    xmlDoc.querySelector('ElementSettings[Type="Action"] > FontSpec') ||
    xmlDoc.querySelector('ElementSettings[Type="Scene Heading"] > FontSpec');
  const documentFont = {
    family: fontSpec?.getAttribute('Font') || '',
    size: fontSpec?.getAttribute('Size') || '',
  };

  // Each built-in element's `Spacing`, keyed by OpenDraft element id. A
  // malformed file loses its line spacing, never its script.
  let lineSpacing: ImportedLineSpacing | null = null;
  try {
    const settings: FDXElementSpacing[] = [];
    xmlDoc.querySelectorAll('ElementSettings').forEach((el) => {
      const spec = el.querySelector('ParagraphSpec');
      if (spec) settings.push({ type: el.getAttribute('Type') || '', spacing: spec.getAttribute('Spacing') });
    });
    lineSpacing = lineSpacingFromElementSettings(settings);
  } catch (err) {
    console.warn('[fdx] could not read the line spacing; the script opens single-spaced', err);
  }

  // Read before the paragraphs: every revised run points into this list.
  let revisions: FDXRevisionImport | null = null;
  try {
    revisions = parseFDXRevisions(xmlDoc);
  } catch (err) {
    console.warn('[fdx] could not read the revisions; the script opens without revision marks', err);
  }

  let pageLayout: FDXPageLayout | null = null;
  const layoutEl = xmlDoc.querySelector('PageLayout');
  if (layoutEl) {
    const pageSize = layoutEl.querySelector('PageSize');
    const pageWidth = parseFloat(pageSize?.getAttribute('Width') || '8.50');

    // Derive left/right margins from Action ElementSettings ParagraphSpec indents
    let leftIndent = 1.50;  // Final Draft default
    let rightIndent = 7.50; // Final Draft default

    // Primary: read from ElementSettings for Action (the base screenplay element)
    const actionSettings = xmlDoc.querySelector('ElementSettings[Type="Action"] > ParagraphSpec');
    if (actionSettings) {
      leftIndent = parseFloat(actionSettings.getAttribute('LeftIndent') || '1.50');
      rightIndent = parseFloat(actionSettings.getAttribute('RightIndent') || '7.50');
    } else {
      // Fallback: check Scene Heading ElementSettings
      const shSettings = xmlDoc.querySelector('ElementSettings[Type="Scene Heading"] > ParagraphSpec');
      if (shSettings) {
        leftIndent = parseFloat(shSettings.getAttribute('LeftIndent') || '1.50');
        rightIndent = parseFloat(shSettings.getAttribute('RightIndent') || '7.50');
      }
    }

    pageLayout = {
      pageWidth,
      pageHeight: parseFloat(pageSize?.getAttribute('Height') || '11.00'),
      topMargin: parseFloat(layoutEl.getAttribute('TopMargin') || '90'),
      bottomMargin: parseFloat(layoutEl.getAttribute('BottomMargin') || '62'),
      headerMargin: parseFloat(layoutEl.getAttribute('HeaderMargin') || '36'),
      footerMargin: parseFloat(layoutEl.getAttribute('FooterMargin') || '36'),
      leftMargin: leftIndent,
      rightMargin: Math.max(0, pageWidth - rightIndent),
      ...parseHeaderAndFooter(xmlDoc),
    };
  }

  // --- Parse Title Page ---
  const titlePageNodes: TipTapNode[] = [];
  const titlePageEl = xmlDoc.querySelector('FinalDraft > TitlePage > Content');
  if (titlePageEl) {
    const tpParagraphs = titlePageEl.querySelectorAll('Paragraph');
    const tpTexts: string[] = [];
    for (const p of Array.from(tpParagraphs)) {
      // Trimmed before the test: a `<Text> </Text>` is a spacer, not a title,
      // and untrimmed it became a title page whose title was a single space.
      const text = p.querySelector('Text')?.textContent?.trim();
      if (text) tpTexts.push(text);
    }
    const tpAttrs = titlePageFieldsFromLines(tpTexts);
    // Expanded into the laid-out run the paginator and exporters measure,
    // rather than the single attrs-only node this used to push (issue #52).
    // The file's own page height decides the spacer counts, so a Letter-sized
    // .fdx does not import with an A4 title page.
    titlePageNodes.push(
      ...(buildTitlePageBlocks(
        tpAttrs as TitlePageFields,
        pageLayout ? { ...DEFAULT_PAGE_LAYOUT, ...pageLayout } : DEFAULT_PAGE_LAYOUT,
      ) as TipTapNode[]),
    );
  }

  // --- Parse Content ---
  // Use 'FinalDraft > Content' to skip the TitlePage > Content element
  const contentEl = xmlDoc.querySelector('FinalDraft > Content');
  if (!contentEl) {
    return { doc: { type: 'doc', content: [{ type: 'action', content: [] }] }, pageLayout, documentFont, castList: [], characterHighlighting: [], tagCategories: [], tagItems: [], beats: [], beatColumns: [], revisions, lineSpacing, pluginData: readFdxPluginData(xmlDoc), language: readFdxLanguage(xmlDoc) };
  }

  // Iterate direct children (Paragraph and DualDialogue elements)
  const contentChildren = contentEl.children;

  // --- Extract beats from Outline paragraph types ---
  // Create columns dynamically as acts are encountered
  const beatColumns: FDXBeatColumn[] = [];
  const beats: FDXBeat[] = [];
  const columnForAct = new Map<number, string>(); // actIndex → columnId

  const getOrCreateColumn = (actIndex: number, actTitle?: string): string => {
    let colId = columnForAct.get(actIndex);
    if (!colId) {
      colId = uuid();
      columnForAct.set(actIndex, colId);
      beatColumns.push({ id: colId, title: actTitle || `Act ${actIndex + 1}`, position: beatColumns.length, width: 0 });
    }
    return colId;
  };

  // Ensure at least act 0 column exists for beats before any New Act
  let currentActIndex = 0;
  let beatPosition = 0;
  let currentBeat: FDXBeat | null = null;

  // Helper: parse a single FDX Paragraph element into a TipTap node
  const parseParagraph = (para: Element): TipTapNode | null => {
    const fdxType = para.getAttribute('Type') || 'General';

    // Track act boundaries
    if (fdxType === 'New Act') {
      currentActIndex++;
      beatPosition = 0;
    }

    // Extract outline elements as beats
    if (OUTLINE_TYPES.has(fdxType)) {
      const text = para.textContent?.trim() || '';
      if (fdxType === 'Outline 1' || fdxType === 'Outline 2' || fdxType === 'Outline 3' || fdxType === 'Outline 4') {
        const colId = getOrCreateColumn(currentActIndex);
        currentBeat = {
          id: uuid(),
          title: text,
          description: '',
          columnId: colId,
          position: beatPosition++,
          color: '',
          imageUrl: '',
          cardWidth: 0,
          cardHeight: 0,
          x: 0,
          y: 0,
          imageHeight: 0,
        };
        beats.push(currentBeat);
      } else if (fdxType === 'Outline Body' && currentBeat) {
        currentBeat.description += (currentBeat.description ? '\n' : '') + text;
      } else if (fdxType === 'Summary' && text) {
        const colId = getOrCreateColumn(currentActIndex);
        currentBeat = {
          id: uuid(),
          title: text.length > 60 ? text.substring(0, 60) + '...' : text,
          description: text.length > 60 ? text : '',
          columnId: colId,
          position: beatPosition++,
          color: '',
          imageUrl: '',
          cardWidth: 0,
          cardHeight: 0,
          x: 0,
          y: 0,
          imageHeight: 0,
        };
        beats.push(currentBeat);
      }
      return null; // outline paragraphs go to beat board, not script
    }

    // Resolve type — built-in element id, or custom-element wrapper for script-type templates.
    const resolved = resolveFdxType(fdxType);
    let nodeType: string;
    const attrs: Record<string, unknown> = {};
    if (resolved && resolved.kind === 'custom') {
      nodeType = 'customElement';
      attrs.customTypeId = resolved.customTypeId;
      attrs.customLabel = resolved.customLabel;
    } else if (resolved && resolved.kind === 'builtin') {
      nodeType = resolved.id;
    } else {
      nodeType = 'general';
    }

    const sceneNumber = para.getAttribute('Number');
    if (sceneNumber && nodeType === 'sceneHeading') attrs.sceneNumber = sceneNumber;
    else if (sceneNumber && isNumberableElementId(nodeType)) {
      attrs.elementNumber = sceneNumber;
      // Keep the source reference sparse until a format supplies a counter;
      // an FDX round trip must not turn automatic labels into manual anchors.
      attrs.elementNumberLocked = false;
      attrs.elementNumberAutomatic = true;
      attrs.elementNumberId = uuid();
    }

    // Scene heading synopsis from SceneProperties/Summary
    if (nodeType === 'sceneHeading') {
      const summaryEl = para.querySelector(':scope > SceneProperties > Summary');
      if (summaryEl) {
        const synopsisText = summaryEl.textContent?.trim() || '';
        if (synopsisText) attrs.synopsis = synopsisText;
      }
    }

    const alignment = para.getAttribute('Alignment');
    if (alignment && FDX_ALIGNMENT_MAP[alignment]) {
      attrs.textAlign = FDX_ALIGNMENT_MAP[alignment];
    }

    const startsNewPage = para.getAttribute('StartsNewPage');
    if (startsNewPage === 'Yes') attrs.startsNewPage = true;

    const spaceBefore = para.getAttribute('SpaceBefore');
    if (spaceBefore) attrs.spaceBefore = parseInt(spaceBefore, 10);

    // A Final Draft bookmark, and the other versions of a line OpenDraft wrote.
    Object.assign(attrs, fdxParagraphAnnotations(para, nodeType));

    const textElements = para.querySelectorAll(':scope > Text');
    const textNodes: TipTapNode[] = [];
    let hasContent = false;

    textElements.forEach((textEl) => {
      // FDX carries an in-paragraph line break as a newline inside <Text>
      // (written as &#10; by our exporter). Normalize CRLF/CR first so the
      // split below sees a single form.
      const content = (textEl.textContent || '').replace(/\r\n?/g, '\n');
      if (content === '') return;
      hasContent = true;

      const marks: TipTapMark[] = [];

      const style = textEl.getAttribute('Style') || '';
      if (style) {
        const parts = style.split('+').map((s) => s.trim());
        for (const part of parts) {
          if (part === 'Bold') marks.push({ type: 'bold' });
          if (part === 'Italic') marks.push({ type: 'italic' });
          if (part === 'Underline') marks.push({ type: 'underline' });
        }
      }

      const fontName = textEl.getAttribute('Font');
      const fontSizeVal = textEl.getAttribute('Size');
      const fontColor = textEl.getAttribute('Color');

      const isDefaultFont = isDocumentFont(fontName, documentFont.family);
      const isDefaultSize = isDocumentSize(fontSizeVal, documentFont.size);
      const hasColor = fontColor && normalizeColor(fontColor) !== '#000000';

      // A revised run: its revision rides on textStyle, as Revision Mode
      // writes it (editor/revisionMarks.ts).
      const revisionId = textEl.getAttribute('RevisionID');
      const revision = revisionId ? revisions?.colorById.get(revisionId) : undefined;

      if ((!isDefaultFont) || (!isDefaultSize) || hasColor || revision) {
        const styleAttrs: Record<string, string> = {};
        if (!isDefaultFont && fontName) styleAttrs.fontFamily = fontName;
        if (!isDefaultSize && fontSizeVal) styleAttrs.fontSize = `${fontSizeVal}pt`;
        if (hasColor && fontColor) styleAttrs.color = normalizeColor(fontColor);
        if (revision) styleAttrs.revision = revision;
        if (Object.keys(styleAttrs).length > 0) {
          marks.push({ type: 'textStyle', attrs: styleAttrs });
        }
      }

      // Split on newlines and interleave hard breaks, so an in-paragraph break
      // comes back as a real hardBreak node rather than a literal newline
      // trapped inside a text node (which no exporter would round-trip).
      const segments = content.split('\n');
      segments.forEach((segment, i) => {
        if (i > 0) textNodes.push({ type: 'hardBreak' });
        if (segment === '') return;
        const textNode: TipTapNode = { type: 'text', text: segment };
        if (marks.length > 0) textNode.marks = marks.map((m) => ({ ...m }));
        textNodes.push(textNode);
      });
    });

    const node: TipTapNode = { type: nodeType };
    if (Object.keys(attrs).length > 0) node.attrs = attrs;
    node.content = hasContent ? textNodes : [];
    return node;
  };

  // Iterate direct children of Content (handles both Paragraph and DualDialogue)
  for (let ci = 0; ci < contentChildren.length; ci++) {
    const child = contentChildren[ci];

    if (child.tagName === 'DualDialogue') {
      // Parse paragraphs inside DualDialogue and split into two columns
      const dualParas = child.querySelectorAll(':scope > Paragraph');
      const col1: TipTapNode[] = [];
      const col2: TipTapNode[] = [];
      let currentCol = col1;
      let foundFirstChar = false;

      dualParas.forEach((para) => {
        const parsed = parseParagraph(para);
        if (!parsed) return;
        // Split at the second character element
        if (parsed.type === 'character') {
          if (foundFirstChar) {
            currentCol = col2;
          }
          foundFirstChar = true;
        }
        currentCol.push(parsed);
      });

      if (col1.length > 0 && col2.length > 0) {
        nodes.push({
          type: 'dualDialogue',
          content: [
            { type: 'dualDialogueColumn', content: col1 },
            { type: 'dualDialogueColumn', content: col2 },
          ],
        });
      } else {
        // Fallback: if split failed, add all as regular nodes
        nodes.push(...col1, ...col2);
      }
    } else if (child.tagName === 'Paragraph') {
      const parsed = parseParagraph(child);
      if (parsed) nodes.push(parsed);
    }
  }

  // --- Parse CastList ---
  const castList: FDXCastMember[] = [];
  const castListEl = xmlDoc.querySelector('CastList');
  if (castListEl) {
    const members = castListEl.querySelectorAll('CastMember');
    members.forEach((member) => {
      const nameEl = member.querySelector('Name');
      const descEl = member.querySelector('Description');
      if (nameEl) {
        castList.push({
          name: (nameEl.textContent || '').trim(),
          description: (descEl?.textContent || '').trim(),
        });
      }
    });
  }

  // --- Parse CharacterHighlighting ---
  const characterHighlighting: FDXCharacterHighlight[] = [];
  const highlightEl = xmlDoc.querySelector('CharacterHighlighting');
  if (highlightEl) {
    const chars = highlightEl.querySelectorAll('Character');
    chars.forEach((ch) => {
      const name = ch.getAttribute('Name');
      if (name) {
        characterHighlighting.push({
          name: name.trim(),
          color: normalizeColor(ch.getAttribute('Color') || ''),
          highlighted: ch.getAttribute('Highlighted') === 'Yes',
        });
      }
    });
  }

  // --- Parse TagData ---
  const parsedTagCategories: FDXTagCategory[] = [];
  const parsedTagItems: FDXTagItem[] = [];
  const tagDataEl = xmlDoc.querySelector('TagData');
  if (tagDataEl) {
    tagDataEl.querySelectorAll('TagCategories > TagCategory').forEach((el) => {
      const catId = el.getAttribute('CatId');
      const name = el.getAttribute('Name');
      if (catId && name) {
        parsedTagCategories.push({
          catId: catId.trim(),
          name: name.trim(),
          color: normalizeColor(el.getAttribute('Color') || ''),
        });
      }
    });
    tagDataEl.querySelectorAll('TagItems > TagItem').forEach((el) => {
      const tagId = el.getAttribute('TagId');
      const catId = el.getAttribute('CatId');
      const label = el.getAttribute('Label');
      if (tagId && catId) {
        parsedTagItems.push({
          tagId: tagId.trim(),
          catId: catId.trim(),
          label: (label || '').trim(),
        });
      }
    });
  }

  return {
    doc: {
      type: 'doc',
      content: [...titlePageNodes, ...(nodes.length > 0 ? nodes : [{ type: 'action', content: [] }])],
    },
    pageLayout,
    documentFont,
    castList,
    characterHighlighting,
    tagCategories: parsedTagCategories,
    tagItems: parsedTagItems,
    beats,
    beatColumns,
    revisions,
    lineSpacing,
    pluginData: readFdxPluginData(xmlDoc),
    language: readFdxLanguage(xmlDoc),
  };
}

/**
 * FDX uses 48-bit hex colors (#RRRRGGGGBBBB) or standard 24-bit (#RRGGBB).
 * Convert to CSS-compatible #RRGGBB.
 */
function normalizeColor(color: string): string {
  if (!color) return '';
  // 48-bit: #RRRRGGGGBBBB → take first 2 of each pair
  if (color.startsWith('#') && color.length === 13) {
    const r = color.substring(1, 3);
    const g = color.substring(5, 7);
    const b = color.substring(9, 11);
    return `#${r}${g}${b}`;
  }
  return color;
}
