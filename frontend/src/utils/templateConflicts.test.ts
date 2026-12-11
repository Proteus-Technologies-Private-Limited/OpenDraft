import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import { testExtensions } from '../test/screenplaySchema';
import { RevisionMark, RevisionTextStyle } from '../editor/extensions/RevisionMark';
import { InkAwareColor } from '../editor/extensions/InkAwareColor';
import { Authorship } from '../editor/extensions/Authorship';
import { FontSize } from '../editor/extensions/FontSize';
import { ScreenplayFontFamily } from '../editor/extensions/ScreenplayFontFamily';
import { clearLockedTextStyle } from './templateConflicts';
import type { LockedFormatting } from './effectiveFormatting';

const schema = getSchema([...testExtensions, RevisionTextStyle, InkAwareColor, RevisionMark, Authorship, FontSize, ScreenplayFontFamily]);

const locked = (patch: Partial<LockedFormatting>): LockedFormatting => ({
  bold: false, italic: false, underline: false, strikethrough: false, textAlign: false, textColor: false,
  backgroundColor: false, textTransform: false, fontFamily: false, fontSize: false, subscript: false, superscript: false,
  ...patch,
});

function styleAfter(attrs: Record<string, unknown>, lock: Partial<LockedFormatting>) {
  const state = EditorState.create({ schema, doc: schema.nodeFromJSON({ type: 'doc', content: [
    { type: 'action', content: [{ type: 'text', text: 'Words.', marks: [{ type: 'textStyle', attrs }] }] },
  ] }) });
  const tr = state.tr;
  clearLockedTextStyle(tr, schema.marks.textStyle, 1, tr.doc.content.size - 1, locked(lock));
  const mark = tr.doc.firstChild!.firstChild!.marks.find((m) => m.type.name === 'textStyle');
  return mark ? Object.fromEntries(Object.entries(mark.attrs).filter(([, v]) => v != null)) : null;
}

describe('clearing a locked font and size', () => {
  it('keeps the author, revision and colour', () => {
    expect(styleAfter({ fontFamily: 'Arial', fontSize: '14pt', author: 'Ana', revision: 'Blue', color: '#ff0000' }, { fontFamily: true, fontSize: true }))
      .toEqual({ author: 'Ana', revision: 'Blue', color: '#ff0000' });
  });

  it('clears only what is locked', () => {
    expect(styleAfter({ fontFamily: 'Arial', fontSize: '14pt' }, { fontSize: true })).toEqual({ fontFamily: 'Arial' });
  });

  it('removes a mark left holding nothing', () => {
    expect(styleAfter({ fontFamily: 'Arial' }, { fontFamily: true })).toBeNull();
  });
});
