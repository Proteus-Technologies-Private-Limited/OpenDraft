/**
 * How each element prints: its case, weight, slant, underline and alignment,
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
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: 'left' | 'center' | 'right' | 'justify';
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
    bold: BOLD.has(elementId),
    italic: ITALIC.has(elementId),
    underline: UNDERLINE.has(elementId),
    align: CENTERED.has(elementId) ? 'center' : RIGHT.has(elementId) ? 'right' : 'left',
  };
}

/** Each element's print style, by element id, from these rules. */
export function printStyleResolver(template: Pick<FormattingTemplate, 'rules'> | null | undefined): (elementId: string) => PrintStyle {
  const cache = new Map<string, PrintStyle>();
  return (elementId) => {
    let style = cache.get(elementId);
    if (!style) {
      const rule = template?.rules && Object.hasOwn(template.rules, elementId) ? template.rules[elementId] : null;
      style = rule
        ? { uppercase: rule.textTransform === 'uppercase', bold: !!rule.bold, italic: !!rule.italic, underline: !!rule.underline, align: rule.textAlign ?? 'left' }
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
