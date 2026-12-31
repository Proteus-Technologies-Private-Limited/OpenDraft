/**
 * Type definitions for the formatting template system.
 */

import type { PageLayout } from './editorStore';



/**
 * Where an element may be used inside an AV two-column body.
 *
 * The schema accepts every screenplay element in either cell — see
 * `AV_CELL_ELEMENT_IDS` in editor/extensions/AvBlock.ts — so this is a
 * *template* decision, not a structural one: it says which elements the
 * writer is OFFERED in a cell, and on which side.
 *
 * Splitting by side is how the two-column format is actually written, and how
 * WriterDuet's A/V template works: shots and staging go in the visual column,
 * the people talking go in the audio column. A template that wants neither
 * distinction uses 'both'.
 *
 * 'none' is the default, and is what every element in a plain screenplay
 * template has: an AV body inserted into a screenplay falls back to the four
 * built-in AV paragraph types, exactly as before this field existed.
 */
export type AvCellPlacement = 'none' | 'video' | 'audio' | 'both';

/**
 * The pseudo-element id for "a two-column AV body".
 *
 * It carries a rule like any other element so a template — and the Template
 * Editor's enable checkbox — decides whether the element menu offers it. It is
 * NOT a paragraph type: picking it inserts an `avBlock`, and its typography
 * fields are ignored (an AV body is a table; its cells carry the formatting).
 */
export const AV_BLOCK_RULE_ID = 'avBlock';

/**
 * The template element for a text message shown on screen or on the page.
 * A `customElement` in the document, so a version of the app that has never
 * heard of it still opens the script and keeps the text.
 */
export const TEXT_MESSAGE_ID = 'textMessage';
/** The stored (English) label its rules and documents carry; shown translated. */
export const TEXT_MESSAGE_LABEL = 'Text Message'; // i18n-ignore: stored label, matched not shown

/**
 * The branching elements of an interactive script (utils/branches): what the
 * player can choose, an unasked jump to another scene, and a way it can end.
 * `customElement`s too, for the same reason.
 */
export const CHOICE_ID = 'choice';
export const CHOICE_LABEL = 'Choice'; // i18n-ignore: stored label, matched not shown
export const GO_TO_ID = 'goTo';
export const GO_TO_LABEL = 'Go To'; // i18n-ignore: stored label, matched not shown
export const ENDING_ID = 'ending';
export const ENDING_LABEL = 'Ending'; // i18n-ignore: stored label, matched not shown

/** The elements OpenDraft's own formats add to the standard ones, with the name each has in a file. */
export const FORMAT_ELEMENT_LABELS: Readonly<Record<string, string>> = {
  [TEXT_MESSAGE_ID]: TEXT_MESSAGE_LABEL,
  [CHOICE_ID]: CHOICE_LABEL,
  [GO_TO_ID]: GO_TO_LABEL,
  [ENDING_ID]: ENDING_LABEL,
};

/** Formatting rules for a single element type within a template. */
export interface FormattingElementRule {
  /** For built-in: same as ElementType key; for custom: UUID */
  id: string;
  /** Display name shown in pickers and template editor */
  label: string;
  /** True for the 13 standard screenplay element types */
  isBuiltIn: boolean;
  /** Whether this element is available in the template */
  enabled: boolean;

  // ── Font ──
  fontFamily: string | null;  // font name or null = use default
  fontSize: number | null;    // points or null = use default (12pt)

  // ── Text style ──
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  textTransform: 'uppercase' | 'lowercase' | 'none';
  textColor: string | null;       // hex color or null = inherit
  backgroundColor: string | null; // hex color or null = transparent

  // ── Layout ──
  textAlign: 'left' | 'center' | 'right' | 'justify';
  marginTop: number;   // points
  leftIndent: number;  // inches (absolute from page left edge)
  rightIndent: number; // inches (absolute from page left edge)

  // ── Element flow ──
  nextOnEnter: string;      // element id to switch to on Enter
  nextOnTab: string | null; // element id to switch to on Tab, or null

  // ── Placeholder ──
  placeholder: string;

  // ── Format override ──
  /** When true (default), users can override non-template formatting in enforce mode.
   *  When false, ALL formatting is locked for this element type in enforce mode. */
  allowFormatOverride: boolean;

  // ── AV two-column body ──
  /** Which AV cell (if any) offers this element. Absent is read as 'none'. */
  avCell?: AvCellPlacement;

  // ── Element numbering ──
  /** Running numbers printed beside this element (utils/elementNumbers.ts).
   *  Absent — every template saved before numbering existed — is not numbered. */
  numbering?: ElementNumbering;

  // ── Speech beside the name ──
  /** Character only: the speech starts on the name's own line, in its own
   *  column to the right — the Malayalam two-column layout (utils/speechBeside).
   *  Also makes the template's indents drive pagination and exports. Absent: off. */
  speechBeside?: boolean;
}

/**
 * Running numbers on an element other than the scene heading: every line of
 * dialogue in a podcast, every SFX cue, every shot.
 *
 * Each numbered element keeps its own count. `resetOn` names the elements that
 * start it again — a Scene Heading, a New Act, a custom element — and only
 * elements: a page break falls in different places on screen, in the PDF and
 * in Word, so a count reset by one would number the same line differently in
 * each.
 */
export interface ElementNumbering {
  enabled: boolean;
  /** Element ids (custom ones included) that restart the count. Empty: it never restarts. */
  resetOn: string[];
  /** Printed before the number: "SFX " gives "SFX 4". */
  prefix?: string;
  /** The first number after a restart. Default 1. */
  startAt?: number;
  /** 'scene' prefixes the scene's number: 12.3. Falls back to plain where there is none.
   *  'words' spells the number out in capitals — PAGE ONE, PAGE TWENTY-TWO — as
   *  comic scripts head their pages; digits again past 999. */
  style?: 'plain' | 'scene' | 'words';
  /** Where the number goes. 'margin' (the default, and what absent means) hangs it
   *  in the left margin beside the element. 'inline' makes it the start of the
   *  line itself — a comic script's PAGE ONE, PANEL 3 — and, because such a
   *  heading is often nothing but its number, counts the element even while it
   *  has no text. */
  placement?: 'margin' | 'inline';
  /** Another numbered element whose count this one shares: a Caption counting
   *  with Dialogue letters captions and balloons 1, 2, 3 in one run down a comic
   *  page. That element's `resetOn` and `startAt` then govern the count; this
   *  one's own prefix and style still apply. Ignored when the element named is
   *  not numbered itself, or itself counts with another. */
  countWith?: string;
}

export interface PageRange {
  minPages: number;
  maxPages: number;
  /** Whether Script Health checks it (utils/lengthTarget). Off unless the writer turns it on. */
  enabled?: boolean;
  /** The wider range contests and fellowships still accept, around the target. A script
   *  outside the target but inside this range gets the lighter warning. Both or neither. */
  looseMinPages?: number;
  looseMaxPages?: number;
}

/**
 * How a title page arranges its fields. 'standard' is the screenplay cover:
 * the title a third down, everything else in a block at the foot. 'shortStory'
 * is the standard short story manuscript (Shunn): name and contact at the top
 * left, the word count at the top right, then the title.
 */
/** 'play': title, genre and byline centred halfway down, copyright at the bottom left, as play publishers ask. */
export type TitlePageLayout = 'standard' | 'shortStory' | 'play';

/** Template category: system templates are read-only, user templates are editable. */
export type TemplateCategory = 'system' | 'user';

/** A starter document node — minimal Tiptap-style JSON used to seed new scripts.
 *  Only the fields needed to insert plain blocks; full ProseMirror JSON is also accepted. */
export interface StarterNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: Array<StarterNode | { type: 'text'; text: string }>;
}

/** A complete formatting template. */
export interface FormattingTemplate {
  id: string;
  name: string;
  description: string;
  /** 'enforce' = formatting locked; 'override' = user can change per-instance */
  mode: 'enforce' | 'override';
  /** 'system' = read-only standard template; 'user' = editable custom template */
  category: TemplateCategory;
  /** Formatting rules keyed by element id */
  rules: Record<string, FormattingElementRule>;
  createdAt: string;
  updatedAt: string;

  // ── Optional script-type extensions (added for multi-format support) ──

  /** Partial overrides for default page layout (page size, margins, header/footer). */
  pageLayout?: Partial<PageLayout>;
  /** Initial document content seeded when a new script is created with this template. */
  starterDocument?: StarterNode[];
  /** Pages-per-runtime metric for stats (60 = 1 min/page screenplay; 30 = 30 sec/page sitcom). */
  pageTimeSeconds?: number;
  /** The page range readers and contests expect for this format. Script Health checks it
   *  only once the writer switches it on (`enabled`); a built-in format's range is a starting value. */
  lengthTarget?: PageRange;
  /** Scripts in this format are episodes of a series: a project with one offers the
   *  Writers' Guide. On for the built-in TV formats; a writer's own is theirs to set. */
  forSeries?: boolean;
  /** Subset of title-page fields to display, in order. If unset, shows all default fields. */
  titlePageFields?: string[];
  /** Element ids that must start on a new page (e.g. sitcom: every sceneHeading). */
  forceBreakBefore?: string[];
  /** Per-element line-height multiplier (e.g. 2.0 for double-spaced sitcom dialogue). Keyed by element id.
   *  Drawn on screen, paginated, and exported — see utils/lineSpacing.ts. */
  lineHeightMultiplier?: Record<string, number>;
  /**
   * Script-wide line spacing, multiplying every element's own multiplier:
   * 1 = Standard (six lines to the inch), up to 2, in steps of 1/8. Absent
   * means Standard. See utils/lineSpacing.ts for why the steps are eighths.
   */
  lineSpacing?: number;
  /** Scenes are lettered A, B, C… instead of numbered, as multi-camera scripts are. */
  sceneLetters?: boolean;
  /** A new script in this format starts with its scene numbers showing. Absent: hidden, as a spec has them. */
  sceneNumbers?: boolean;
  /** Per-element first-line indent in inches (prose paragraphs). Keyed by element id.
   *  Measured, drawn and exported as the first line's indent — see utils/firstLineIndent.ts. */
  firstLineIndent?: Record<string, number>;
  /** How the Title Page dialog arranges the fields (utils/titlePageBlocks). Absent: 'standard'. */
  titlePageLayout?: TitlePageLayout;
  /** Optional human-readable category for grouping in the format picker (e.g. "TV", "Stage", "Audio"). */
  scriptTypeGroup?: string;
  /** Short tagline shown in the format-picker card. */
  scriptTypeTagline?: string;
}

/**
 * One-line explanations of the less obvious elements, shown as a tooltip on
 * desktop and on press-and-hold on touch.
 *
 * The wording comes from the user manual, which has always explained these —
 * it just never reached the place where the choice is actually made. A writer
 * had to discover by experiment what "General" was for (issue #77), and the
 * same is true of Shot, Cast List and Show/Episode.
 *
 * Only elements whose name does not explain them are listed; Action, Character
 * and Dialogue need no gloss.
 */
export const ELEMENT_DESCRIPTIONS: Record<string, string> = {
  general:
    'Full-width text with no screenplay formatting, and indentation you type is kept. '
    + 'For anything that does not fit another element — onscreen records, archival entries, notes.',
  shot: 'A specific camera shot or angle within the current scene.',
  lyrics: 'Sung dialogue. Set in italics and kept with the dialogue block.',
  castList: 'The list of characters appearing in a scene or episode.',
  showEpisode: 'The show or episode title, centred at the top of a television script.',
  newAct: 'Marks the start of an act. Television formats start a new page here.',
  endOfAct: 'Marks the end of an act.',
  parenthetical: 'A short direction to the actor, in brackets inside a dialogue block.',
  transition: 'How the film moves to the next scene — CUT TO:, DISSOLVE TO:.',
  sceneHeading: 'Where and when a scene takes place — INT./EXT., location, time of day.',
  section:
    'An outline heading, from Fountain\u2019s # Section. Structure only: it shows in the '
    + 'navigator but never on the printed page. Use New Act for an act break a reader should see.',
  note: 'An aside to yourself, kept in the file and left off the printed page.',
  [TEXT_MESSAGE_ID]:
    'A text or chat message the audience or reader sees. Start with the sender\u2019s name; Enter adds the next message.',
  [AV_BLOCK_RULE_ID]:
    'A two-column Audio/Video body — Video on the left, Audio on the right, one row per shot. '
    + 'Used for commercials, corporate video and documentary.',
};

/** The 13 built-in element type ids (matches ElementType union). */
export const BUILT_IN_ELEMENT_IDS: readonly string[] = [
  'sceneHeading',
  'action',
  'character',
  'dialogue',
  'parenthetical',
  'transition',
  'general',
  'shot',
  'newAct',
  'endOfAct',
  'lyrics',
  'showEpisode',
  'castList',
  'section',
  'note',
] as const;

/**
 * Map from built-in element id to the CSS class used in screenplay.css.
 * Custom elements use 'custom-element' with data-custom-type attribute.
 */
export const ELEMENT_CSS_CLASS: Record<string, string> = {
  sceneHeading: 'scene-heading',
  action: 'action',
  character: 'character',
  dialogue: 'dialogue',
  parenthetical: 'parenthetical',
  transition: 'transition',
  general: 'general',
  shot: 'shot',
  newAct: 'new-act',
  endOfAct: 'end-of-act',
  lyrics: 'lyrics',
  showEpisode: 'show-episode',
  castList: 'cast-list',
  section: 'section',
  note: 'note',
};

/** Sentinel ID for the industry standard template (never stored in DB). */
export const INDUSTRY_STANDARD_ID = '__industry_standard__';

/** Helper to create a default FormattingElementRule. */
export function createDefaultRule(
  id: string,
  label: string,
  isBuiltIn: boolean,
): FormattingElementRule {
  return {
    id,
    label,
    isBuiltIn,
    enabled: true,
    fontFamily: null,
    fontSize: null,
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
    textTransform: 'none',
    textColor: null,
    backgroundColor: null,
    textAlign: 'left',
    marginTop: 0,
    leftIndent: 1.50,
    rightIndent: 7.50,
    nextOnEnter: id,  // default: stay same type
    nextOnTab: null,
    placeholder: '',
    allowFormatOverride: true,
    avCell: 'none',
  };
}

// ── Title page elements ─────────────────────────────────────────────────────

/**
 * The title page's own elements, and why they are element types here at all.
 *
 * Final Draft does not give them any: inside a `.fdx` every title-page line is
 * `<Paragraph Type="General">`, positioned by alignment alone, which is why a
 * title page imported from one arrives as a run of General paragraphs. Fountain
 * goes the other way and names them — `Title:`, `Credit:`, `Author:`,
 * `Source:`, `Draft date:`, `Contact:`, `Copyright:`, `Notes:` — but only as
 * document metadata, with no formatting attached.
 *
 * OpenDraft already stores the semantic name on the node (`titlePage` with a
 * `field` attribute), so it has what Fountain has; what it lacked was any way
 * to say how each one should look. These ids give every field a template rule
 * of its own, so a writer can set the title in a display face at 24pt and leave
 * the contact block in Courier.
 *
 * The `titlePage:` prefix keeps them out of the element ids a document node can
 * take, so they can never be confused with a body element, and makes them easy
 * to keep out of the "change this paragraph to…" menus — a line of action is
 * not something you convert into a copyright notice.
 */
export const TITLE_PAGE_RULE_PREFIX = 'titlePage:';

/** Rule id for a title-page field, e.g. `title` → `titlePage:title`. */
export function titlePageRuleId(field: string): string {
  return `${TITLE_PAGE_RULE_PREFIX}${field}`;
}

/** The field name back out of a rule id, or null if it isn't one. */
export function titlePageFieldOf(ruleId: string): string | null {
  return ruleId.startsWith(TITLE_PAGE_RULE_PREFIX)
    ? ruleId.slice(TITLE_PAGE_RULE_PREFIX.length)
    : null;
}

export function isTitlePageRuleId(ruleId: string): boolean {
  return ruleId.startsWith(TITLE_PAGE_RULE_PREFIX);
}

/**
 * The fields a title page is built from, in the order they appear on the page.
 *
 * `date` carries the notes block — the name is what `buildTitlePageBlocks` has
 * always written, and renaming it would orphan every saved document, so the
 * label carries the truth instead.
 */
export const TITLE_PAGE_ELEMENTS: { field: string; label: string }[] = [
  { field: 'title', label: 'Title Page — Title' },
  { field: 'author', label: 'Title Page — Credit & Author' },
  { field: 'draft', label: 'Title Page — Draft & Date' },
  { field: 'contact', label: 'Title Page — Contact' },
  { field: 'copyright', label: 'Title Page — Copyright' },
  { field: 'date', label: 'Title Page — Notes' },
];
