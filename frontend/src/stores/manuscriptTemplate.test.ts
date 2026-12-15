/**
 * The Manuscript format (stores/templates/manuscriptTemplate) and the
 * first-line indent it brings (utils/firstLineIndent): measured by the page
 * breaks, drawn on screen and carried by the template snapshot.
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { SYSTEM_TEMPLATES, SYSTEM_TEMPLATE_LIST, findTemplate } from './formattingTemplateStore';
import { MANUSCRIPT_TEMPLATE, MANUSCRIPT_ID, MANUSCRIPT_SCENE_BREAK, SHORT_STORY_TEMPLATE, SHORT_STORY_ID } from './templates/manuscriptTemplate';
import { AV_BLOCK_RULE_ID } from './formattingTypes';
import { DEFAULT_PAGE_LAYOUT } from './editorStore';
import { computeBreaks, buildTemplateHints } from '../editor/pagination';
import { firstLineColumns, withFirstLineIndent } from '../utils/firstLineIndent';
import { generateFirstLineIndentCss } from '../utils/templateCss';
import { parseTemplateSnapshot } from '../utils/templateSnapshot';
import { block, doc, pmDoc, testSchema } from '../test/screenplaySchema';

describe('Manuscript format', () => {
  it('is offered in the format picker', () => {
    expect(SYSTEM_TEMPLATES[MANUSCRIPT_ID]).toBe(MANUSCRIPT_TEMPLATE);
    expect(SYSTEM_TEMPLATE_LIST).toContain(MANUSCRIPT_TEMPLATE);
    expect(findTemplate(MANUSCRIPT_ID)).toBe(MANUSCRIPT_TEMPLATE);
  });

  it('asks for a word count on the title page and sets every element in Times New Roman', () => {
    expect(MANUSCRIPT_TEMPLATE.titlePageFields).toContain('tpWordCount');
    for (const r of Object.values(MANUSCRIPT_TEMPLATE.rules)) {
      if (r.enabled && r.id !== AV_BLOCK_RULE_ID) expect(r.fontFamily, r.id).toBe('Times New Roman');
    }
  });

  it('has a short story variant: the same page, a Shunn title page and a surname / title / page head', () => {
    expect(SYSTEM_TEMPLATES[SHORT_STORY_ID]).toBe(SHORT_STORY_TEMPLATE);
    expect(SYSTEM_TEMPLATE_LIST).toContain(SHORT_STORY_TEMPLATE);
    expect(SHORT_STORY_TEMPLATE.rules).toBe(MANUSCRIPT_TEMPLATE.rules);
    expect(SHORT_STORY_TEMPLATE.titlePageLayout).toBe('shortStory');
    expect(SHORT_STORY_TEMPLATE.pageLayout?.headerContent?.right).toBe('Surname / {title} / {page}');
  });

  it('writes chapter → paragraphs, and every Enter and Tab lands on an element it offers', () => {
    const { rules } = MANUSCRIPT_TEMPLATE;
    for (const r of Object.values(rules)) {
      if (!r.enabled || r.id === AV_BLOCK_RULE_ID) continue;
      expect(rules[r.nextOnEnter]?.enabled, `${r.id} → Enter → ${r.nextOnEnter}`).toBe(true);
      if (r.nextOnTab) expect(rules[r.nextOnTab]?.enabled, `${r.id} → Tab → ${r.nextOnTab}`).toBe(true);
    }
    expect(rules.sceneHeading.nextOnEnter).toBe('action');
    expect(rules.action.nextOnEnter).toBe('action');
    expect(rules[MANUSCRIPT_SCENE_BREAK].enabled).toBe(true);
    for (const id of ['character', 'dialogue', 'parenthetical', 'transition', 'shot']) expect(rules[id].enabled, id).toBe(false);
  });

  it('is double-spaced, starts chapters and parts on a new page, and indents paragraphs', () => {
    expect(MANUSCRIPT_TEMPLATE.lineSpacing).toBe(2);
    expect(MANUSCRIPT_TEMPLATE.forceBreakBefore).toEqual(['sceneHeading', 'newAct']);
    expect(MANUSCRIPT_TEMPLATE.firstLineIndent).toEqual({ action: 0.5 });
  });

  it('starts a new script that is valid for the editor', () => {
    const json: JSONContent = { type: 'doc', content: MANUSCRIPT_TEMPLATE.starterDocument as JSONContent[] };
    expect(() => testSchema.nodeFromJSON(json).check()).not.toThrow();
  });
});

describe('First-line indent', () => {
  const indent = { firstLineIndent: { action: 0.5 } };

  it('is half an inch of grid columns, scaled with the font', () => {
    expect(firstLineColumns(indent, 'action')).toBe(5);
    expect(firstLineColumns(indent, 'general')).toBe(0);
    expect(firstLineColumns(indent, 'action', 0.5)).toBe(10);
    expect(withFirstLineIndent('Text', 2)).toBe('  Text');
    expect(withFirstLineIndent('Text', 0)).toBe('Text');
  });

  it('is measured by the page breaks: a full line that no longer fits wraps', () => {
    // 60 characters fill an Action line without the indent and overflow it with one.
    const line = 'word '.repeat(12).trim().padEnd(60, 'x');
    const body = doc(...Array.from({ length: 60 }, () => block('action', line)));
    const plain = computeBreaks(pmDoc(body), DEFAULT_PAGE_LAYOUT).pageCount;
    const indented = computeBreaks(pmDoc(body), DEFAULT_PAGE_LAYOUT, buildTemplateHints(indent)).pageCount;
    expect(indented).toBeGreaterThan(plain);
  });

  it('splits a paragraph across pages at a point inside its own text', () => {
    const long = 'The lamp had burned every night for twenty years without fail. '.repeat(120);
    const state = computeBreaks(pmDoc(doc(block('action', long))), DEFAULT_PAGE_LAYOUT, buildTemplateHints(indent));
    expect(state.pageCount).toBeGreaterThan(1);
    const splits = state.breaks.filter((b) => b.contentOffset !== undefined);
    expect(splits.length).toBeGreaterThan(0);
    // The page turns between two words: the indent is not counted as text.
    for (const b of splits) {
      expect(b.contentOffset!).toBeGreaterThan(0);
      expect(b.contentOffset!).toBeLessThan(long.length);
      expect(long[b.contentOffset! - 1]).toBe(' ');
      expect(long[b.contentOffset!]).not.toBe(' ');
    }
  });

  it('is drawn on screen for the indented elements only', () => {
    const css = generateFirstLineIndentCss(MANUSCRIPT_TEMPLATE, DEFAULT_PAGE_LAYOUT);
    expect(css).toContain('.screenplay-element.action');
    expect(css).toContain('text-indent');
    expect(css.split('\n')).toHaveLength(1);
    expect(generateFirstLineIndentCss({ ...MANUSCRIPT_TEMPLATE, firstLineIndent: undefined }, DEFAULT_PAGE_LAYOUT)).toBe('');
  });

  it('travels in a template snapshot, and a malformed one is refused', () => {
    const snapshot = { ...MANUSCRIPT_TEMPLATE, id: 'mine', category: 'user' };
    expect(parseTemplateSnapshot(snapshot, 'mine')?.firstLineIndent).toEqual({ action: 0.5 });
    expect(parseTemplateSnapshot({ ...snapshot, firstLineIndent: { action: -1 } }, 'mine')).toBeNull();
    expect(parseTemplateSnapshot({ ...snapshot, firstLineIndent: { action: 'half' } }, 'mine')).toBeNull();
  });
});
