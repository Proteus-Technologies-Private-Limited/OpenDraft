import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { testExtensions, block } from '../test/screenplaySchema';
import { RevisionTextStyle, RevisionMark } from '../editor/extensions/RevisionMark';
import { Authorship } from '../editor/extensions/Authorship';
import { Language, cleanLanguageTag, languageDir, markCharacterLanguage } from '../editor/extensions/Language';
import { caretPlace, pageAt } from './whereAmI';
import { blockLanguage } from '../services/tts/script';
import type { BreakInfo } from '../editor/pagination';

const schema = getSchema([...testExtensions, RevisionTextStyle, RevisionMark, Authorship, Language]);

const styled = (text: string, attrs: Record<string, unknown>) => ({ type: 'text', text, marks: [{ type: 'textStyle', attrs }] });

function stateAt(content: object[], find: string) {
  const doc = schema.nodeFromJSON({ type: 'doc', content });
  let pos = -1;
  doc.descendants((node, p) => {
    if (pos < 0 && node.isText && node.text!.includes(find)) pos = p + node.text!.indexOf(find) + 1;
  });
  const state = EditorState.create({ schema, doc });
  return state.apply(state.tr.setSelection(TextSelection.create(doc, pos)));
}

const script = [
  { type: 'newAct', attrs: { actColor: '#2563eb' }, content: [{ type: 'text', text: 'ACT ONE' }] },
  block('sceneHeading', 'INT. KITCHEN - DAY'),
  block('action', 'Rain.'),
  block('sceneHeading', 'EXT. YARD - NIGHT'),
  block('character', 'ANA (V.O.)'),
  { type: 'dialogue', content: [styled('Bonjour', { revision: 'Blue', author: 'Sam' }), { type: 'text', text: ' and hello.' }] },
  block('character', 'BEN'),
  block('dialogue', 'Hi.'),
];

describe('where am I', () => {
  it('names the element, scene, act and speaker at the caret', () => {
    const place = caretPlace(stateAt(script, 'Bonjour'));
    expect(place).toMatchObject({
      element: 'dialogue', scene: 2, sceneCount: 2, sceneHeading: 'EXT. YARD - NIGHT',
      act: 'ACT ONE', actColor: '#2563eb', speaker: 'ANA', revision: 'Blue', author: 'Sam', language: null,
    });
    expect(caretPlace(stateAt(script, 'Rain')).speaker).toBeNull();
    expect(caretPlace(stateAt(script, 'Hi.')).speaker).toBe('BEN');
  });

  it('finds the page from the layout’s breaks, skipping the title page', () => {
    const br = (offset: number, pageNumber: number, isTitlePage = false) => ({ offset, pageNumber, isTitlePage }) as BreakInfo;
    const breaks = [br(5, 1, true), br(40, 2), br(90, 3)];
    expect(pageAt([], 10)).toBe(0);
    expect(pageAt(breaks, 10)).toBe(1);
    expect(pageAt(breaks, 40)).toBe(2);
    expect(pageAt(breaks, 200)).toBe(3);
  });
});

describe('language of text', () => {
  it('reads a marked passage at the caret and for a whole line', () => {
    const content = [block('action', 'He reads'), { type: 'action', content: [styled('Carpe diem', { lang: 'la' })] }];
    expect(caretPlace(stateAt(content, 'diem')).language).toBe('la');
    const doc = schema.nodeFromJSON({ type: 'doc', content });
    expect(blockLanguage(doc.child(1))).toBe('la');
    expect(blockLanguage(doc.child(0))).toBeNull();
  });

  it('gives every line a character speaks the language, and only theirs', () => {
    const state = stateAt(script, 'Hi.');
    const tr = state.tr;
    expect(markCharacterLanguage(tr, state.doc, 'ana', 'fr')).toBe(true);
    const doc = tr.doc;
    expect(doc.child(4).attrs.lang).toBe('fr');
    expect(doc.child(5).attrs.lang).toBe('fr');
    expect(doc.child(7).attrs.lang).toBeNull();
    expect(markCharacterLanguage(state.apply(tr).tr, doc, 'ANA', 'fr')).toBe(false);
  });

  it('accepts real language tags only, and knows which way they read', () => {
    expect(cleanLanguageTag('pt_BR')).toBe('pt-BR');
    expect(cleanLanguageTag('zh-Hant')).toBe('zh-Hant');
    expect(cleanLanguageTag('<script>')).toBeNull();
    expect(cleanLanguageTag(42)).toBeNull();
    expect(languageDir('ar')).toBe('rtl');
    expect(languageDir('he-IL')).toBe('rtl');
    expect(languageDir('fr')).toBe('ltr');
  });
});
