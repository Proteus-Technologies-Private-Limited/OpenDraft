// Final Draft XML (.fdx) exporter — full formatting & layout support
import { firstLineIndentIn } from './firstLineIndent';
import { activeTemplate } from './printStyle';
import { pluginDataFdxLines } from './pluginData';
import { documentInfoFdxLines } from './documentInfoFormats';
import { writerLanguage } from './documentLanguage';
import type { PluginDocumentData } from '../stores/pluginDataStore';
import type { JSONContent } from '@tiptap/react';
import type { CharacterProfile, TagCategory, TagItem, BeatInfo, BeatColumn, PageLayout } from '../stores/editorStore';
import { resolveFootnotes, resolveHeaderFooter } from '../stores/editorStore';
import { t } from '../i18n';
import { CUSTOM_TYPE_TO_FDX } from './fdxParser';
import { jsonBlockText } from './nodeText';
import { sanitizeExportFilename } from './exportFilename';
import { isNonPrintingType } from './nonPrinting';
import { getLineSpacing, fdxSpacing, lineSpacingResolver } from './lineSpacing';
import { noteBlockText } from './noteContent';
import type { FootnotePlan } from './footnotes';
import { FORMAT_ELEMENT_LABELS, type FormattingElementRule, type FormattingTemplate } from '../stores/formattingTypes';
import { DEFAULT_TITLE_PAGE_CREDIT } from './titlePageBlocks';
import { titlePageAttrsCarryData } from './titlePageRegion';
import { readCustomTitleFields } from './customTitlePage';
import {
  REVISION_COLORS, findRevisionColor, revisionMarkFor, type RevisionSettings,
} from '../editor/revisionColors';
import { withElementNumbers, elementNumberOf, numberingRulesOf } from './elementNumbers';
import {
  bookmarkOf, encodeAlternates, encodeSequence, FDX_ALTERNATES_ATTR, FDX_ALTERNATE_INDEX_ATTR,
  FDX_SEQUENCE_ATTR,
} from './formatAnnotations';

const NODE_TO_FDX: Record<string, string> = {
  sceneHeading: 'Scene Heading',
  action: 'Action',
  character: 'Character',
  dialogue: 'Dialogue',
  parenthetical: 'Parenthetical',
  transition: 'Transition',
  general: 'General',
  shot: 'Shot',
  newAct: 'New Act',
  endOfAct: 'End of Act',
  lyrics: 'Lyrics',
  showEpisode: 'Show/Episode',
  castList: 'Cast List',
};

/** Resolve the FDX paragraph Type for a Tiptap node.
 *  customElement nodes use their customTypeId to look up an FDX-equivalent name.
 *  A text message, choice, jump or ending in a format that has the element
 *  switched off has no ElementSettings to point at, so it goes out as Action. */
function resolveFdxExportType(node: JSONContent, isDefined: (id: string) => boolean): string {
  if (node.type === 'customElement') {
    const cid = (node.attrs as { customTypeId?: string } | undefined)?.customTypeId;
    if (cid && cid in FORMAT_ELEMENT_LABELS && !isDefined(cid)) return NODE_TO_FDX.action;
    if (cid && CUSTOM_TYPE_TO_FDX[cid]) return CUSTOM_TYPE_TO_FDX[cid];
    return 'General';
  }
  return NODE_TO_FDX[node.type || ''] || 'General';
}

const ALIGNMENT_TO_FDX: Record<string, string> = {
  left: 'Left', center: 'Center', right: 'Right', justify: 'Justify',
};

function esc(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;')
    // A newline inside <Text> is how an in-paragraph line break is carried.
    // Encoding it as a numeric entity keeps it intact through XML
    // pretty-printers and whitespace-normalizing readers, which would
    // otherwise collapse a raw newline to a space and lose the break.
    .replace(/\r\n?|\n/g, '&#10;');
}

/**
 * Build the `<HeaderAndFooter>` block from the document's own settings.
 *
 * Final Draft carries the dynamic fields as `<DynamicLabel>` elements rather
 * than literal text, so a template is split on the tokens OpenDraft shares with
 * it; `{revision}` has no FDX equivalent and goes out as the resolved text.
 */
const FDX_DYNAMIC_LABEL: Record<string, string> = {
  '{page}': 'Page #',
  // Final Draft has no act-scene-page label; the page number is the part it can carry.
  '{act-scene-page}': 'Page #',
  '{pages}': 'Last Page #',
  '{title}': 'Title',
  '{date}': 'Date',
};

function buildHFParagraph(
  template: string,
  alignment: 'Left' | 'Center' | 'Right',
  docFont: string,
  docFontSize: string,
): string[] {
  if (!template) return [];
  const out: string[] = [];
  out.push(`      <Paragraph Alignment="${alignment}" FirstIndent="0.00" Leading="Regular" LeftIndent="1.25" RightIndent="-1.00" SpaceBefore="0" Spacing="1" StartsNewPage="No">`);
  const textRun = (s: string) => {
    if (!s) return;
    out.push(`        <Text AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(docFont)}" RevisionID="0" Size="${esc(docFontSize)}" Style="">${esc(s)}</Text>`);
  };
  const tokenRe = /(\{page\}|\{pages\}|\{title\}|\{date\}|\{revision\}|\{act-scene-page\})/gi;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(template)) !== null) {
    textRun(template.slice(last, m.index));
    const label = FDX_DYNAMIC_LABEL[m[0].toLowerCase()];
    // {revision} has no Final Draft counterpart; drop the token rather than
    // writing a label Final Draft would reject.
    if (label) out.push(`        <DynamicLabel Type="${label}"/>`);
    last = tokenRe.lastIndex;
  }
  textRun(template.slice(last));
  out.push('      </Paragraph>');
  return out;
}

function buildHeaderAndFooter(
  pageLayout: PageLayout | undefined,
  docFont: string,
  docFontSize: string,
): string[] {
  const hf = resolveHeaderFooter(pageLayout);
  const hasContent = (c: { left: string; center: string; right: string }) =>
    !!(c.left || c.center || c.right);
  const headerVisible = hasContent(hf.headerContent);
  const footerVisible = hasContent(hf.footerContent);
  // Final Draft's first-page flags are relative to the printed number the
  // script's opening page carries, the same comparison every OpenDraft
  // consumer makes.
  const first = hf.startingPageNumber;
  const yn = (b: boolean) => (b ? 'Yes' : 'No');

  const out: string[] = [];
  out.push(
    `  <HeaderAndFooter FooterFirstPage="${yn(hf.footerStartPage <= first)}"`
    + ` FooterVisible="${yn(footerVisible)}"`
    + ` HeaderFirstPage="${yn(hf.headerStartPage <= first)}"`
    + ` HeaderVisible="${yn(headerVisible)}"`
    + ` StartingPage="${hf.startingPageNumber}">`,
  );
  if (headerVisible) {
    out.push('    <Header>');
    out.push(...buildHFParagraph(hf.headerContent.left, 'Left', docFont, docFontSize));
    out.push(...buildHFParagraph(hf.headerContent.center, 'Center', docFont, docFontSize));
    out.push(...buildHFParagraph(hf.headerContent.right, 'Right', docFont, docFontSize));
    out.push('    </Header>');
  }
  if (footerVisible) {
    out.push('    <Footer>');
    out.push(...buildHFParagraph(hf.footerContent.left, 'Left', docFont, docFontSize));
    out.push(...buildHFParagraph(hf.footerContent.center, 'Center', docFont, docFontSize));
    out.push(...buildHFParagraph(hf.footerContent.right, 'Right', docFont, docFontSize));
    out.push('    </Footer>');
  }
  out.push('  </HeaderAndFooter>');
  return out;
}

/** Strip HTML tags to plain text (for FDX export — CastMember Description is plain text only) */
function stripHtml(html: string): string {
  if (!html) return '';
  return html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/\s+/g, ' ').trim();
}

/**
 * Generate ElementSettings using the document's actual margins and typeface.
 * FDX indents are absolute positions (inches from left page edge).
 * We shift all element indents relative to the Action baseline.
 *
 * The font goes on every element's FontSpec, which is where Final Draft keeps
 * a script's typeface — writing it only on the runs would leave the file
 * claiming Courier while its text says otherwise.
 */
function buildElementSettings(
  lm: number,
  ri: number,
  font: string,
  size: string,
  /** Each element's line spacing, as Final Draft's `Spacing` (1 = single). */
  spacing: (elementId: string) => string = () => '1',
  /** Each element's first-line indent, as Final Draft's `FirstIndent` (inches). */
  firstIndent: (elementId: string) => number = () => 0,
): string {
  // lm = left margin (Action LeftIndent), ri = Action RightIndent
  const f = (n: number) => n.toFixed(2);
  // Offsets from the standard Action indent (1.25/7.25) for each element type
  const character_l = lm + 2.50, parenthetical_l = lm + 2.00, dialogue_l = lm + 1.31;
  const transition_l = lm + 4.00, castList_l = lm + 0.25, outline2_l = lm + 0.50;
  const dialogue_r = ri - 1.00, parenthetical_r = ri - 2.00, transition_r = ri - 0.50;
  const castList_r = ri + 0.25;

  return `
  <ElementSettings Type="Scene Heading">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(font)}" RevisionID="0" Size="${esc(size)}" Style="AllCaps"/>
    <ParagraphSpec Alignment="Left" FirstIndent="0.00" Leading="Regular" LeftIndent="${f(lm)}" RightIndent="${f(ri)}" SpaceBefore="24" Spacing="${spacing('sceneHeading')}" StartsNewPage="No"/>
    <Behavior PaginateAs="Scene Heading" ReturnKey="Action" Shortcut="1"/>
  </ElementSettings>
  <ElementSettings Type="Action">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(font)}" RevisionID="0" Size="${esc(size)}" Style=""/>
    <ParagraphSpec Alignment="Left" FirstIndent="${f(firstIndent('action'))}" Leading="Regular" LeftIndent="${f(lm)}" RightIndent="${f(ri)}" SpaceBefore="12" Spacing="${spacing('action')}" StartsNewPage="No"/>
    <Behavior PaginateAs="Action" ReturnKey="Action" Shortcut="2"/>
  </ElementSettings>
  <ElementSettings Type="Character">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(font)}" RevisionID="0" Size="${esc(size)}" Style="AllCaps"/>
    <ParagraphSpec Alignment="Left" FirstIndent="0.00" Leading="Regular" LeftIndent="${f(character_l)}" RightIndent="${f(ri)}" SpaceBefore="12" Spacing="${spacing('character')}" StartsNewPage="No"/>
    <Behavior PaginateAs="Character" ReturnKey="Dialogue" Shortcut="3"/>
  </ElementSettings>
  <ElementSettings Type="Parenthetical">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(font)}" RevisionID="0" Size="${esc(size)}" Style=""/>
    <ParagraphSpec Alignment="Left" FirstIndent="-0.10" Leading="Regular" LeftIndent="${f(parenthetical_l)}" RightIndent="${f(parenthetical_r)}" SpaceBefore="0" Spacing="${spacing('parenthetical')}" StartsNewPage="No"/>
    <Behavior PaginateAs="Parenthetical" ReturnKey="Dialogue" Shortcut="4"/>
  </ElementSettings>
  <ElementSettings Type="Dialogue">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(font)}" RevisionID="0" Size="${esc(size)}" Style=""/>
    <ParagraphSpec Alignment="Left" FirstIndent="0.00" Leading="Regular" LeftIndent="${f(dialogue_l)}" RightIndent="${f(dialogue_r)}" SpaceBefore="0" Spacing="${spacing('dialogue')}" StartsNewPage="No"/>
    <Behavior PaginateAs="Dialogue" ReturnKey="Action" Shortcut="5"/>
  </ElementSettings>
  <ElementSettings Type="Transition">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(font)}" RevisionID="0" Size="${esc(size)}" Style="AllCaps"/>
    <ParagraphSpec Alignment="Right" FirstIndent="0.00" Leading="Regular" LeftIndent="${f(transition_l)}" RightIndent="${f(transition_r)}" SpaceBefore="12" Spacing="${spacing('transition')}" StartsNewPage="No"/>
    <Behavior PaginateAs="Transition" ReturnKey="Scene Heading" Shortcut="6"/>
  </ElementSettings>
  <ElementSettings Type="Shot">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(font)}" RevisionID="0" Size="${esc(size)}" Style="AllCaps"/>
    <ParagraphSpec Alignment="Left" FirstIndent="0.00" Leading="Regular" LeftIndent="${f(lm)}" RightIndent="${f(ri)}" SpaceBefore="12" Spacing="${spacing('shot')}" StartsNewPage="No"/>
    <Behavior PaginateAs="Scene Heading" ReturnKey="Action" Shortcut="7"/>
  </ElementSettings>
  <ElementSettings Type="General">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(font)}" RevisionID="0" Size="${esc(size)}" Style=""/>
    <ParagraphSpec Alignment="Left" FirstIndent="${f(firstIndent('general'))}" Leading="Regular" LeftIndent="${f(lm)}" RightIndent="${f(ri)}" SpaceBefore="0" Spacing="${spacing('general')}" StartsNewPage="No"/>
    <Behavior PaginateAs="General" ReturnKey="General" Shortcut="0"/>
  </ElementSettings>
  <ElementSettings Type="Cast List">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(font)}" RevisionID="0" Size="${esc(size)}" Style="AllCaps"/>
    <ParagraphSpec Alignment="Left" FirstIndent="0.00" Leading="Regular" LeftIndent="${f(castList_l)}" RightIndent="${f(castList_r)}" SpaceBefore="0" Spacing="${spacing('castList')}" StartsNewPage="No"/>
    <Behavior PaginateAs="Action" ReturnKey="Action" Shortcut="8"/>
  </ElementSettings>
  <ElementSettings Type="Lyrics">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(font)}" RevisionID="0" Size="${esc(size)}" Style="Italic"/>
    <ParagraphSpec Alignment="Left" FirstIndent="0.00" Leading="Regular" LeftIndent="${f(dialogue_l)}" RightIndent="${f(dialogue_r)}" SpaceBefore="0" Spacing="${spacing('lyrics')}" StartsNewPage="No"/>
    <Behavior PaginateAs="Dialogue" ReturnKey="Action" Shortcut="0"/>
  </ElementSettings>
  <ElementSettings Type="New Act">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(font)}" RevisionID="0" Size="${esc(size)}" Style="Bold+Underline+AllCaps"/>
    <ParagraphSpec Alignment="Center" FirstIndent="0.00" Leading="Regular" LeftIndent="${f(lm)}" RightIndent="${f(ri)}" SpaceBefore="24" Spacing="${spacing('newAct')}" StartsNewPage="Yes"/>
    <Behavior PaginateAs="Action" ReturnKey="Scene Heading" Shortcut="0"/>
  </ElementSettings>
  <ElementSettings Type="End of Act">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(font)}" RevisionID="0" Size="${esc(size)}" Style="Bold+AllCaps"/>
    <ParagraphSpec Alignment="Center" FirstIndent="0.00" Leading="Regular" LeftIndent="${f(lm)}" RightIndent="${f(ri)}" SpaceBefore="24" Spacing="${spacing('endOfAct')}" StartsNewPage="No"/>
    <Behavior PaginateAs="Action" ReturnKey="New Act" Shortcut="0"/>
  </ElementSettings>
  <ElementSettings Type="Show/Episode">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(font)}" RevisionID="0" Size="${esc(size)}" Style="Bold+AllCaps"/>
    <ParagraphSpec Alignment="Center" FirstIndent="0.00" Leading="Regular" LeftIndent="${f(lm)}" RightIndent="${f(ri)}" SpaceBefore="12" Spacing="${spacing('showEpisode')}" StartsNewPage="No"/>
    <Behavior PaginateAs="Action" ReturnKey="Action" Shortcut="0"/>
  </ElementSettings>
  <ElementSettings Type="Outline 1">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(font)}" RevisionID="0" Size="${esc(size)}" Style="Bold+AllCaps"/>
    <ParagraphSpec Alignment="Left" FirstIndent="0.00" Leading="Regular" LeftIndent="${f(lm)}" RightIndent="${f(ri)}" SpaceBefore="24" Spacing="1" StartsNewPage="No"/>
    <Behavior PaginateAs="Action" ReturnKey="Outline Body" Shortcut="0"/>
  </ElementSettings>
  <ElementSettings Type="Outline 2">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(font)}" RevisionID="0" Size="${esc(size)}" Style="Bold"/>
    <ParagraphSpec Alignment="Left" FirstIndent="0.00" Leading="Regular" LeftIndent="${f(outline2_l)}" RightIndent="${f(ri)}" SpaceBefore="12" Spacing="1" StartsNewPage="No"/>
    <Behavior PaginateAs="Action" ReturnKey="Outline Body" Shortcut="0"/>
  </ElementSettings>
  <ElementSettings Type="Outline Body">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(font)}" RevisionID="0" Size="${esc(size)}" Style=""/>
    <ParagraphSpec Alignment="Left" FirstIndent="0.00" Leading="Regular" LeftIndent="${f(lm)}" RightIndent="${f(ri)}" SpaceBefore="0" Spacing="1" StartsNewPage="No"/>
    <Behavior PaginateAs="Action" ReturnKey="Action" Shortcut="0"/>
  </ElementSettings>`;
}

/**
 * Final Draft's definition of one of OpenDraft's own elements (Text Message,
 * Choice…), from the template's rule. Its own element types are the only ones
 * Final Draft knows without being told, so a script that uses another has to
 * bring it along.
 */
function formatElementSettings(rule: FormattingElementRule, lm: number, ri: number, font: string, size: string, spacing: string): string {
  const [standardLeft, standardRight] = [1.50, 7.50];
  const style = [rule.bold && 'Bold', rule.italic && 'Italic', rule.underline && 'Underline', rule.textTransform === 'uppercase' && 'AllCaps'].filter(Boolean).join('+');
  return `  <ElementSettings Type="${CUSTOM_TYPE_TO_FDX[rule.id]}">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="${esc(font)}" RevisionID="0" Size="${esc(size)}" Style="${style}"/>
    <ParagraphSpec Alignment="${ALIGNMENT_TO_FDX[rule.textAlign] ?? 'Left'}" FirstIndent="0.00" Leading="Regular" LeftIndent="${(lm + rule.leftIndent - standardLeft).toFixed(2)}" RightIndent="${(ri + rule.rightIndent - standardRight).toFixed(2)}" SpaceBefore="${rule.marginTop}" Spacing="${spacing}" StartsNewPage="No"/>
    <Behavior PaginateAs="Action" ReturnKey="${CUSTOM_TYPE_TO_FDX[rule.id]}" Shortcut="0"/>
  </ElementSettings>`;
}

const hasCustomElement = (node: JSONContent, id: string): boolean =>
  (node.type === 'customElement' && node.attrs?.customTypeId === id) || (node.content ?? []).some((child) => hasCustomElement(child, id));

interface MarkInfo { type: string; attrs?: Record<string, unknown>; }

/**
 * Final Draft numbers revisions; a run's RevisionID points into the file's
 * `<Revisions>` list. OpenDraft numbers them by the colour's place in the
 * production sequence, so the same colour is the same ID in every file.
 */
function fdxRevisionId(color: string): number {
  const i = REVISION_COLORS.findIndex((c) => c.name === findRevisionColor(color)?.name);
  return i < 0 ? 1 : i + 1;
}

/** Every revision colour a document's text or blocks carry. */
function collectRevisionColors(node: JSONContent, out: Set<string> = new Set()): Set<string> {
  if (typeof node.attrs?.revised === 'string' && node.attrs.revised) out.add(node.attrs.revised);
  for (const mark of node.marks ?? []) {
    if (mark.type === 'textStyle' && mark.attrs?.revision) out.add(String(mark.attrs.revision));
  }
  for (const child of node.content ?? []) collectRevisionColors(child, out);
  return out;
}

/** Revision Mode's state at export, for the `<Revisions>` block. */
export interface FDXExportOptions {
  /** The language the writer set for this script; absent reads it from the
   *  document or, for the open script, the editor (utils/documentLanguage). */
  language?: string | null;
  /** False leaves scene numbers out, as hiding them did before they could be
   *  locked. Absent writes whatever numbers the scenes carry. */
  sceneNumbersVisible?: boolean;
  /** Write the numbers the active format puts on other elements
   *  (utils/elementNumbers) as each paragraph's `Number`, which is where Final
   *  Draft keeps a numbered element's number. False hides references; absent
   * preserves stored source references without enabling automatic numbering. */
  elementNumbersVisible?: boolean;
  /** Plugins' own data for this script (`_pluginData`), written as
   *  `<OpenDraftPluginData>` so an OpenDraft re-import gets it back. */
  pluginData?: PluginDocumentData | null;
  /** The script's own format, for a script that is not the one open in the
   *  editor (a project's saved scripts). Absent: the editor's format. */
  template?: FormattingTemplate | null;
}

export interface FDXRevisionState {
  mode: boolean;
  color: string;
  /** The marks to write for each revision; absent writes an asterisk. */
  settings?: RevisionSettings | null;
}

function buildRevisions(doc: JSONContent, state?: FDXRevisionState): string[] {
  const used = collectRevisionColors(doc);
  if (state?.mode) used.add(state.color);
  if (used.size === 0) return [];
  const listed = REVISION_COLORS.filter((c) => [...used].some((u) => findRevisionColor(u)?.name === c.name));
  // The active set has to be one the file defines: the current colour when
  // it is listed, otherwise the latest round that is.
  const current = state?.color ? findRevisionColor(state.color)?.name : undefined;
  const active = current && listed.some((c) => c.name === current)
    ? fdxRevisionId(current)
    : fdxRevisionId(listed[listed.length - 1]?.name ?? 'White');
  const out = [
    '',
    `  <Revisions ActiveSet="${active}" Location="7.75" RevisionMode="${state?.mode ? 'Yes' : 'No'}" RevisionsShown="Active" ShowAllMarks="Yes" ShowAllSets="Yes" ShowPageColor="No">`,
  ];
  for (const c of listed) {
    out.push(`    <Revision Color="#000000000000" FullRevision="No" ID="${fdxRevisionId(c.name)}" Mark="${esc(revisionMarkFor(state?.settings, c.name))}" Name="${esc(c.name)} Revision" PageColor="${c.fdx}" Style=""/>`);
  }
  out.push('  </Revisions>');
  return out;
}

function getTextAttributes(marks?: MarkInfo[], blockRevision?: string): string {
  const parts: string[] = [];
  let revision = blockRevision;
  for (const mark of marks ?? []) {
    if (mark.type === 'textStyle' && mark.attrs?.revision) revision = String(mark.attrs.revision);
  }
  if (revision) parts.push(`RevisionID="${fdxRevisionId(revision)}"`);
  if (!marks || marks.length === 0) return parts.length > 0 ? ' ' + parts.join(' ') : '';
  const styles: string[] = [];
  let fontName = '', fontSize = '', fontColor = '';

  for (const mark of marks) {
    if (mark.type === 'bold') styles.push('Bold');
    if (mark.type === 'italic') styles.push('Italic');
    if (mark.type === 'underline') styles.push('Underline');
    if (mark.type === 'textStyle' && mark.attrs) {
      if (mark.attrs.fontFamily) fontName = String(mark.attrs.fontFamily);
      if (mark.attrs.fontSize) fontSize = String(mark.attrs.fontSize).replace('pt', '');
      if (mark.attrs.color) fontColor = String(mark.attrs.color);
    }
  }

  if (styles.length > 0) parts.push(`Style="${styles.join('+')}"`);
  if (fontName) parts.push(`Font="${esc(fontName)}"`);
  if (fontSize) parts.push(`Size="${esc(fontSize)}"`);
  if (fontColor) parts.push(`Color="${esc(fontColor)}"`);

  return parts.length > 0 ? ' ' + parts.join(' ') : '';
}

/** The typeface a script is written in, for the element settings. */
export interface FDXDocumentFont {
  family?: string;
  size?: number;
}

/**
 * `_title` is the document's name, and deliberately unused: it used to be the
 * fallback title on the exported title page, which is exactly the bug issue #98
 * reported. It stays in the signature because every argument after it is
 * positional, and `downloadFDX` still names the file after it.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- see above
export function exportFDX(doc: JSONContent, _title: string = 'Untitled', characterProfiles?: CharacterProfile[], tagCategories?: TagCategory[], tags?: TagItem[], beats?: BeatInfo[], beatColumns?: BeatColumn[], pageLayout?: PageLayout, documentFont?: FDXDocumentFont, footnotes?: FootnotePlan | null, revisions?: FDXRevisionState, options: FDXExportOptions = {}): string {
  // Printing notes reach a file only when the writer asked them to.
  const plan = footnotes && footnotes.settings.includeInExports ? footnotes : null;
  // As handed in: the copy below keeps only the document, not a saved script's settings.
  const sourceDoc = doc;
  // Labels for numbered elements, on a copy; the same document when none are.
  doc = withElementNumbers(doc, {
    visible: options.elementNumbersVisible !== false,
    // Without an explicit display choice, retain source references but do not
    // opt the document into the active template's automatic numbering.
    ...(options.elementNumbersVisible === undefined ? {rules:{}}
      : options.template ? { rules: numberingRulesOf(options.template.rules) } : {}),
    sceneNumbersVisible: options.sceneNumbersVisible !== false,
    // An inline number (PANEL 3) prints as the start of its line.
    inlineAsText: true,
  });
  // Final Draft keeps the typeface on each element's FontSpec; the screenplay
  // Courier is the default a file gets when the writer has not changed it.
  const docFont = documentFont?.family || 'Courier Prime';
  const docFontSize = String(documentFont?.size ?? 12);
  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8" standalone="no" ?>');
  lines.push('<FinalDraft DocumentType="Script" Template="No" Version="5">');
  lines.push('');

  // Page layout — use the editor's current layout for lossless round-trip
  const pw = pageLayout?.pageWidth?.toFixed(2) ?? '8.50';
  const ph = pageLayout?.pageHeight?.toFixed(2) ?? '11.00';
  const tm = pageLayout?.topMargin ?? 90;
  const bm = pageLayout?.bottomMargin ?? 62;
  const hm = pageLayout?.headerMargin ?? 36;
  const fm = pageLayout?.footerMargin ?? 36;
  lines.push(`  <PageLayout BackgroundColor="#FFFFFFFFFFFF" BottomMargin="${bm}" BreakDialogueAndActionAtSentences="Yes" DocumentLeading="Normal" FooterMargin="${fm}" ForegroundColor="#000000000000" HeaderMargin="${hm}" InvisiblesColor="#808080808080" TopMargin="${tm}" UsesSmartQuotes="No">`);
  lines.push(`    <PageSize Height="${ph}" Width="${pw}"/>`);
  lines.push('  </PageLayout>');
  lines.push('');

  // Element settings — use actual margins so re-import round-trips correctly
  const leftIndent = pageLayout?.leftMargin ?? 1.25;
  const rightIndent = pageLayout ? (pageLayout.pageWidth - pageLayout.rightMargin) : 7.25;
  // Line spacing (utils/lineSpacing) is Final Draft's own `Spacing`, so a
  // script opened up here opens up there — and comes back the same way.
  const lineSpacing = options.template ? lineSpacingResolver(options.template) : getLineSpacing();
  lines.push(buildElementSettings(leftIndent, rightIndent, docFont, docFontSize,
    (elementId) => fdxSpacing(lineSpacing.multiplierOf({ type: elementId })),
    (elementId) => firstLineIndentIn(options.template ?? activeTemplate(), elementId)));
  const templateRules = (options.template ?? activeTemplate())?.rules;
  const isDefined = (id: string) => !!templateRules?.[id]?.enabled;
  for (const id of Object.keys(FORMAT_ELEMENT_LABELS)) {
    if (!templateRules || !isDefined(id) || !hasCustomElement(doc, id)) continue;
    lines.push(formatElementSettings(templateRules[id], leftIndent, rightIndent, docFont, docFontSize,
      fdxSpacing(lineSpacing.multiplierOf({ type: 'customElement', attrs: { customTypeId: id } }))));
  }
  lines.push('');

  // Header and footer — the document's own settings, not a fixed page number.
  // Final Draft models each band as aligned paragraphs plus attributes for
  // first-page visibility and the starting number, which is close enough to
  // OpenDraft's model to carry across without loss.
  lines.push(...buildHeaderAndFooter(pageLayout, docFont, docFontSize));
  lines.push('');

  // Title page — the structured fields live on the one `field: 'title'` node.
  //
  // Whether there is a title page at all is `titlePageAttrsCarryData`, the test
  // the paginator, the PDF exporter and the DOCX exporter already share. This
  // asked for a non-empty `tpTitle` instead, and — worse — fell back to the
  // *document* title when it found none, writing `<TitlePage>` unconditionally.
  // A script that had never had a title page therefore exported one reading
  // "Untitled Screenplay", and reopening that .fdx read the name straight back
  // in as a title page the writer never wrote (issue #98). The same test also
  // left a title page carrying a credit but no title contributing nothing.
  //
  // The element itself always ships — Final Draft expects it — but an untouched
  // title page now ships empty, which is what "preserve it as-is" means for a
  // blank one. `title` stays in the signature: `downloadFDX` still names the
  // file after it, and the argument is positional.
  lines.push('  <TitlePage>');
  lines.push('    <Content>');
  let tpTitle = '';
  let tpGenre = '';
  let tpCredit = DEFAULT_TITLE_PAGE_CREDIT;
  let tpWrittenBy = '';
  let tpBasedOn = '';
  let tpDraft = '';
  let tpContact = '';
  let tpCopyright = '';
  let tpWgaRegistration = '';
  let tpNotes = '';
  let tpWordCount = '';
  const customTitle = readCustomTitleFields(doc.content ?? []);
  const attrs = customTitle ?? doc.content?.find(node =>
    node.type === 'titlePage' && titlePageAttrsCarryData(node.attrs),
  )?.attrs;
  if (attrs) {
    tpTitle = attrs.tpTitle || '';
    tpGenre = attrs.tpGenre || '';
    tpCredit = attrs.tpCredit || DEFAULT_TITLE_PAGE_CREDIT;
    tpWrittenBy = attrs.tpWrittenBy || '';
    tpBasedOn = attrs.tpBasedOn || '';
    tpDraft = [attrs.tpDraft, attrs.tpDraftDate].filter(Boolean).join(' - ');
    tpContact = attrs.tpContact || '';
    tpCopyright = attrs.tpCopyright || '';
    tpWgaRegistration = attrs.tpWgaRegistration || '';
    tpNotes = attrs.tpNotes || '';
    tpWordCount = attrs.tpWordCount || '';
  }
  if (tpTitle) {
    lines.push(`      <Paragraph Type="General" Alignment="Center" SpaceBefore="288"><Text>${esc(tpTitle)}</Text></Paragraph>`);
  }
  if (tpGenre) {
    lines.push(`      <Paragraph Type="General" Alignment="Center"><Text>${esc(tpGenre)}</Text></Paragraph>`);
  }
  if (tpWrittenBy || customTitle?.tpCredit) {
    // The credit the writer chose, not a fixed "Written by" — a script credited
    // "Screenplay by" said the wrong thing on every .fdx it was exported to.
    lines.push(`      <Paragraph Type="General" Alignment="Center"><Text>${esc(tpCredit)}</Text></Paragraph>`);
    if (tpWrittenBy) lines.push(`      <Paragraph Type="General" Alignment="Center"><Text>${esc(tpWrittenBy)}</Text></Paragraph>`);
  }
  if (tpBasedOn && (tpWrittenBy || customTitle)) {
    lines.push(`      <Paragraph Type="General" Alignment="Center"><Text>${esc(tpBasedOn)}</Text></Paragraph>`);
  }
  if (tpDraft) {
    lines.push(`      <Paragraph Type="General"><Text>${esc(tpDraft)}</Text></Paragraph>`);
  }
  if (tpContact) {
    for (const line of tpContact.split('\n')) {
      lines.push(`      <Paragraph Type="General" Alignment="Right"><Text>${esc(line)}</Text></Paragraph>`);
    }
  }
  if (tpWordCount) {
    lines.push(`      <Paragraph Type="General" Alignment="Right"><Text>${esc(tpWordCount)}</Text></Paragraph>`);
  }
  if (tpCopyright) {
    lines.push(`      <Paragraph Type="General"><Text>${esc(tpCopyright)}</Text></Paragraph>`);
  }
  // The registration sits with the copyright, and the notes at the foot —
  // matching what `deriveTitlePageLines` lays out on screen. Neither was
  // written at all, so both were lost the moment a script was exported.
  if (tpWgaRegistration) {
    lines.push(`      <Paragraph Type="General"><Text>${esc(tpWgaRegistration)}</Text></Paragraph>`);
  }
  for (const line of tpNotes.split('\n').filter((l) => l.trim() !== '')) {
    lines.push(`      <Paragraph Type="General"><Text>${esc(line)}</Text></Paragraph>`);
  }
  lines.push('    </Content>');
  lines.push('  </TitlePage>');
  lines.push('');

  // Script content — write all beats as Outline paragraphs before the script body
  lines.push('  <Content>');

  // Write beats grouped by column, in column order
  if (beats && beats.length > 0) {
    const sortedCols = beatColumns
      ? [...beatColumns].sort((a, b) => a.position - b.position)
      : [];
    const colIds = new Set(sortedCols.map((c) => c.id));
    // Group beats by columnId
    const beatsByCol = new Map<string, BeatInfo[]>();
    for (const beat of [...beats].sort((a, b) => a.position - b.position)) {
      const arr = beatsByCol.get(beat.columnId) || [];
      arr.push(beat);
      beatsByCol.set(beat.columnId, arr);
    }
    // Write column-by-column
    for (const col of sortedCols) {
      const colBeats = beatsByCol.get(col.id);
      if (!colBeats || colBeats.length === 0) continue;
      // Column header as Outline 1 section marker
      lines.push(`    <Paragraph Type="Outline 1"><Text>${esc(col.title)}</Text></Paragraph>`);
      for (const beat of colBeats) {
        lines.push(`    <Paragraph Type="Outline 2"><Text>${esc(beat.title)}</Text></Paragraph>`);
        if (beat.description) {
          for (const descLine of beat.description.split('\n')) {
            lines.push(`    <Paragraph Type="Outline Body"><Text>${esc(descLine)}</Text></Paragraph>`);
          }
        }
      }
    }
    // Beats in unknown columns (orphaned)
    for (const [colId, colBeats] of beatsByCol) {
      if (colIds.has(colId)) continue;
      for (const beat of colBeats) {
        lines.push(`    <Paragraph Type="Outline 1"><Text>${esc(beat.title)}</Text></Paragraph>`);
        if (beat.description) {
          for (const descLine of beat.description.split('\n')) {
            lines.push(`    <Paragraph Type="Outline Body"><Text>${esc(descLine)}</Text></Paragraph>`);
          }
        }
      }
    }
  }

  // Helper: emit a single Paragraph element
  const emitParagraph = (node: JSONContent, indent: string, noteTexts: readonly string[] = []) => {
    const fdxType = resolveFdxExportType(node, isDefined);
    const paraAttrs: string[] = [`Type="${fdxType}"`];

    // Hidden numbers are not printed numbers. Locked ones are kept on the
    // scenes while hidden, so they are left out here rather than by clearing.
    // An element number (utils/elementNumbers) takes the paragraph's one
    // Number. A script imported from Final Draft and saved before it was ever
    // opened can still carry Final Draft's own on the paragraph; writing both
    // would repeat the attribute and break the XML.
    const elementNumber = elementNumberOf(node);
    if (elementNumber) paraAttrs.push(`Number="${esc(elementNumber)}"`);
    else if (node.attrs?.sceneNumber && options.sceneNumbersVisible !== false) paraAttrs.push(`Number="${node.attrs.sceneNumber}"`);
    if (node.attrs?.textAlign) {
      const a = ALIGNMENT_TO_FDX[node.attrs.textAlign as string];
      if (a) paraAttrs.push(`Alignment="${a}"`);
    }
    if (node.attrs?.startsNewPage) paraAttrs.push('StartsNewPage="Yes"');
    // Final Draft's own bookmark attribute; the other versions of a line go in
    // attributes only OpenDraft reads (see utils/formatAnnotations).
    const bookmark = bookmarkOf(node);
    if (bookmark) paraAttrs.push(`Bookmark="${esc(bookmark)}"`);
    const alternates = encodeAlternates(node);
    if (alternates) {
      paraAttrs.push(`${FDX_ALTERNATES_ATTR}="${esc(alternates.json)}"`, `${FDX_ALTERNATE_INDEX_ATTR}="${alternates.index}"`);
    }
    // The Outline's sequence label, in an attribute only OpenDraft reads.
    const sequence = encodeSequence(node);
    if (sequence) paraAttrs.push(`${FDX_SEQUENCE_ATTR}="${esc(sequence)}"`);

    const attrStr = paraAttrs.join(' ');

    if (node.content && node.content.length > 0) {
      lines.push(`${indent}<Paragraph ${attrStr}>`);
      // Printing script notes travel as Final Draft's own ScriptNote element.
      //
      // Be clear about what this is: Final Draft has no footnote. A ScriptNote
      // is a NON-PRINTING annotation shown in its Notes pane, so the citation
      // arrives with the script and is not lost, but Final Draft will not print
      // it at the foot of the page the way the PDF does.
      for (const text of noteTexts) {
        lines.push(`${indent}  <ScriptNote>`);
        lines.push(`${indent}    <Paragraph><Text>${esc(text)}</Text></Paragraph>`);
        lines.push(`${indent}  </ScriptNote>`);
      }
      // Scene heading synopsis → SceneProperties/Summary (Final Draft format)
      if (node.type === 'sceneHeading' && node.attrs?.synopsis) {
        lines.push(`${indent}  <SceneProperties>`);
        lines.push(`${indent}    <Summary>`);
        lines.push(`${indent}      <Paragraph>`);
        lines.push(`${indent}        <Text>${esc(String(node.attrs.synopsis))}</Text>`);
        lines.push(`${indent}      </Paragraph>`);
        lines.push(`${indent}    </Summary>`);
        lines.push(`${indent}  </SceneProperties>`);
      }
      // A Character paragraph must stay on one line — a break there would
      // read as a second, phantom speaker. Collapse rather than encode.
      const collapseBreaks = fdxType === 'Character';
      // A block flagged for an edit with no text of its own (a deletion, an
      // element change) puts its revision on its first run.
      let blockRevision = typeof node.attrs?.revised === 'string' && node.attrs.revised ? node.attrs.revised : undefined;
      for (const child of node.content) {
        if (child.type === 'hardBreak') {
          if (!collapseBreaks) {
            // A standalone Text run holding just the break, so the encoding
            // is unambiguous and the neighbouring runs keep their own styling.
            lines.push(`${indent}  <Text>&#10;</Text>`);
          } else if (lines[lines.length - 1]?.includes('<Text')) {
            lines.push(`${indent}  <Text> </Text>`);
          }
        } else if (child.type === 'text' && child.text) {
          const ta = getTextAttributes(child.marks as MarkInfo[] | undefined, blockRevision);
          blockRevision = undefined;
          lines.push(`${indent}  <Text${ta}>${esc(child.text)}</Text>`);
        }
      }
      lines.push(`${indent}</Paragraph>`);
    } else if (noteTexts.length > 0) {
      lines.push(`${indent}<Paragraph ${attrStr}>`);
      for (const text of noteTexts) {
        lines.push(`${indent}  <ScriptNote>`);
        lines.push(`${indent}    <Paragraph><Text>${esc(text)}</Text></Paragraph>`);
        lines.push(`${indent}  </ScriptNote>`);
      }
      lines.push(`${indent}  <Text></Text>`);
      lines.push(`${indent}</Paragraph>`);
    } else {
      lines.push(`${indent}<Paragraph ${attrStr}><Text></Text></Paragraph>`);
    }
  };

  // The last block that will actually be written out, so the general notes have
  // something real to hang from.
  const lastBodyIndex = doc.content
    ? doc.content.reduce((last, node, idx) => (
      isNonPrintingType(node.type) || node.type === 'screenplayImage' || node.type === 'titlePage'
        ? last : idx
    ), -1)
    : -1;

  // A Note has no paragraph of its own in Final Draft that stays off the page,
  // so when the writer wants them in the file each goes in as a script note on
  // the line above it, or the first line of the script when nothing is above. A
  // Section only names what follows it and is left out.
  const notesWanted = resolveFootnotes(pageLayout).nonPrintingInFdx;
  const noteBlocks = new Map<number, string[]>();
  const carriesNotes = (node: JSONContent) => !isNonPrintingType(node.type)
    && !['screenplayImage', 'titlePage', 'dualDialogue', 'avBlock'].includes(node.type ?? '');
  const looseNotes: string[] = [];
  let noteHolder = doc.content?.findIndex(carriesNotes) ?? -1;
  doc.content?.forEach((node, index) => {
    if (carriesNotes(node)) noteHolder = index;
    if (!notesWanted || node.type !== 'note') return;
    const text = jsonBlockText(node).trim();
    if (!text) return;
    if (noteHolder < 0) looseNotes.push(text);
    else noteBlocks.set(noteHolder, [...(noteBlocks.get(noteHolder) ?? []), text]);
  });

  if (doc.content) {
    for (let srcIndex = 0; srcIndex < doc.content.length; srcIndex++) {
      const node = doc.content[srcIndex];
      /** Citation text for the notes anchored in this block, if any. */
      const noteTexts = (plan?.refsByNode.get(srcIndex) ?? [])
        .map((ref) => plan!.entryById.get(ref.noteId))
        .filter((e): e is NonNullable<typeof e> => !!e)
        .map((e) => `${e.entryLabel}. ${e.blocks.map(noteBlockText).filter(Boolean).join(' ')}`.trim());
      // General notes belong to the file, not to any line of it, and Final Draft
      // has nowhere to put such a thing. Rather than drop them, they ride on the
      // last paragraph of the script — which is as near to "the end" as the
      // format allows.
      if (plan && srcIndex === lastBodyIndex) {
        for (const e of plan.generalEntries) {
          const body = e.blocks.map(noteBlockText).filter(Boolean).join(' ');
          noteTexts.push(`${e.entryLabel}. ${e.title ? `${e.title} — ` : ''}${body}`.trim());
        }
      }
      noteTexts.push(...(noteBlocks.get(srcIndex) ?? []));
      // FDX has no representation for inserted images — skip them.
      // A Paragraph of any type prints, so Sections and Notes are not written as
      // one: notes are on the lines that carry them (noteBlocks above).
      if (isNonPrintingType(node.type)) continue;
      if (node.type === 'screenplayImage') continue;
      // The title page has already been written to <TitlePage><Content>, which
      // is where Final Draft looks for it. Emitting these here as well put the
      // title, credit and copyright at the top of the script body — reopening
      // the exported file showed the title page on script page 1, which is the
      // very thing issue #52 is about.
      if (node.type === 'titlePage') continue;
      if (node.type === 'dualDialogue') {
        // Wrap in DualDialogue element — flatten columns into paragraphs
        lines.push('    <DualDialogue>');
        if (node.content) {
          for (const col of node.content) {
            if (col.type === 'dualDialogueColumn' && col.content) {
              for (const child of col.content) {
                emitParagraph(child, '      ');
              }
            }
          }
        }
        lines.push('    </DualDialogue>');
      } else if (node.type === 'avBlock') {
        // AV block: emit each row as a pair of General paragraphs with custom attrs.
        // FDX-aware OpenDraft instances re-import this back into avBlock; Final Draft
        // sees a flat sequence of General paragraphs (acceptable degradation).
        if (node.content) {
          let rowIdx = 0;
          for (const row of node.content) {
            if (row.type !== 'avRow' || !row.content) continue;
            const rowId = `r${rowIdx++}`;
            for (const cell of row.content) {
              if (cell.type !== 'avCell' || !cell.content) continue;
              const side = (cell.attrs as { side?: string } | undefined)?.side || 'video';
              for (const para of cell.content) {
                // Hard breaks come through as newlines, which esc() encodes as
                // &#10; — the same in-paragraph break encoding used above.
                const text = jsonBlockText(para);
                // A cell holds ordinary screenplay elements too, when the
                // active template allows it. Those have a real FDX type, so
                // they get it: Final Draft then shows a Character as a
                // Character instead of one more line of General. The four AV
                // paragraph types have no FDX equivalent and stay General,
                // which is what this export has always degraded them to.
                const fdxType = resolveFdxExportType(para, isDefined);
                const cellBookmark = bookmarkOf(para);
                const bookmarkAttr = cellBookmark ? ` Bookmark="${esc(cellBookmark)}"` : '';
                lines.push(`    <Paragraph Type="${esc(fdxType)}"${bookmarkAttr} data-av-side="${esc(side)}" data-av-row-id="${esc(rowId)}" data-av-style="${esc(para.type || 'avPara')}"><Text>${esc(text)}</Text></Paragraph>`);
              }
            }
          }
        }
      } else {
        emitParagraph(node, '    ', noteTexts);
      }
    }
    if (looseNotes.length) emitParagraph({ type: 'action' }, '    ', looseNotes);
  }

  lines.push('  </Content>');

  // CastList (Final Draft character descriptions)
  if (characterProfiles && characterProfiles.length > 0) {
    lines.push('');
    lines.push('  <CastList>');
    for (const p of characterProfiles) {
      const plainDesc = stripHtml(p.description);
      if (plainDesc) {
        lines.push(`    <CastMember>`);
        lines.push(`      <Name>${esc(p.name)}</Name>`);
        lines.push(`      <Description>${esc(plainDesc)}</Description>`);
        lines.push(`    </CastMember>`);
      }
    }
    lines.push('  </CastList>');

    // CharacterHighlighting
    lines.push('');
    lines.push('  <CharacterHighlighting>');
    for (const p of characterProfiles) {
      if (p.color) {
        lines.push(`    <Character Name="${esc(p.name)}" Color="${esc(p.color)}" Highlighted="${p.highlighted ? 'Yes' : 'No'}"/>`);
      }
    }
    lines.push('  </CharacterHighlighting>');
  }

  // TagData (production breakdown tags)
  if (tagCategories && tags && tags.length > 0) {
    const usedCatIds = new Set(tags.map((t) => t.categoryId));
    const usedCats = tagCategories.filter((c) => usedCatIds.has(c.id));

    lines.push('');
    lines.push('  <TagData>');
    lines.push('    <TagCategories>');
    for (const cat of usedCats) {
      lines.push(`      <TagCategory CatId="${esc(cat.id)}" Name="${esc(cat.name)}" Color="${esc(cat.color)}"/>`);
    }
    lines.push('    </TagCategories>');
    lines.push('    <TagItems>');
    for (const tag of tags) {
      lines.push(`      <TagItem TagId="${esc(tag.id)}" CatId="${esc(tag.categoryId)}" Label="${esc(tag.name || tag.text)}"/>`);
    }
    lines.push('    </TagItems>');
    lines.push('  </TagData>');
  }

  // DisplayBoards — Beat Board canvas metadata
  if (beats && beats.length > 0) {
    lines.push('');
    lines.push('  <DisplayBoards>');
    lines.push('    <DisplayBoard Height="55" ScrollOrigin="0,0" Type="StoryMap" Width="2032" ZoomLevel="100.000"/>');
    lines.push('    <DisplayBoard Height="10000" ScrollOrigin="0,0" Type="Beat" Width="24000" ZoomLevel="100.000"/>');
    lines.push('  </DisplayBoards>');
  }

  lines.push(...buildRevisions(doc, revisions));

  lines.push(...pluginDataFdxLines(options.pluginData));
  lines.push(...documentInfoFdxLines(options.language !== undefined ? options.language : writerLanguage(sourceDoc)));

  lines.push('</FinalDraft>');

  return lines.join('\n');
}

/** What to tell the writer when an .fdx leaves out this script's Note lines, or null when it leaves out none. */
export function notesLeftOutOfFdx(doc: JSONContent | Record<string, unknown>, pageLayout?: PageLayout): string | null {
  if (resolveFootnotes(pageLayout).nonPrintingInFdx) return null;
  if (!(doc as JSONContent).content?.some((node) => node.type === 'note' && jsonBlockText(node).trim())) return null;
  return t('format:footnote.nonPrintingLeftOut', {
    element: t('editor:elements.note'), menu: t('menu:format.footnotesEndnotes').replace(/…$/, ''),
  });
}

/** Resolves to false when the writer cancelled the save. */
export async function downloadFDX(doc: JSONContent, title: string = 'Untitled', characterProfiles?: CharacterProfile[], tagCategories?: TagCategory[], tags?: TagItem[], beats?: BeatInfo[], beatColumns?: BeatColumn[], pageLayout?: PageLayout, documentFont?: FDXDocumentFont, footnotes?: FootnotePlan | null, revisions?: FDXRevisionState, options: FDXExportOptions = {}): Promise<boolean> {
  const xml = exportFDX(doc, title, characterProfiles, tagCategories, tags, beats, beatColumns, pageLayout, documentFont, footnotes, revisions, options);
  const filename = `${sanitizeExportFilename(title)}.fdx`;
  const { saveFile } = await import('./fileOps');
  return saveFile(xml, filename, [{ name: 'Final Draft', extensions: ['fdx'] }]);
}
