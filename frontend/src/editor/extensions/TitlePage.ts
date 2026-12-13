import { Node, mergeAttributes } from '@tiptap/core';
import { titlePageAlignment, titlePageStyleField, titlePageTextSize } from '../../utils/customTitlePage';

export interface TitlePageAttrs {
  field: string;
  // Structured title page metadata
  tpTitle: string;
  /** A play's genre line under the title — "A Comedy in Two Acts". */
  tpGenre?: string;
  /** The label line above the author — Fountain's `Credit:`. Blank = "Written by". */
  tpCredit: string;
  tpWrittenBy: string;
  tpBasedOn: string;
  tpDraft: string;
  tpDraftDate: string;
  tpContact: string;
  tpCopyright: string;
  tpWgaRegistration: string;
  tpNotes: string;
  /** Title font size in points (default 12). */
  tpTitleFontSize: number;
}

export const TitlePage = Node.create({
  name: 'titlePage',
  group: 'block',
  content: 'inline*',
  defining: true,

  addAttributes() {
    return {
      field: { default: 'title' },
      tpCustom: { default: false },
      tpAlign: { default: null },
      // Structured fields (stored on the title node with field='title')
      tpTitle: { default: '' },
      tpGenre: { default: '' },
      tpCredit: { default: '' },
      tpWrittenBy: { default: '' },
      tpBasedOn: { default: '' },
      tpDraft: { default: '' },
      tpDraftDate: { default: '' },
      tpContact: { default: '' },
      tpCopyright: { default: '' },
      tpWgaRegistration: { default: '' },
      tpNotes: { default: '' },
      tpTitleFontSize: { default: 12 },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="title-page"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const field = node.attrs.field || 'title';
    const size = Number(node.attrs.tpTitleFontSize) || 12;
    const attrs: Record<string, string> = {
      'data-type': 'title-page',
      class: `screenplay-element title-page title-page-${titlePageStyleField(field)}`,
      'data-field': field,
    };
    // Apply a custom title font size (default 12pt is left to CSS).
    if (field === 'title' && size !== 12) attrs.style = `font-size: ${size}pt`;
    // A standard block whose layout sets its own side (a play's copyright, bottom left).
    if (node.attrs.tpAlign && !node.attrs.tpCustom) {
      attrs.style = `${attrs.style ? `${attrs.style}; ` : ''}text-align: ${titlePageAlignment(field, node.attrs.tpAlign)}`;
    }
    if (node.attrs.tpCustom) {
      const fontPt = titlePageTextSize(field, size);
      attrs.style = `text-align: ${titlePageAlignment(field, node.attrs.tpAlign)}; font-size: ${fontPt}pt; line-height: ${fontPt}pt`;
    }
    return ['div', mergeAttributes(HTMLAttributes, attrs), 0];
  },
});
