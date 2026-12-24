/**
 * Shared helpers for system script-type templates.
 */

import type { FormattingElementRule } from '../formattingTypes';
import {
  TITLE_PAGE_ELEMENTS, titlePageRuleId, AV_BLOCK_RULE_ID, TEXT_MESSAGE_ID, TEXT_MESSAGE_LABEL,
} from '../formattingTypes';

/** Build a rule from defaults + overrides — same shape as industryStandardTemplate.ts. */
export function rule(
  id: string,
  label: string,
  isBuiltIn: boolean,
  overrides: Partial<FormattingElementRule>,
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
    nextOnEnter: id,
    nextOnTab: null,
    placeholder: '',
    allowFormatOverride: true,
    avCell: 'none',
    ...overrides,
  };
}

/**
 * The "insert a two-column AV body" entry for a template's element list.
 *
 * Not a paragraph type: picking it in the element menu inserts an `avBlock`,
 * and its typography fields are never read — an AV body is a table, and the
 * formatting lives on the elements inside its cells. It carries a rule purely
 * so a template decides whether the menu offers it, which is the same
 * enable checkbox every other element already has.
 *
 * Every script type gets one, because every script type can legitimately want
 * a two-column section: a documentary feature, a music video inside a drama, a
 * commercial break in a corporate piece. `enabled` is what varies.
 */
export function avBlockRule(enabled = true): Record<string, FormattingElementRule> {
  return {
    [AV_BLOCK_RULE_ID]: {
      // `nextOnEnter` is never read for this rule — nothing "becomes" an AV
      // body — but `rule()` defaults it to the element's own id, and a rule
      // pointing at itself reads as a flow that loops. `action` is inert and
      // every format has one.
      ...rule(AV_BLOCK_RULE_ID, 'AV Columns (Two Column)', true, { nextOnEnter: 'action' }),
      enabled,
    },
  };
}

/**
 * A text message: one paragraph a message, the sender's name first
 * ("MAYA: Where are you?"), so an exchange reads down the page without a
 * character cue for words nobody says. Script and prose guides agree on
 * italics to set it apart from the action; scripts put it in the dialogue
 * column, prose insets it half an inch on both sides.
 *
 * Its column is honoured by pagination and the exports: see templateColumns
 * in utils/speechBeside.
 */
export function textMessageRule(
  layout: 'script' | 'prose' = 'script', enabled = true,
): Record<string, FormattingElementRule> {
  return {
    [TEXT_MESSAGE_ID]: {
      ...rule(TEXT_MESSAGE_ID, TEXT_MESSAGE_LABEL, false, {
        italic: true,
        ...(layout === 'prose'
          ? { leftIndent: 2.00, rightIndent: 7.00 }
          : { leftIndent: 2.50, rightIndent: 6.00, marginTop: 12 }),
        nextOnEnter: TEXT_MESSAGE_ID,
        nextOnTab: 'action',
        placeholder: 'NAME: Message...',
      }),
      enabled,
    },
  };
}

/** Mark a rule as disabled — used to remove an element from a script type. */
export function disabled(id: string, label: string): FormattingElementRule {
  return { ...rule(id, label, true, {}), enabled: false };
}

/**
 * Fountain's two non-printing structural elements, shared by every script type.
 *
 * They carry a formatting rule like any other element so the Template Editor,
 * the element picker and the Enter/Tab flow can see them — but the formatting
 * is screen-only. Nothing they say reaches the page: pagination and every
 * exporter skip them (see utils/nonPrinting.ts), which is the whole point of
 * a Section as against a New Act.
 *
 * `nextOnEnter: 'action'` because a section titles what follows it — the writer
 * types "# ACT ONE" and then starts writing the script, not another heading.
 */
export function outlineRules(): Record<string, FormattingElementRule> {
  return {
    section: rule('section', 'Section (Outline)', true, {
      bold: true,
      marginTop: 12,
      nextOnEnter: 'action',
      nextOnTab: 'action',
      placeholder: 'Section name (outline only)',
    }),
    note: rule('note', 'Note (Not printed)', true, {
      italic: true,
      marginTop: 12,
      nextOnEnter: 'action',
      nextOnTab: 'action',
      placeholder: 'Note (not printed)',
    }),
  };
}

/**
 * The default title-page rules, matching what screenplay.css has always drawn:
 * a bold uppercase centred title, a centred credit, the draft flush left, and
 * the contact and copyright blocks flush right.
 *
 * Indents span the full text column rather than the body's 1.5"–7.5", because
 * a title page is not laid out on the dialogue grid — a centred title needs the
 * whole width to centre within, and a right-aligned contact block needs to
 * reach the right margin.
 */
export function titlePageRules(): Record<string, FormattingElementRule> {
  const defaults: Record<string, Partial<FormattingElementRule>> = {
    title: { bold: true, textTransform: 'uppercase', textAlign: 'center' },
    author: { textAlign: 'center' },
    draft: { textAlign: 'left' },
    contact: { textAlign: 'right' },
    copyright: { textAlign: 'right' },
    date: { textAlign: 'center' },
  };
  const out: Record<string, FormattingElementRule> = {};
  for (const { field, label } of TITLE_PAGE_ELEMENTS) {
    const id = titlePageRuleId(field);
    out[id] = rule(id, label, true, {
      leftIndent: 1.0,
      rightIndent: 7.5,
      // Enter inside the title page keeps you in the same field; there is no
      // flow between them the way Character flows into Dialogue.
      nextOnEnter: id,
      ...defaults[field],
    });
  }
  return out;
}
