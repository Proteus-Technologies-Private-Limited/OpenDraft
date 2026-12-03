/**
 * A WriterDuet script's formatting (as a .wdt template carries it) read as
 * OpenDraft element rules. Pixels are CSS pixels, 96 an inch; WriterDuet
 * measures each element's indents from the page margins.
 */
import { describe, it, expect } from 'vitest';
import { writerDuetFormat } from './writerDuetFormat';

const FORMATTING = {
  margins: { pages: { pageMargins: { left: 144, right: 96, top: 96, bottom: 72 } } },
  postv4: {
    margins: {
      columns: {
        column: { '0': { types: { Character: { left: 192, right: 24 }, Slugline: { left: 0 }, Ward: { left: 48, right: 48 } } } },
      },
    },
  },
  types: {
    Slugline: { caps: 2, bold: true, color: '#f9f7f7', highlightColor: '#003163', page_break: true },
    Action: { caps: false, double_space: 2, color: '#000000' },
    Shot: { 'font-family': 'Courier Prime' },
    Ward: { italic: true, caps: true },
  },
  alignment: { types: { Transition: 'right', Hologram: 'center' } },
  lines_before: { types: { Slugline: 2, EditDialogContent: 0 } },
  custom_line_types: {
    list: {
      Ward: { name: 'Ward', behaves_like: 'Action', enter: 'Action', tab: 'Ward' },
      Gone: { name: 'Gone', behaves_like: 'Action', removed: true },
      Picture: { name: 'Image', behaves_like: 'Action', typeId: 'image' },
    },
  },
};

describe('writerDuetFormat', () => {
  const format = writerDuetFormat(FORMATTING);

  it('reads the page margins: inches across, points down', () => {
    expect(format.pageLayout).toEqual({ leftMargin: 1.5, rightMargin: 1, topMargin: 72, bottomMargin: 54 });
  });

  it('measures indents from the page edge, as OpenDraft does', () => {
    // 144 + 192 px from the left edge; 8.5in less (96 + 24) px from the right.
    expect(format.rules.character).toMatchObject({ leftIndent: 3.5, rightIndent: 7.25 });
    expect(format.rules.sceneHeading.leftIndent).toBe(1.5);
  });

  it('reads each element’s style, spacing and alignment', () => {
    expect(format.rules.sceneHeading).toMatchObject({
      textTransform: 'uppercase',
      bold: true,
      textColor: '#f9f7f7',
      backgroundColor: '#003163',
      marginTop: 24,
    });
    expect(format.rules.action).toMatchObject({ textTransform: 'none' });
    expect(format.rules.action.textColor).toBeUndefined();
    expect(format.rules.shot.fontFamily).toBe('Courier Prime');
    expect(format.rules.transition.textAlign).toBe('right');
    expect(format.rules.dialogue.marginTop).toBe(0);
    expect(format.forceBreakBefore).toEqual(['sceneHeading']);
    expect(format.lineHeightMultiplier).toEqual({ action: 2 });
  });

  it('leaves out types OpenDraft has no element for', () => {
    expect(Object.keys(format.rules)).not.toContain('Hologram');
  });

  it('keeps the writer’s own elements whole, on the element they behave like', () => {
    expect(Object.keys(format.customRules)).toEqual(['Ward']);
    expect(format.customRules.Ward).toMatchObject({
      id: 'Ward',
      label: 'Ward',
      isBuiltIn: false,
      enabled: true,
      italic: true,
      textTransform: 'uppercase',
      leftIndent: 2,
      rightIndent: 7,
      nextOnEnter: 'action',
      nextOnTab: 'Ward',
    });
  });

  it('reads nothing from a file without formatting', () => {
    expect(writerDuetFormat(undefined)).toEqual({
      rules: {},
      customRules: {},
      pageLayout: {},
      forceBreakBefore: [],
      lineHeightMultiplier: {},
    });
  });
});
