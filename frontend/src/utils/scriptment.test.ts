/**
 * The Scriptment format, and what changing it to a script format does to the
 * prose and to speech written into it. Runs on the real screenplay schema.
 */
import type { Editor, JSONContent } from '@tiptap/core';
import { EditorState, type Transaction } from '@tiptap/pm/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BR, block, doc, pmDoc, testSchema } from '../test/screenplaySchema';
import { useEditorStore } from '../stores/editorStore';
import { SYSTEM_TEMPLATE_LIST, useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';
import { MANUSCRIPT_TEMPLATE } from '../stores/templates/manuscriptTemplate';
import { ONE_HOUR_DRAMA_TEMPLATE } from '../stores/templates/oneHourDramaTemplate';
import { SCRIPTMENT_ID, SCRIPTMENT_TEMPLATE } from '../stores/templates/scriptmentTemplate';
import { actOutline } from './actStructure';
import { exportFDX } from './fdxExporter';
import { applyFormatChange } from './formatChange';
import { becomesScript, runOnSpeakers, scriptmentToScript, type ProseBecomes } from './scriptment';
import { templateElementLabel, templateGroup, templateName } from './templateLabels';

function fakeEditor(json: JSONContent) {
  let state = EditorState.create({ doc: pmDoc(json) });
  return {
    get state() { return state; },
    schema: testSchema,
    isDestroyed: false,
    view: { dispatch: (tr: Transaction) => { state = state.apply(tr); } },
  } as unknown as Editor;
}

const lines = (editor: Editor) => {
  const out: string[] = [];
  editor.state.doc.forEach((n) => out.push(`${n.type.name}:${n.textContent}`));
  return out;
};

/** The lines of a scriptment once every name found in it has been turned into dialogue. */
function converted(prose: ProseBecomes, ...blocks: JSONContent[]) {
  const editor = fakeEditor(doc(...blocks));
  scriptmentToScript(editor, { prose, speakers: runOnSpeakers(editor.state.doc).map((s) => s.name) });
  editor.state.doc.check();
  return lines(editor);
}
const names = (...blocks: JSONContent[]) => runOnSpeakers(pmDoc(doc(...blocks))).map((s) => s.name);

afterEach(() => {
  useFormattingTemplateStore.setState({ activeTemplateId: null, documentTemplate: null, unreadableTemplateSnapshot: null });
});

describe('Scriptment format', () => {
  it('is offered with the other formats, and calls its action Prose', () => {
    expect(SYSTEM_TEMPLATE_LIST).toContain(SCRIPTMENT_TEMPLATE);
    expect(templateName(SCRIPTMENT_TEMPLATE)).toBe('Scriptment');
    expect(templateGroup(SCRIPTMENT_TEMPLATE)).toBe('Outline');
    expect(templateElementLabel(SCRIPTMENT_TEMPLATE, 'action')).toBe('Prose');
    expect(templateElementLabel(INDUSTRY_STANDARD_TEMPLATE, 'action')).toBe('Action');
  });

  it('goes from dialogue back to the prose, and only to elements it has', () => {
    expect(SCRIPTMENT_TEMPLATE.rules.dialogue.nextOnEnter).toBe('action');
    for (const r of Object.values(SCRIPTMENT_TEMPLATE.rules)) {
      for (const next of [r.nextOnEnter, r.nextOnTab]) {
        if (r.enabled && next) expect(SCRIPTMENT_TEMPLATE.rules[next]?.enabled, `${r.id} → ${next}`).toBe(true);
      }
    }
  });

  it('opens on a sample whose run-on speech is recognised', () => {
    const starter = { type: 'doc', content: SCRIPTMENT_TEMPLATE.starterDocument } as JSONContent;
    expect(runOnSpeakers(pmDoc(starter))).toEqual([{ name: 'MARA', lines: 1 }]);
  });
});

describe('becomesScript', () => {
  it('is a scriptment, or a copy of one, going to a format with dialogue', () => {
    expect(becomesScript(SCRIPTMENT_TEMPLATE, INDUSTRY_STANDARD_TEMPLATE)).toBe(true);
    expect(becomesScript({ ...SCRIPTMENT_TEMPLATE, id: 'mine' } as typeof SCRIPTMENT_TEMPLATE, ONE_HOUR_DRAMA_TEMPLATE)).toBe(true);
    expect(becomesScript(SCRIPTMENT_TEMPLATE, MANUSCRIPT_TEMPLATE)).toBe(false);
    expect(becomesScript(SCRIPTMENT_TEMPLATE, SCRIPTMENT_TEMPLATE)).toBe(false);
    expect(becomesScript(INDUSTRY_STANDARD_TEMPLATE, ONE_HOUR_DRAMA_TEMPLATE)).toBe(false);
  });
});

describe('runOnSpeakers', () => {
  it('counts the lines of each name in capitals, extensions aside', () => {
    expect(runOnSpeakers(pmDoc(doc(
      block('action', 'MARA: Who lit it?'),
      block('action', 'KEEPER (O.S.): You did.'),
      block('action', 'MARA (quietly): When?'),
      block('action', 'DR. SMITH: Last night.'),
    )))).toEqual([{ name: 'MARA', lines: 2 }, { name: 'KEEPER', lines: 1 }, { name: 'DR. SMITH', lines: 1 }]);
  });

  it('leaves out directions, times and ordinary sentences', () => {
    expect(names(
      block('action', 'SUPER: London, 1944'),
      block('action', 'SUPERIMPOSED: Three days later'),
      block('action', 'ON-SCREEN TEXT: I am outside.'),
      block('action', 'OPENING CREDITS: over the storm.'),
      block('action', 'CUT TO: the kitchen.'),
      block('action', 'INSERT: the letter.'),
      block('action', 'ACT TWO: The storm.'),
      block('action', 'The problem: she cannot swim.'),
      block('action', 'AT 10:30 the lamp goes out.'),
      block('action', 'SHE TAKES THE LAST TRAIN HOME: nobody notices.'),
    )).toEqual([]);
  });

  it('takes a name in small letters once the script has a cue for it', () => {
    expect(names(block('action', 'Mara: Who lit it?'))).toEqual([]);
    expect(names(block('character', 'MARA (V.O.)'), block('dialogue', 'Hello.'), block('action', 'Mara: Who lit it?'))).toEqual(['MARA']);
  });

  it('takes a name in a script without capitals when it speaks more than once', () => {
    expect(names(block('action', 'समस्या: वह तैर नहीं सकती।'))).toEqual([]);
    expect(names(block('action', 'माया: तुम कहाँ थे?'), block('action', 'माया: बताओ।'))).toEqual(['माया']);
  });
});

describe('scriptmentToScript', () => {
  it('makes cues, parentheticals and dialogue of run-on speech and keeps the prose as action', () => {
    expect(converted('action',
      block('sceneHeading', 'INT. LIGHTHOUSE - NIGHT'),
      block('action', 'The lamp is lit.'),
      block('action', 'MARA (quietly): Who lit it?'),
      block('action', 'KEEPER (O.S.) (tired): “You did.”'),
      block('character', 'MARA'),
      block('dialogue', 'NOTE: this is speech already.'),
    )).toEqual([
      'sceneHeading:INT. LIGHTHOUSE - NIGHT',
      'action:The lamp is lit.',
      'character:MARA', 'parenthetical:(quietly)', 'dialogue:Who lit it?',
      'character:KEEPER (O.S.)', 'parenthetical:(tired)', 'dialogue:You did.',
      'character:MARA', 'dialogue:NOTE: this is speech already.',
    ]);
  });

  it('can turn the prose into notes, leaving empty lines to write on', () => {
    expect(converted('note', block('action', 'The lamp is lit.'), block('action'), block('action', 'MARA: Who lit it?')))
      .toEqual(['note:The lamp is lit.', 'action:', 'character:MARA', 'dialogue:Who lit it?']);
  });

  it('splits a paragraph with line breaks around its speech', () => {
    expect(converted('action', block('action', 'She stops.', BR, 'The lamp is lit.', BR, 'MARA: Who lit it?', BR, 'KEEPER: You.', BR, 'Silence.')))
      .toEqual(['action:She stops.\nThe lamp is lit.', 'character:MARA', 'dialogue:Who lit it?', 'character:KEEPER', 'dialogue:You.', 'action:Silence.']);
  });

  it('leaves the lines of a name that was unticked', () => {
    const editor = fakeEditor(doc(block('action', 'MARA: Who lit it?'), block('action', 'KEEPER: You.')));
    expect(scriptmentToScript(editor, { prose: 'action', speakers: ['KEEPER'] })).toBe(true);
    expect(lines(editor)).toEqual(['action:MARA: Who lit it?', 'character:KEEPER', 'dialogue:You.']);
    expect(scriptmentToScript(fakeEditor(doc(block('action', 'Rain.'))), { prose: 'action', speakers: [] })).toBe(false);
  });

  it('keeps italics, script notes and a page break before the line', () => {
    const note = { type: 'scriptNote', attrs: { noteId: 'n1' } };
    const editor = fakeEditor(doc({
      type: 'action',
      attrs: { startsNewPage: true },
      content: [
        { type: 'text', text: 'MARA: Who ' },
        { type: 'text', text: 'lit', marks: [{ type: 'italic' }, note] },
        { type: 'text', text: ' it?' },
      ],
    }));
    scriptmentToScript(editor, { prose: 'action', speakers: ['MARA'] });
    const [cue, speech] = [editor.state.doc.child(0), editor.state.doc.child(1)];
    expect(cue.attrs.startsNewPage).toBe(true);
    expect(speech.attrs.startsNewPage).not.toBe(true);
    expect(speech.child(1).text).toBe('lit');
    expect(speech.child(1).marks.map((m) => m.type.name).sort()).toEqual(['italic', 'scriptNote']);
  });
});

describe('changing a scriptment to a script format', () => {
  const SCRIPTMENT = doc(
    block('sceneHeading', 'INT. LIGHTHOUSE - NIGHT'),
    block('action', 'MARA: Who lit it?'),
    block('sceneHeading', 'EXT. CLIFF - DAY'),
    block('action', 'She runs.'),
  );

  it('adds act breaks at the same scenes, and Undo brings the scriptment back', () => {
    useFormattingTemplateStore.setState({ activeTemplateId: SCRIPTMENT_ID });
    const editor = fakeEditor(SCRIPTMENT);
    const before = editor.state.doc;
    const result = applyFormatChange(editor, {
      template: ONE_HOUR_DRAMA_TEMPLATE, isDocumentTemplate: false, conflicts: null,
      acts: { plan: [{ name: 'TEASER', startScene: 0 }, { name: 'ACT ONE', startScene: 1 }], outline: actOutline(ONE_HOUR_DRAMA_TEMPLATE)! },
      scriptment: { prose: 'action', speakers: ['MARA'] },
    });
    expect(lines(editor)).toEqual([
      'newAct:TEASER', 'sceneHeading:INT. LIGHTHOUSE - NIGHT', 'character:MARA', 'dialogue:Who lit it?', 'endOfAct:END OF TEASER',
      'newAct:ACT ONE', 'sceneHeading:EXT. CLIFF - DAY', 'action:She runs.', 'endOfAct:END OF ACT ONE',
    ]);
    if (!result.ok) throw new Error('expected the change to apply');
    expect(result.scriptmentFailed).toBe(false);
    expect(result.undo()).toBe('full');
    expect(editor.state.doc.eq(before)).toBe(true);
    expect(useFormattingTemplateStore.getState().activeTemplateId).toBe(SCRIPTMENT_ID);
  });

  it('says so when the prose could not be converted, and leaves the text alone', () => {
    const editor = fakeEditor(SCRIPTMENT);
    const before = editor.state.doc;
    editor.view.dispatch = () => { throw new Error('refused'); };
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = applyFormatChange(editor, {
      template: INDUSTRY_STANDARD_TEMPLATE, isDocumentTemplate: false, conflicts: null, acts: null,
      scriptment: { prose: 'note', speakers: ['MARA'] },
    });
    log.mockRestore();
    expect(result).toMatchObject({ ok: true, scriptmentFailed: true });
    expect(editor.state.doc.eq(before)).toBe(true);
  });

  it('puts prose turned into notes in a Final Draft file when asked, and Undo takes the choice back', () => {
    const toNotes = (notesInFdx: boolean) => {
      const editor = fakeEditor(SCRIPTMENT);
      const result = applyFormatChange(editor, {
        template: INDUSTRY_STANDARD_TEMPLATE, isDocumentTemplate: false, conflicts: null, acts: null,
        scriptment: { prose: 'note', speakers: ['MARA'] }, notesInFdx,
      });
      if (!result.ok) throw new Error('expected the change to apply');
      const { pageLayout } = useEditorStore.getState();
      return { result, pageLayout, fdx: exportFDX(editor.state.doc.toJSON(), 'T', undefined, undefined, undefined, undefined, undefined, pageLayout) };
    };
    expect(toNotes(false).fdx).not.toContain('She runs.');

    const { result, fdx } = toNotes(true);
    const cliff = fdx.split('<Paragraph Type="Scene Heading"')[2];
    expect(cliff).toMatch(/^[^>]*>\s*<ScriptNote>\s*<Paragraph><Text>She runs\.<\/Text><\/Paragraph>\s*<\/ScriptNote>\s*<Text[^>]*>EXT\. CLIFF - DAY/);
    expect(cliff).not.toContain('Type="Action"');
    expect(result.undo()).toBe('full');
    // Off is kept as nothing at all, which an older version sharing the script can read.
    expect(useEditorStore.getState().pageLayout.footnotes).not.toHaveProperty('nonPrintingInFdx');
  });
});
