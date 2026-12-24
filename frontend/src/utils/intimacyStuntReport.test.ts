import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { BUILT_IN_REPORTS, reportToCsv, type ReportInput } from './scriptReports';
import { readIntimacyRequirements } from './intimacy';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { DEFAULT_TAG_CATEGORIES, useEditorStore, withBuiltInTagCategories, type TagCategory, type TagItem } from '../stores/editorStore';

const el = (type: string, text: string, tagIds: string[] = [], attrs?: Record<string, unknown>): JSONContent => ({
  type, ...(attrs ? { attrs } : {}),
  content: [{ type: 'text', text, marks: tagIds.map((tagId) => ({ type: 'productionTag', attrs: { tagId } })) }],
});
const tag = (id: string, categoryId: string, name: string, more: Partial<TagItem> = {}): TagItem => ({
  id, categoryId, name, text: name, notes: '', sceneId: null, elementType: 'action', createdAt: '', ...more,
});

const doc: JSONContent = {
  type: 'doc',
  content: [
    el('action', 'A body falls past the window.', ['fall']),
    el('sceneHeading', 'INT. BEDROOM - NIGHT', [], { sceneNumber: '4' }),
    el('action', 'Maya kisses Dev. They tumble off the bed.', ['kiss', 'tumble']),
    el('character', 'MAYA'),
    el('dialogue', 'Ow.'),
    el('sceneHeading', 'INT. KITCHEN - DAY', [], { sceneNumber: '5' }),
    el('action', 'Coffee.', ['cup']),
    el('sceneHeading', 'EXT. LAKE - DAY', [], { sceneNumber: '6A' }),
    el('action', 'They swim.', ['kiss']),
  ],
};
const tags = [
  tag('tumble', 'stunts', 'Fall from bed', { notes: 'Mats' }),
  tag('kiss', 'intimacy', 'Maya and Dev', { intimacy: ['coordinator', 'closedSet'], notes: 'Above the waist' }),
  tag('cup', 'props', 'Cup'),
  tag('fall', 'stunts', 'High fall'),
  tag('cut', 'intimacy', 'Shower', { intimacy: ['nudity'] }),
];
const build = (more: Partial<ReportInput> = {}) => BUILT_IN_REPORTS.find((r) => r.id === 'intimacy-stunts')!.build({
  doc, tags, tagCategories: DEFAULT_TAG_CATEGORIES, timing: DEFAULT_TIMING_OPTIONS,
  characterProfiles: [{ name: 'DEV' }] as ReportInput['characterProfiles'], ...more,
});

describe('the Intimacy and Stunt Scenes report', () => {
  it('lists each tagged scene with its cast, requirements and notes, and what is in no scene last', () => {
    const table = build();
    expect(table.columns).toEqual(['Scene', 'Heading', 'Length', 'Category', 'Item', 'Cast', 'Requirements', 'Notes']);
    expect(table.rows.map((r) => r.filter((_, i) => i !== 2))).toEqual([
      ['4', 'INT. BEDROOM - NIGHT', 'Intimacy', 'Maya and Dev', 'MAYA, DEV', 'Closed set, Intimacy coordinator', 'Above the waist'],
      ['4', 'INT. BEDROOM - NIGHT', 'Stunts', 'Fall from bed', 'MAYA, DEV', '', 'Mats'],
      ['6A', 'EXT. LAKE - DAY', 'Intimacy', 'Maya and Dev', '', 'Closed set, Intimacy coordinator', 'Above the waist'],
      ['', 'Not in a scene', 'Intimacy', 'Shower', '', 'Nudity', ''],
      ['', 'Not in a scene', 'Stunts', 'High fall', '', '', ''],
    ]);
    expect(table.rows[0][2]).toBe('1/8');
    expect(table.summary).toBe('Intimacy: 2 scenes · Stunts: 1 scene');
    expect(reportToCsv(table)).toContain('"Closed set, Intimacy coordinator"');
  });

  it('counts a category the writer had already named Intimacy', () => {
    const own: TagCategory = { id: 'own', name: ' intimacy ', color: '#000', isBuiltIn: false };
    const table = build({ tags: [tag('kiss', 'own', 'Kiss')], tagCategories: [...DEFAULT_TAG_CATEGORIES, own] });
    expect(table.rows.map((r) => r[4])).toEqual(['Kiss', 'Kiss']);
  });

  it('is empty when nothing is tagged', () => {
    expect(build({ tags: [] }).rows).toEqual([]);
  });
});

describe('intimacy requirements', () => {
  it('reads only the ones it knows', () => {
    expect(readIntimacyRequirements(['closedSet', 'x', 'nudity'])).toEqual(['nudity', 'closedSet']);
    expect(readIntimacyRequirements(undefined)).toEqual([]);
  });
});

describe('scripts saved before a built-in category existed', () => {
  const own: TagCategory = { id: 'own', name: 'Drones', color: '#000', isBuiltIn: false };
  const old = [...DEFAULT_TAG_CATEGORIES.filter((c) => c.id !== 'intimacy'), own];

  it('gain it in its usual place when opened, keeping their own', () => {
    useEditorStore.getState().setTagCategories(old);
    expect(useEditorStore.getState().tagCategories).toEqual([...DEFAULT_TAG_CATEGORIES, own]);
  });

  it('leaves a complete or empty list alone', () => {
    const full = [...DEFAULT_TAG_CATEGORIES, own];
    expect(withBuiltInTagCategories(full)).toBe(full);
    expect(withBuiltInTagCategories([])).toEqual([]);
  });
});
