/**
 * Passages in another language (WCAG 3.1.2).
 *
 * A dialogue, parenthetical or character line can already carry a `lang` of
 * its own (the toolbar's language picker, LanguageSelector.tsx). This adds:
 *  - a `lang` attribute on `textStyle`, for a few words inside any element —
 *    a line of French in the action, a Latin motto on a sign;
 *  - `setCharacterLanguage`, which gives every line a character speaks the
 *    line-level `lang`, so a character who speaks Spanish throughout needs
 *    marking once.
 *
 * The attribute rides on `textStyle`, like the revision colour, for the same
 * reason (editor/revisionMarks.ts): every released version knows `textStyle`
 * and simply drops an attribute it does not know, where a new mark type would
 * make an older version refuse the script.
 *
 * Screen readers switch voice on `lang`; spell check leaves marked text to a
 * dictionary of its language; Table Read picks a voice that speaks it; EPUB
 * keeps it on a `<span lang>`.
 */
import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';

export const LANG_ATTR = 'lang';

const RTL = new Set(['ar', 'he', 'fa', 'ur', 'yi', 'ps', 'sd', 'ug', 'dv', 'ckb']);

/** Writing direction of a language tag. */
export function languageDir(tag: string | null | undefined): 'ltr' | 'rtl' {
  return RTL.has(String(tag ?? '').split(/[-_]/)[0].toLowerCase()) ? 'rtl' : 'ltr';
}

/** A plausible BCP 47 tag, or null: "fr", "pt-BR", "zh-Hant". */
export function cleanLanguageTag(tag: unknown): string | null {
  if (typeof tag !== 'string') return null;
  const trimmed = tag.trim().replace(/_/g, '-');
  return /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(trimmed) ? trimmed : null;
}

/** Elements a character's language goes on. */
const SPOKEN = new Set(['dialogue', 'parenthetical', 'lyrics', 'character']);

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    language: {
      /** Mark the selected text as `tag`, or clear the marking with null. */
      setTextLanguage: (tag: string | null) => ReturnType;
      /** Give every line `name` speaks the language `tag`, or clear it with null. */
      setCharacterLanguage: (name: string, tag: string | null) => ReturnType;
    };
  }
}

/** The cue's name without extensions: "ANA (V.O.)" → "ANA". */
export function cueName(text: string): string {
  return text.replace(/\s*\(.*$/, '').replace(/\s*\^$/, '').trim().toUpperCase();
}

/**
 * Give every line `name` speaks the language `tag` (null clears it), on `tr`.
 * Dual dialogue columns are followed too. True when anything changed.
 */
export function markCharacterLanguage(tr: Transaction, doc: PMNode, name: string, tag: string | null): boolean {
  const clean = cleanLanguageTag(tag);
  const target = cueName(name);
  if (!target) return false;
  let changed = false;
  const visit = (container: PMNode, base: number) => {
    let speaker: string | null = null;
    container.forEach((node, offset) => {
      const pos = base + offset;
      const type = node.type.name;
      if (type === 'dualDialogue' || type === 'dualDialogueColumn') {
        visit(node, pos + 1);
        speaker = null;
        return;
      }
      if (type === 'character') speaker = cueName(node.textContent);
      else if (!SPOKEN.has(type)) speaker = null;
      if (speaker !== target || !SPOKEN.has(type) || !('lang' in (node.attrs ?? {}))) return;
      if ((node.attrs.lang ?? null) === clean) return;
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, lang: clean, dir: clean ? languageDir(clean) : null });
      changed = true;
    });
  };
  visit(doc, 0);
  return changed;
}

export const Language = Extension.create({
  name: 'language',

  addGlobalAttributes() {
    return [{
      types: ['textStyle'],
      attributes: {
        [LANG_ATTR]: {
          default: null,
          parseHTML: (el: HTMLElement) => cleanLanguageTag(el.getAttribute('lang')),
          renderHTML: (attrs: Record<string, unknown>) => {
            const tag = cleanLanguageTag(attrs[LANG_ATTR]);
            if (!tag) return {};
            return languageDir(tag) === 'rtl' ? { lang: tag, dir: 'rtl' } : { lang: tag };
          },
        },
      },
    }];
  },

  addCommands() {
    return {
      setTextLanguage: (tag) => ({ chain }) => {
        const clean = cleanLanguageTag(tag);
        return chain()
          .setMark('textStyle', { [LANG_ATTR]: clean })
          .removeEmptyTextStyle()
          .run();
      },
      setCharacterLanguage: (name, tag) => ({ tr, state, dispatch }) => {
        const changed = markCharacterLanguage(tr, state.doc, name, tag);
        if (changed && dispatch) dispatch(tr);
        return changed;
      },
    };
  },
});
