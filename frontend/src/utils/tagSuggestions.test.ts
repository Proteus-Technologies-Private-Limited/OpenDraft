import { beforeEach, describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import type { Editor } from '@tiptap/react';
import { EditorState } from '@tiptap/pm/state';
import { block, marked, testSchema } from '../test/screenplaySchema';
import { DEFAULT_TAG_CATEGORIES, useEditorStore, type TagItem } from '../stores/editorStore';
import { acceptTagSuggestions, scriptIsEnglish } from './acceptTagSuggestions';
import { hydrateEditorStoresFromContent } from './hydrateStores';
import { buildSaveContent } from './saveContent';
import { findTagSuggestions, type TagSuggestionInput } from './tagSuggestions';

const docOf = (...content: JSONContent[]) => testSchema.nodeFromJSON({ type: 'doc', content });
const tag = (id: string, categoryId: string, name: string): TagItem => ({
  id, categoryId, name, text: name, notes: '', sceneId: null, elementType: 'action', createdAt: '',
});
const find = (content: JSONContent[], more: Partial<TagSuggestionInput> = {}) => findTagSuggestions({
  doc: docOf(...content), tags: [], tagCategories: DEFAULT_TAG_CATEGORIES, dismissed: [], english: true, ...more,
});
/** Each suggestion as "category: name × mentions". */
const brief = (...args: Parameters<typeof find>) => find(...args).map((s) => `${s.categoryId}: ${s.name} x${s.mentions.length}`);
const action = (text: string) => brief([block('action', text)]);

describe('suggested tags', () => {
  it('finds listed words in the description, in any form, by category', () => {
    expect(brief([
      block('sceneHeading', 'INT. GARAGE - NIGHT'),
      block('action', 'Two knives lie beside the revolver. A police car idles outside.'),
      block('character', 'MAYA'),
      block('parenthetical', '(raising the revolver)'),
      block('dialogue', 'Where is the shotgun?'),
      block('sceneHeading', 'EXT. LAKE - DAY'),
      block('action', 'She punches him. A dog barks.'),
    ])).toEqual(['stunts: Punch x1', 'vehicles: Police car x1', 'props: Revolver x2', 'props: Knife x1', 'animals: Dog x1']);
  });

  it('says where each mention is, across hard breaks and marks', () => {
    const doc = docOf(
      block('sceneHeading', 'INT. SHED - DAY'),
      block('action', 'Dust.', { type: 'hardBreak' }, 'A ', { type: 'text', text: 'wine', marks: [{ type: 'bold' }] }, ' bottle rolls.'),
    );
    const [s] = findTagSuggestions({ doc, tags: [], tagCategories: DEFAULT_TAG_CATEGORIES, dismissed: [], english: true });
    expect(s.name).toBe('Wine bottle');
    const [m] = s.mentions;
    expect(doc.textBetween(m.from, m.to)).toBe('wine bottle');
    expect([m.before, m.after, m.sceneIndex, m.sceneName, m.elementType]).toEqual(['Dust. A ', ' rolls.', 0, 'INT. SHED - DAY', 'action']);
  });

  it('takes a word that is often another word only after an article, a possessive or a number', () => {
    expect(action('She watches the door. The man watches her. He files past.')).toEqual([]);
    expect(action('He checks his old watch.')).toEqual(['props: Watch x1']);
    expect(action("Maya's ring glints.")).toEqual(['props: Ring x1']);
  });

  it('leaves out phrases that hold a listed word and mean something else', () => {
    expect(action('A phone call. They cross the car park to the gun shop, up the fire escape.')).toEqual([]);
    expect(action('The car. Keys jangle.')).toEqual(['vehicles: Car x1', 'props: Keys x1']);
  });

  it('does not take a character for a thing', () => {
    expect(brief([block('character', 'RAVEN'), block('dialogue', 'Hi.'), block('action', 'Raven enters. A raven follows.')]))
      .toEqual(['animals: Raven x1']);
  });

  it('reads sounds in capitals, and still offers the thing making them', () => {
    expect(action('The PHONE RINGS.')).toEqual(['props: Phone x1', 'sound: Phone rings x1']);
    expect(action('A GUNSHOT. More GUNSHOTS.')).toEqual(['sound: Gunshot x2']);
    expect(action('The crowd LAUGHS. A GASP.')).toEqual(['extras: Crowd x1']);
  });

  it('skips what is tagged, struck out, or not printed', () => {
    expect(brief([
      marked('action', 'A rifle.', { type: 'productionTag', attrs: { tagId: 'x', categoryId: 'props' } }),
      marked('action', 'A pistol.', { type: 'suggestionDelete', attrs: { id: 's1' } }),
      block('note', 'Needs a sword.'),
    ])).toEqual([]);
  });

  it('offers more mentions of an existing tag, in any language and in its own category', () => {
    const tags = [tag('t1', 'props', 'épée'), tag('t2', 'cast', 'Maya'), tag('t3', 'gone', 'Lampe')];
    const found = find([block('action', 'Une épée. Maya prend la lampe et un revolver.')], { tags, english: false });
    expect(found.map((s) => [s.tagId, s.name, s.mentions.length])).toEqual([['t1', 'épée', 1]]);
    const custom = [...DEFAULT_TAG_CATEGORIES, { id: 'arms', name: 'Weapons', color: '#000000', isBuiltIn: false }];
    const [own] = find([block('action', 'Three revolvers.')], { tags: [tag('t4', 'arms', 'Revolver')], tagCategories: custom });
    expect([own.categoryId, own.tagId]).toEqual(['arms', 't4']);
  });

  it('takes a tag named after something every object has', () => {
    for (const name of ['constructor', 'toString', '__proto__']) {
      const word = name.replace(/_/g, '');
      expect(brief([block('action', `The ${word} waits.`)], { tags: [tag('t', 'props', word)] })).toEqual([`props: ${word} x1`]);
    }
  });

  it('does not offer again what was turned down', () => {
    const content = [block('action', 'A rifle and a sword.')];
    const [first] = find(content);
    expect(brief(content, { dismissed: [first.key] })).toEqual(['props: Sword x1']);
  });
});

describe('accepting suggested tags', () => {
  const editorOn = (...content: JSONContent[]) => {
    let state = EditorState.create({ schema: testSchema, doc: docOf(...content) });
    const view = { dispatch: (tr: Parameters<EditorState['apply']>[0]) => { state = state.apply(tr); } };
    return { isEditable: true, get state() { return state; }, view } as unknown as Editor;
  };
  const marksOn = (editor: Editor) => {
    const out: string[] = [];
    editor.state.doc.descendants((n) => n.marks.forEach((m) => { if (m.type.name === 'productionTag') out.push(`${n.text}=${m.attrs.categoryId}`); }));
    return out;
  };
  beforeEach(() => {
    const store = useEditorStore.getState();
    store.setTags([]);
    store.setTagCategories([...DEFAULT_TAG_CATEGORIES]);
    store.setDismissedTagSuggestions([]);
  });

  it('makes one tag for every mention, and leaves the rest alone', () => {
    const editor = editorOn(block('sceneHeading', 'INT. BARN - DAY'), block('action', 'A rifle. Two rifles. A sword.'));
    expect(acceptTagSuggestions(editor, ['props:rifle'], true)).toBe(2);
    expect(marksOn(editor)).toEqual(['rifle=props', 'rifles=props']);
    expect(useEditorStore.getState().tags).toMatchObject([{ name: 'Rifle', text: 'rifle', categoryId: 'props', sceneId: 'scene-0' }]);
  });

  it('files under the category chosen instead, joining a tag already there', () => {
    useEditorStore.getState().setTags([tag('mine', 'set-dressing', 'Sword')]);
    useEditorStore.getState().setTagCategories([...DEFAULT_TAG_CATEGORIES]);
    const editor = editorOn(block('action', 'A rifle. A sword.'));
    expect(acceptTagSuggestions(editor, ['props:rifle', 'set-dressing:sword'], true, { 'props:rifle': 'special-equipment' })).toBe(2);
    expect(marksOn(editor)).toEqual(['rifle=special-equipment', 'sword=set-dressing']);
    expect(useEditorStore.getState().tags).toHaveLength(2);
  });

  it('changes nothing in a script that cannot be edited', () => {
    const editor = Object.defineProperty(editorOn(block('action', 'A rifle.')), 'isEditable', { value: false });
    expect(acceptTagSuggestions(editor, ['props:rifle'], true)).toBe(0);
    expect(useEditorStore.getState().tags).toEqual([]);
  });
});

it('reads a clearly foreign script as not English', () => {
  const spanish = 'El hombre abre la puerta y mira los coches. Los otros esperan en el patio. La mujer y el niño miran por los cristales. Y los perros ladran.';
  expect(scriptIsEnglish(docOf(block('action', spanish)))).toBe(false);
  expect(scriptIsEnglish(docOf(block('action', 'A rifle.')))).toBe(true);
});

it('saves what was turned down with the script, and only when there is some', () => {
  const editor = { isDestroyed: false, getJSON: () => ({ type: 'doc', content: [block('action', 'x')] }) } as unknown as Editor;
  useEditorStore.getState().setDismissedTagSuggestions([]);
  expect(buildSaveContent(editor)).not.toHaveProperty('_dismissedTagSuggestions');
  hydrateEditorStoresFromContent({ _dismissedTagSuggestions: ['props:rifle', 'props:rifle', 7] });
  expect(buildSaveContent(editor)?._dismissedTagSuggestions).toEqual(['props:rifle']);
  hydrateEditorStoresFromContent({ _notes: [] });
  expect(useEditorStore.getState().dismissedTagSuggestions).toEqual([]);
});
