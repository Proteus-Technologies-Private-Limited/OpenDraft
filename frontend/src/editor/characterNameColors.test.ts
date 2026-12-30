import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Text from '@tiptap/extension-text';
import { EditorState, TextSelection, type Plugin, type Transaction } from '@tiptap/pm/state';
import { DecorationSet, type Decoration } from '@tiptap/pm/view';
import { Action, Character, Dialogue, DualDialogue, DualDialogueColumn, Lyrics, Parenthetical, SceneHeading } from './extensions';
import { CharacterNameColors, characterNameColorsKey, characterNameDecorations, type NameColorConfig } from './extensions/CharacterNameColors';
import { CHARACTER_NAME_PALETTE, assignNameColors, chosenNameColors, readableOn } from '../utils/characterNameColors';
import { contrastRatio } from '../utils/colorThemes';

const schema = getSchema([Document, Text, Action, Character, Dialogue, SceneHeading, Parenthetical, Lyrics, DualDialogue, DualDialogueColumn]);
const plugins = CharacterNameColors.config.addProseMirrorPlugins!.call({} as never) as Plugin[];
const block = (type: string, text: string) => schema.node(type, null, text ? [schema.text(text)] : []);
const ON: NameColorConfig = { paper: '#ffffff', minContrast: 4.5, chosen: new Map() };

function script(...lines: [string, string][]) {
  const doc = schema.node('doc', null, lines.map(([type, text]) => block(type, text)));
  let state = EditorState.create({ doc, plugins });
  const api = {
    get state() { return state; },
    run(change: (tr: Transaction) => Transaction) { state = state.apply(change(state.tr)); return api; },
    on(config: Partial<NameColorConfig> = {}) { return api.run((tr) => tr.setMeta(characterNameColorsKey, { ...ON, ...config })); },
    /** Where the text of the n-th top-level block starts. */
    at(index: number) { let pos = 1; for (let i = 0; i < index; i++) pos += state.doc.child(i).nodeSize; return pos; },
    caret(pos: number) { return api.run((tr) => tr.setSelection(TextSelection.create(tr.doc, pos))); },
    type(text: string) { for (const ch of text) api.run((tr) => tr.insertText(ch)); return api; },
    colors(): [string, string][] {
      return characterNameDecorations(state).map((d) => [
        state.doc.textBetween(d.from, d.to),
        (d as Decoration & { type: { attrs: { style: string } } }).type.attrs.style.split(': ')[1],
      ]);
    },
    color(name: string) { return api.colors().find(([n]) => n === name)?.[1]; },
  };
  return api;
}

describe('character name colors', () => {
  it('colours nothing until it is on, and never changes the script', () => {
    const s = script(['character', 'MAYA'], ['dialogue', 'Hello.'], ['character', 'JOE']);
    const before = s.state.doc;
    expect(s.colors()).toEqual([]);
    s.on();
    expect(s.colors().map(([n]) => n)).toEqual(['MAYA', 'JOE']);
    s.run((tr) => tr.setMeta(characterNameColorsKey, null));
    expect(s.colors()).toEqual([]);
    expect(s.state.doc).toBe(before);
  });

  it('gives one character one colour, whatever the extension, and others another', () => {
    const s = script(['character', 'MAYA'], ['character', 'Maya (V.O.)'], ['character', 'MAYA (ON RADIO) (CONT’D)'], ['character', 'JOE'], ['character', '']).on();
    const [a, b, c, joe] = s.colors().map(([, color]) => color);
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(joe).not.toBe(a);
    expect(s.colors()).toHaveLength(4);
  });

  it('reaches the cues inside dual dialogue', () => {
    const column = (name: string) => schema.node('dualDialogueColumn', null, [block('character', name), block('dialogue', 'Hi.')]);
    const s = script(['action', 'x']);
    s.on().run((tr) => tr.insert(0, schema.node('dualDialogue', null, [column('MAYA'), column('JOE')])));
    expect(s.colors().map(([n]) => n)).toEqual(['MAYA', 'JOE']);
  });

  it('follows cues wrapped into dual dialogue and edited there', () => {
    const s = script(['action', 'x'], ['character', 'MAYA'], ['dialogue', 'Hi.'], ['character', 'JOE'], ['dialogue', 'Hi.'], ['character', 'JESS']).on();
    const before = s.colors();
    s.run((tr) => {
      const [a, b, c, d] = [1, 2, 3, 4].map((i) => tr.doc.child(i));
      const dual = schema.node('dualDialogue', null, [schema.node('dualDialogueColumn', null, [a, b]), schema.node('dualDialogueColumn', null, [c, d])]);
      return tr.replaceWith(s.at(1) - 1, s.at(5) - 1, dual);
    });
    expect(s.colors()).toEqual(before);
    s.caret(s.at(0)).type('Rain. ');
    expect(s.colors()).toEqual(before);
  });

  it('draws the same set ProseMirror would build itself', () => {
    const s = script(['action', 'x'], ['character', 'MAYA'], ['dialogue', 'Hi.'], ['character', 'JOE']).on();
    s.caret(s.at(0)).type('Rain. ');
    const { top } = characterNameColorsKey.getState(s.state)!;
    const theirs = DecorationSet.create(s.state.doc, top.find());
    expect(JSON.stringify(top)).toBe(JSON.stringify(theirs));
    expect(top.find()).toHaveLength(2);
  });

  it('moves the colours along when other text is edited', () => {
    const s = script(['action', 'Rain.'], ['character', 'MAYA'], ['dialogue', 'Hello.'], ['character', 'JOE']).on();
    const before = s.colors();
    s.caret(s.at(0)).type('Heavy ');
    s.caret(s.at(2)).type('Oh. ');
    expect(s.colors()).toEqual(before);
  });

  it('keeps everyone’s colour when a new character is written in before them', () => {
    const names = ['MAYA', 'JOE', 'JESS', 'DREW', 'PRIYA', 'OMAR'];
    const s = script(['action', 'x'], ...names.map((n): [string, string] => ['character', n])).on();
    const before = s.colors();
    s.run((tr) => tr.insert(0, ['ANA', 'BEN'].map((n) => block('character', n))));
    expect(s.colors().slice(2)).toEqual(before);
    expect(new Set(s.colors().map(([, c]) => c)).size).toBe(8);
  });

  it('waits until the caret leaves a name being typed, and leaves the others alone', () => {
    const s = script(['character', ''], ['character', 'MAYA'], ['character', 'JOE'], ['dialogue', 'Hi.']).on();
    const before = s.colors();
    s.caret(s.at(0));
    for (const ch of 'JESSICA') { s.type(ch); expect(s.colors()).toEqual(before); }
    s.caret(s.at(3));
    expect(s.colors().map(([n]) => n)).toEqual(['JESSICA', 'MAYA', 'JOE']);
    expect(s.colors().slice(1)).toEqual(before);
  });

  it('colours a known name as soon as it is complete', () => {
    const s = script(['character', 'MAYA'], ['character', '']).on();
    s.caret(s.at(1)).type('MAY');
    expect(s.colors()).toHaveLength(1);
    s.type('A');
    expect(s.colors()[1]).toEqual(s.colors()[0]);
  });

  it('colours every name when a script is loaded with the caret in a cue', () => {
    const s = script(['action', 'x']).on();
    s.run((tr) => {
      tr.replaceWith(0, tr.doc.content.size, [block('character', 'MAYA'), block('dialogue', 'Hi.'), block('character', 'JOE')]);
      return tr.setSelection(TextSelection.create(tr.doc, tr.doc.content.size - 1));
    });
    expect(s.colors().map(([n]) => n)).toEqual(['MAYA', 'JOE']);
  });

  it('follows a cue turned into action, and one that is deleted', () => {
    const s = script(['character', 'MAYA'], ['character', 'JOE'], ['action', 'x']).on();
    s.run((tr) => tr.setBlockType(s.at(0), s.at(0), schema.nodes.action));
    expect(s.colors().map(([n]) => n)).toEqual(['JOE']);
    s.run((tr) => tr.delete(s.at(1) - 1, s.at(2) - 1));
    expect(s.colors()).toEqual([]);
  });

  it('uses the colour chosen on a profile only while Highlight is on', () => {
    const profile = { name: 'MAYA', color: '#7B1FA2', highlighted: true };
    const s = script(['character', 'MAYA (O.S.)'], ['character', 'JOE']);
    s.on({ chosen: chosenNameColors([profile]) });
    expect(s.color('MAYA (O.S.)')).toBe('#7b1fa2');
    expect(chosenNameColors([{ ...profile, highlighted: false }, { ...profile, color: '' }]).size).toBe(0);
  });
});

describe('the palette', () => {
  it('reads on every kind of page, for chosen colours too', () => {
    for (const paper of ['#ffffff', '#1e1e1e', '#2b2d31', '#000000', '#fdf6e3', '#808080']) {
      for (const color of [...CHARACTER_NAME_PALETTE, '#ffff00', '#ffffff', '#000000']) {
        expect(contrastRatio(readableOn(color, paper, 4.5), paper), `${color} on ${paper}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrastRatio(readableOn('#fff176', '#ffffff', 7), '#ffffff')).toBeGreaterThanOrEqual(7);
    expect(readableOn('#2563eb', '', 4.5)).toBe('#2563eb'); // unreadable setting: taken as white
  });

  it('keeps the colours apart on white and on dark pages', () => {
    for (const paper of ['#ffffff', '#1e1e1e', '#2b2d31']) {
      expect(new Set(CHARACTER_NAME_PALETTE.map((c) => readableOn(c, paper, 4.5))).size).toBe(CHARACTER_NAME_PALETTE.length);
    }
  });

  it('uses every colour before repeating one, and gives the same answer each time', () => {
    const names = Array.from({ length: 23 }, (_, i) => `PERSON ${i}`);
    const colors = assignNameColors(names);
    expect(new Set(names.slice(0, 8).map((n) => colors.get(n))).size).toBe(8);
    const uses = [...colors.values()].reduce((m, i) => m.set(i, (m.get(i) ?? 0) + 1), new Map<number, number>());
    expect(Math.max(...uses.values()) - Math.min(...uses.values())).toBeLessThanOrEqual(1);
    expect(assignNameColors(names)).toEqual(colors);
  });

  it('does not depend on who appears first when nobody competes for a colour', () => {
    expect(assignNameColors(['JOE']).get('JOE')).toBe(assignNameColors(['JOE', 'JESS']).get('JOE'));
  });
});
