/**
 * How each element prints: its face, case, weight, slant, underline and alignment,
 * from the formatting template's rules, as the editor's stylesheet draws them
 * (utils/templateCss). The PDF and Word exporters read them here so a script
 * prints the way it looks in whichever format it is in.
 *
 * Indents are not read here: pagination wraps every format on the standard
 * screenplay columns, and the exporters keep those so a page breaks where the
 * editor breaks it. None of these styles changes how a line wraps.
 */
import type { FormattingTemplate } from '../stores/formattingTypes';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';

export interface PrintStyle {
  uppercase: boolean;
  lowercase: boolean;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: 'left' | 'center' | 'right' | 'justify';
  /** The rule's typeface, drawn under any font the writer set on the text itself. Null: the document's. */
  fontFamily: string | null;
}

// For an element the template has no rule for: the screenplay styles the
// exporters always used.
const UPPERCASE = new Set(['sceneHeading', 'character', 'transition', 'shot', 'newAct', 'endOfAct', 'castList']);
const BOLD = new Set(['sceneHeading', 'newAct', 'endOfAct', 'showEpisode']);
const ITALIC = new Set(['lyrics']);
const UNDERLINE = new Set(['newAct']);
const CENTERED = new Set(['newAct', 'endOfAct', 'showEpisode']);
const RIGHT = new Set(['transition']);

function fallbackStyle(elementId: string): PrintStyle {
  return {
    uppercase: UPPERCASE.has(elementId),
    lowercase: false,
    bold: BOLD.has(elementId),
    italic: ITALIC.has(elementId),
    underline: UNDERLINE.has(elementId),
    align: CENTERED.has(elementId) ? 'center' : RIGHT.has(elementId) ? 'right' : 'left',
    fontFamily: null,
  };
}

export type PrintStyleOf = (elementId: string) => PrintStyle;

/**
 * Whether the format's element typefaces print. Only the prose formats
 * (Manuscript and Short Story, and copies of them) ask for one: a submission
 * is set in Times New Roman. Every other format prints in the document's font
 * as it always has, so a format that names a font for an element — every
 * Fade In import does — exports exactly as before.
 */
export function printsElementFonts(template: Partial<Pick<FormattingTemplate, 'id' | 'scriptTypeGroup'>> | null | undefined): boolean {
  if (!template) return false;
  return template.id === '__manuscript__' || template.id === '__short_story__' || template.scriptTypeGroup === 'Prose';
}

/**
 * Each element's print style, by element id, from these rules. A rule that is
 * turned off is not drawn by the editor's stylesheet either, so the element
 * prints with the screenplay style it shows on screen.
 */
export function printStyleResolver(
  template: (Pick<FormattingTemplate, 'rules'> & Partial<Pick<FormattingTemplate, 'id' | 'scriptTypeGroup'>>) | null | undefined,
): PrintStyleOf {
  const cache = new Map<string, PrintStyle>();
  const fonts = printsElementFonts(template);
  return (elementId) => {
    let style = cache.get(elementId);
    if (!style) {
      const rule = template?.rules && Object.hasOwn(template.rules, elementId) ? template.rules[elementId] : null;
      style = rule?.enabled
        ? { uppercase: rule.textTransform === 'uppercase', lowercase: rule.textTransform === 'lowercase', bold: !!rule.bold, italic: !!rule.italic, underline: !!rule.underline, align: rule.textAlign ?? 'left', fontFamily: (fonts && rule.fontFamily) || null }
        : fallbackStyle(elementId);
      cache.set(elementId, style);
    }
    return style;
  };
}

/** The open script's template, for an export that is not handed one. */
export function activeTemplate(): FormattingTemplate | null {
  try {
    return useFormattingTemplateStore.getState().getActiveTemplate();
  } catch (err) {
    console.warn('[printStyle] could not read the template, printing screenplay styles', err);
    return null;
  }
}
