/**
 * Applying a format change to a script with content, and undoing it.
 *
 * Runs against the real screenplay schema with a minimal editor stand-in
 * (state + dispatch), the same shape the conflict resolver and act inserter
 * use. Pinned down: the act markers land at scene breaks without touching the
 * text; Undo puts back both the format and the document; and Undo never throws
 * away typing done after the change.
 */

import type { Editor } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import type { Transaction } from '@tiptap/pm/state';
import { afterEach, describe, expect, it } from 'vitest';
import { block, doc, pmDoc, testSchema } from '../test/screenplaySchema';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { ONE_HOUR_DRAMA_ID, ONE_HOUR_DRAMA_TEMPLATE } from '../stores/templates/oneHourDramaTemplate';
import { actOutline } from './actStructure';
import { applyFormatChange } from './formatChange';

function fakeEditor(json: ReturnType<typeof doc>) {
  let state = EditorState.create({ doc: pmDoc(json) });
  const editor = {
    get state() { return state; },
    schema: testSchema,
    isDestroyed: false,
    view: { dispatch: (tr: Transaction) => { state = state.apply(tr); } },
  };
  return editor as unknown as Editor;
}

const FILM = doc(
  block('sceneHeading', 'INT. KITCHEN - NIGHT'),
  block('action', 'Rain.'),
  block('sceneHeading', 'EXT. STREET - NIGHT'),
  block('action', 'She runs.'),
  block('sceneHeading', 'INT. CAR - NIGHT'),
  block('action', 'Silence.'),
);

const types = (editor: Editor) => {
  const out: string[] = [];
  editor.state.doc.forEach((n) => out.push(`${n.type.name}:${n.textContent}`));
  return out;
};

const outline = actOutline(ONE_HOUR_DRAMA_TEMPLATE)!;
const plan = [
  { name: 'TEASER', startScene: 0 },
  { name: 'ACT ONE', startScene: 1 },
];

afterEach(() => {
  useFormattingTemplateStore.setState({ activeTemplateId: null, documentTemplate: null, unreadableTemplateSnapshot: null });
});

describe('applyFormatChange', () => {
  it('switches the format and adds act markers at scene breaks, text untouched', () => {
    const editor = fakeEditor(FILM);
    const result = applyFormatChange(editor, {
      template: ONE_HOUR_DRAMA_TEMPLATE, isDocumentTemplate: false, conflicts: null, acts: { plan, outline },
    });
    expect(result.ok).toBe(true);
    expect(useFormattingTemplateStore.getState().activeTemplateId).toBe(ONE_HOUR_DRAMA_ID);
    expect(types(editor)).toEqual([
      'newAct:TEASER',
      'sceneHeading:INT. KITCHEN - NIGHT', 'action:Rain.',
      'endOfAct:END OF TEASER', 'newAct:ACT ONE',
      'sceneHeading:EXT. STREET - NIGHT', 'action:She runs.',
      'sceneHeading:INT. CAR - NIGHT', 'action:Silence.',
      'endOfAct:END OF ACT ONE',
    ]);
  });

  it('Undo restores the previous format and the document', () => {
    const editor = fakeEditor(FILM);
    const before = editor.state.doc;
    const result = applyFormatChange(editor, {
      template: ONE_HOUR_DRAMA_TEMPLATE, isDocumentTemplate: false, conflicts: null, acts: { plan, outline },
    });
    if (!result.ok) throw new Error('expected the change to apply');
    expect(result.undo()).toBe('full');
    expect(useFormattingTemplateStore.getState().activeTemplateId).toBeNull();
    expect(editor.state.doc.eq(before)).toBe(true);
    // A second Undo from the same toast does nothing.
    expect(result.undo()).toBe('unavailable');
  });

  it('Undo after further typing restores the format but keeps the text', () => {
    const editor = fakeEditor(FILM);
    const result = applyFormatChange(editor, {
      template: ONE_HOUR_DRAMA_TEMPLATE, isDocumentTemplate: false, conflicts: null, acts: { plan, outline },
    });
    if (!result.ok) throw new Error('expected the change to apply');
    editor.view.dispatch(editor.state.tr.insertText('!', 2));
    const typed = editor.state.doc;
    expect(result.undo()).toBe('formatOnly');
    expect(useFormattingTemplateStore.getState().activeTemplateId).toBeNull();
    expect(editor.state.doc.eq(typed)).toBe(true);
  });

  it('a format-only change undoes without touching the document', () => {
    const editor = fakeEditor(FILM);
    const before = editor.state.doc;
    const result = applyFormatChange(editor, {
      template: ONE_HOUR_DRAMA_TEMPLATE, isDocumentTemplate: false, conflicts: null, acts: null,
    });
    if (!result.ok) throw new Error('expected the change to apply');
    expect(editor.state.doc).toBe(before);
    expect(result.undo()).toBe('full');
    expect(editor.state.doc).toBe(before);
  });

  it('re-applying the current format can add act breaks alone, and Undo removes them', () => {
    useFormattingTemplateStore.setState({ activeTemplateId: ONE_HOUR_DRAMA_ID });
    const editor = fakeEditor(FILM);
    const before = editor.state.doc;
    const result = applyFormatChange(editor, {
      template: ONE_HOUR_DRAMA_TEMPLATE, isDocumentTemplate: false, conflicts: null, acts: { plan, outline },
    });
    if (!result.ok) throw new Error('expected the change to apply');
    expect(result.actsAdded).toBe(true);
    expect(types(editor)[0]).toBe('newAct:TEASER');
    expect(result.undo()).toBe('full');
    expect(useFormattingTemplateStore.getState().activeTemplateId).toBe(ONE_HOUR_DRAMA_ID);
    expect(editor.state.doc.eq(before)).toBe(true);
  });

  it('places acts by the scenes the plan was made from, even if a conflict fix adds a scene heading', () => {
    const editor = fakeEditor(doc(
      block('sceneHeading', 'INT. KITCHEN - NIGHT'),
      block('shot', 'ANGLE ON THE DOOR'),
      block('sceneHeading', 'EXT. STREET - NIGHT'),
      block('action', 'She runs.'),
    ));
    const conflicts = {
      hasConflicts: true,
      formattingViolations: [],
      disabledElements: [{ elementType: 'shot', elementLabel: 'Shot', nodeCount: 1, replacementType: 'sceneHeading' }],
    };
    const noShots = { ...ONE_HOUR_DRAMA_TEMPLATE, rules: { ...ONE_HOUR_DRAMA_TEMPLATE.rules, shot: { ...ONE_HOUR_DRAMA_TEMPLATE.rules.shot, enabled: false } } };
    const result = applyFormatChange(editor, {
      template: noShots, isDocumentTemplate: false, conflicts, acts: { plan, outline },
    });
    expect(result.ok).toBe(true);
    // ACT ONE opens on the street, the plan's second scene, not on the converted shot.
    expect(types(editor)).toEqual([
      'newAct:TEASER',
      'sceneHeading:INT. KITCHEN - NIGHT', 'sceneHeading:ANGLE ON THE DOOR',
      'endOfAct:END OF TEASER', 'newAct:ACT ONE',
      'sceneHeading:EXT. STREET - NIGHT', 'action:She runs.',
      'endOfAct:END OF ACT ONE',
    ]);
  });

  it('Undo after another script was opened in the same editor does nothing', () => {
    const editor = fakeEditor(FILM);
    const result = applyFormatChange(editor, {
      template: ONE_HOUR_DRAMA_TEMPLATE, isDocumentTemplate: false, conflicts: null, acts: { plan, outline },
    });
    if (!result.ok) throw new Error('expected the change to apply');
    const other = pmDoc(doc(block('sceneHeading', 'INT. OFFICE - DAY'), block('action', 'Phones ring.')));
    editor.view.dispatch(editor.state.tr.replaceWith(0, editor.state.doc.content.size, other.content));
    const loaded = editor.state.doc;
    expect(result.undo()).toBe('stale');
    expect(useFormattingTemplateStore.getState().activeTemplateId).toBe(ONE_HOUR_DRAMA_ID);
    expect(editor.state.doc).toBe(loaded);
  });

  it('Undo after the format was changed again does nothing', () => {
    const editor = fakeEditor(FILM);
    const result = applyFormatChange(editor, {
      template: ONE_HOUR_DRAMA_TEMPLATE, isDocumentTemplate: false, conflicts: null, acts: null,
    });
    if (!result.ok) throw new Error('expected the change to apply');
    useFormattingTemplateStore.setState({ activeTemplateId: 'multicam-sitcom' });
    expect(result.undo()).toBe('stale');
    expect(useFormattingTemplateStore.getState().activeTemplateId).toBe('multicam-sitcom');
  });

  it('a document format that will not validate changes nothing', () => {
    const editor = fakeEditor(FILM);
    const before = editor.state.doc;
    const broken = { ...ONE_HOUR_DRAMA_TEMPLATE, rules: {} };
    const result = applyFormatChange(editor, {
      template: broken, isDocumentTemplate: true, conflicts: null, acts: { plan, outline },
    });
    expect(result).toEqual({ ok: false, reason: 'invalidDocumentTemplate' });
    expect(useFormattingTemplateStore.getState().activeTemplateId).toBeNull();
    expect(editor.state.doc).toBe(before);
  });
});
