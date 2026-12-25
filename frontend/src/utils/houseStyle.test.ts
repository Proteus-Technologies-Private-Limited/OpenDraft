import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EditorState } from '@tiptap/pm/state';
import { testSchema } from '../test/screenplaySchema';
import { hydrateEditorStoresFromContent } from './hydrateStores';
import { resetStoresForImport } from './importScreenplay';
import { applySampleMetadataToStores, getSampleScript } from './sampleScripts';
import { useEditorStore } from '../stores/editorStore';
import { buildSaveContent, SAVE_METADATA_KEYS } from './saveContent';
import {
  applyStyleFixes, checkHouseStyle, chicagoStyle, mergeWords, numberInWords,
  shownContext, shownFix, styleFromFile, styleToFile, wordsFromText, wordsToText, type StyleCheckOptions,
} from './houseStyle';
import { EMPTY_STYLE, normalizeHouseStyle, type HouseStyle } from './houseStyleData';

type Block = string | { type: string; attrs?: Record<string, unknown>; content?: unknown[]; text?: string };
const docOf = (blocks: Block[]) => testSchema.nodeFromJSON({
  type: 'doc',
  content: blocks.map((b) => (typeof b === 'string'
    ? { type: 'action', content: [{ type: 'text', text: b }] }
    : { type: b.type, attrs: b.attrs, content: b.content ?? (b.text ? [{ type: 'text', text: b.text }] : []) })),
});
const rules = (r: HouseStyle['rules']): HouseStyle => ({ ...EMPTY_STYLE, rules: r });
const find = (style: HouseStyle, blocks: Block[], options?: StyleCheckOptions) => checkHouseStyle(docOf(blocks), style, options);
/** The text once every fix is made, non-breaking spaces shown as "_". */
const fixed = (style: HouseStyle, text: string, options?: StyleCheckOptions) => {
  const doc = docOf([text]);
  const tr = EditorState.create({ doc }).tr;
  applyStyleFixes(tr, checkHouseStyle(doc, style, options));
  return tr.doc.textContent.replace(/\u00a0/g, '_');
};
/** Every case, and that the result itself is clean. */
const table = (style: HouseStyle, cases: [string, string][]) => {
  for (const [from, to] of cases) {
    expect(fixed(style, from), from).toBe(to);
    expect(fixed(style, to.replace(/_/g, '\u00a0')), `${to} (again)`).toBe(to);
  }
};
const leaves = (style: HouseStyle, texts: string[]) => {
  for (const text of texts) expect(fixed(style, text), text).toBe(text);
};

describe('house style rules', () => {
  it('serial comma', () => {
    table(rules({ serialComma: 'use' }), [
      ['Red, white and blue flags.', 'Red, white, and blue flags.'],
      ['The old man at the market bought maps, ropes and lamps.', 'The old man at the market bought maps, ropes, and lamps.'],
      ['He bought eggs, brown bread or tea.', 'He bought eggs, brown bread, or tea.'],
    ]);
    leaves(rules({ serialComma: 'use' }), [
      'However, Tom and Ann left.', 'In Paris, wine and bread are cheap.', 'Slowly, Tom and Ann left.',
      'He left the old house at dawn, tired and cold.', 'Call me, day or night.', 'He sat down, taking the paper and a pen.', 'Miss Doran, whose figure and face struck him, sat.',
      'When it rained, she and Tom left.', 'Tom and Ann left.',
    ]);
    table(rules({ serialComma: 'omit' }), [['Red, white, and blue flags.', 'Red, white and blue flags.']]);
    expect(find(rules({ serialComma: 'use' }), ['Red, white and blue.'])[0].unsure).toBe(true);
  });

  it('numbers', () => {
    table(rules({ numbers: 'hundred' }), [
      ['She had 3 cats and 42 mice.', 'She had three cats and forty-two mice.'],
      ['A 35-year-old man.', 'A thirty-five-year-old man.'],
      ['The 100 steps.', 'The one hundred steps.'],
      ['12 men came.', 'Twelve men came.'],
    ]);
    leaves(rules({ numbers: 'hundred' }), [
      'There were 101 of them.', 'See page 12 and chapter 3.', 'It cost $5 or £ 4 on May 4.', 'Paying 4½ or 6d. at 16A.', 'It rose 5%.', 'At 10:30 or 9 a.m. or 5 pm.',
      'A 3.5 or 1,200 or 3-5.', 'The Apollo 11 landed near Studio 54.', 'The 1980s and 007.', '1. Eggs', 'It was 5 km away.', 'The 21st day.', 'See B12.', 'I live at 17 King Street.', 'MAYA (28) and LEE, 30, wait.',
    ]);
    leaves(rules({ numbers: 'nine' }), ['She had 10 cats.']);
    leaves(rules({ numbers: 'ten' }), ['She had 11 cats.']);
    expect([0, 13, 20, 21, 99, 100].map(numberInWords)).toEqual(['zero', 'thirteen', 'twenty', 'twenty-one', 'ninety-nine', 'one hundred']);
  });

  it('a numeral at the start of a sentence', () => {
    table(rules({ sentenceNumber: 'words' }), [['He ran. 12 men followed.', 'He ran. Twelve men followed.']]);
    leaves(rules({ sentenceNumber: 'words' }), ['1984 was cold.', '10:30 came.', '1. Eggs', 'He had 12 men.', '4th. Hudson came.', 'No. 31 is here.']);
    expect(find(rules({ sentenceNumber: 'words' }), ['250 men came.'])[0].fix).toBeNull();
    // Both rules on: one finding, not two.
    expect(find(rules({ sentenceNumber: 'words', numbers: 'hundred' }), ['12 men came.'])).toHaveLength(1);
  });

  it('percent, time and decades', () => {
    table(rules({ percent: 'word' }), [['Up 5% or 6 %.', 'Up 5 percent or 6 percent.']]);
    table(rules({ percent: 'symbol' }), [['Up 5 percent or 6 per cent.', 'Up 5% or 6%.']]);
    leaves(rules({ percent: 'symbol' }), ['Up 5 percentage points.']);
    table(rules({ time: 'periods' }), [
      ['At 10am he left.', 'At 10 a.m. he left.'], ['At 10:30 P.M. he left.', 'At 10:30 p.m. he left.'], ['He left at 10 pm.', 'He left at 10 p.m.'],
    ]);
    table(rules({ time: 'lower' }), [['At 10 a.m. he left.', 'At 10 am he left.'], ['He left at 10 p.m.', 'He left at 10 pm.']]);
    table(rules({ time: 'upper' }), [['At 10 a.m. he left.', 'At 10 AM he left.']]);
    leaves(rules({ time: 'periods' }), ['The 5 amps.', 'I am.']);
    table(rules({ decades: 'plain' }), [["The 1980's and 90’s.", 'The 1980s and 90s.']]);
    leaves(rules({ decades: 'plain' }), ["The year 1984's best film."]);
  });

  it('dashes', () => {
    table(rules({ dash: 'em' }), [
      ['One - two -- three – four — five--six.', 'One—two—three—four—five—six.'], ['“But I --”', '“But I—”'], ['But I--', 'But I—'],
    ]);
    leaves(rules({ dash: 'em' }), ['A well-known fact.', 'It was 3 - 5.', 'The 1914–18 war.', '— Hello.', 'Mr. —— left.', 'a ---- b']);
    table(rules({ dash: 'en' }), [['One—two -- three.', 'One – two – three.']]);
    leaves(rules({ dash: 'en' }), ['“But I—” he said.', 'But I—']);
  });

  it('ellipses', () => {
    table(rules({ ellipsis: 'spaced' }), [
      ['Well... no.', 'Well ._._. no.'], ['Well… no.', 'Well ._._. no.'], ['“Well...” he said.', '“Well ._._.” he said.'],
      ['It ended.... Then.', 'It ended. ._._. Then.'], ['...and so', '._._. and so'], ['Well...?', 'Well ._._._?'],
      ['He said... "Tom', 'He said ._._. "Tom'],
    ]);
    table(rules({ ellipsis: 'character' }), [['Well... no.', 'Well… no.'], ['It ended.... Then', 'It ended.… Then']]);
    table(rules({ ellipsis: 'dots' }), [['Well… no. . . . Yes', 'Well... no.... Yes']]);
    leaves(rules({ ellipsis: 'spaced' }), ['Contents ........ 5', 'e.g. this.']);
  });

  it('quotes', () => {
    table(rules({ quotes: 'curly' }), [
      ['"Don\'t," he said. "\'Tis the \'90s."', '“Don’t,” he said. “’Tis the ’90s.”'], ["She said 'yes' to the dogs' owner.", 'She said ‘yes’ to the dogs’ owner.'],
    ]);
    leaves(rules({ quotes: 'curly' }), ['He is 6\'2" tall.']);
    table(rules({ quotes: 'straight' }), [['“Don’t”', '"Don\'t"']]);
    table(rules({ quotePunctuation: 'inside' }), [['He said “yes”, then “no”.', 'He said “yes,” then “no.”']]);
    leaves(rules({ quotePunctuation: 'inside' }), ['He asked “why?”, then left.', 'A 12".5 bar.', '“Yes”...']);
  });

  it('spaces after a sentence', () => {
    table(rules({ sentenceSpace: 'one' }), [['End.  “Then?”  Yes.', 'End. “Then?” Yes.']]);
    leaves(rules({ sentenceSpace: 'one' }), ['Two  spaces.']);
    table(rules({ sentenceSpace: 'two' }), [['End. Next one.', 'End.  Next one.']]);
    leaves(rules({ sentenceSpace: 'two' }), ['Mr. Lee and J. K. Lee.']);
  });

  it('initials and possessives', () => {
    table(rules({ initials: 'spaced' }), [['By J.K. Lee and J.R.R. Moss.', 'By J._K. Lee and J._R._R. Moss.']]);
    table(rules({ initials: 'closed' }), [['By J. K. Lee.', 'By J.K. Lee.']]);
    leaves(rules({ initials: 'spaced' }), ['The U.S. Army left at 5 P.M. Tuesday.']);
    table(rules({ possessive: 's' }), [["James' hat and James’ coat.", "James's hat and James’s coat."]]);
    leaves(rules({ possessive: 's' }), ['The Americans’ hats.', 'The Williams’ house.', 'A song, ‘Dear James’ is.']);
    table(rules({ possessive: 'apostrophe' }), [['James’s hat.', 'James’ hat.']]);
    leaves(rules({ possessive: 's' }), ['Orris’ hat.']);
    expect(find(rules({ possessive: 's' }), [{ type: 'character', text: 'OLD ORRIS (V.O.)' }, 'Orris’ hat.'])).toHaveLength(1);
    expect(fixed(rules({ possessive: 's' }), 'Orris’ hat.', { names: ['Orris'] })).toBe('Orris’s hat.');
  });
});

describe('word list', () => {
  const style: HouseStyle = { ...EMPTY_STYLE, ...wordsFromText('email = e-mail, E mail\ninternet = Internet\ngray = grey\nOK = okay\nJo-Ann = Joanne\nTV set = telly') };
  it('replaces whole words and keeps their capitals', () => {
    table(style, [
      ['E-mail me. An e-mail. E-MAIL!', 'Email me. An email. EMAIL!'], ['The Internet broke. Internet use rose.', 'The internet broke. Internet use rose.'],
      ['Okay, it is okay.', 'OK, it is OK.'], ['Joanne saw a telly.', 'Jo-Ann saw a TV set.'], ['e-mail e-mail', 'email email'],
    ]);
  });
  it('leaves names and parts of words', () => leaves(style, ['Mr. Grey left.', 'A greyhound.']));
  it('accepts a preferred phrase that holds the word it replaces', () => {
    table({ ...EMPTY_STYLE, ...wordsFromText('platform edge = platform') }, [['The platform. The platform edge.', 'The platform edge. The platform edge.']]);
  });
  it('reads and writes its text form', () => {
    expect(wordsToText(style.words).split('\n')[0]).toBe('email = e-mail, E mail');
    expect(wordsFromText('email\n = x\ny =\n\na = a').bad).toEqual(['email', '= x', 'y =', 'a = a']);
  });
  it('keeps what someone else changed while the list was being edited', () => {
    const of = (text: string) => wordsFromText(text).words;
    const [base, mine] = [of('a = b\nc = d'), of('a = b\ne = f')];
    expect(wordsToText(mergeWords(base, mine, base))).toBe('a = b\ne = f');
    expect(wordsToText(mergeWords(base, mine, of('a = b\nc = d\ng = h')))).toBe('a = b\ng = h\ne = f');
    expect(wordsToText(mergeWords(base, base, of('g = h')))).toBe('g = h');
  });
  it('works in any language, with the English rules off', () => {
    const found = find({ ...EMPTY_STYLE, rules: { numbers: 'hundred' }, words: [{ use: 'clé', avoid: ['clef'] }] }, ['La clef a 3 dents.'], { english: false });
    expect(found.map((f) => f.fix)).toEqual(['clé']);
  });
});

describe('spelled two ways', () => {
  const style = rules({ consistency: 'on' });
  it('reports the rarer spelling, across the script', () => {
    const found = find(style, ['A co-worker and a coworker.', 'Another coworker.', 'The colour of colors and colors.']);
    expect(found.map((f) => [f.found, f.fix])).toEqual([['co-worker', 'coworker'], ['colour', 'color']]);
  });
  it('keeps to the first on a tie', () => {
    expect(find(style, ['A grey cat.', 'A gray cat.']).map((f) => f.found)).toEqual(['gray']);
  });
  it('says nothing about one spelling, names, or two different words', () => {
    expect(find(style, ['A grey cat and Mr. Gray.', 'Re-cover the chair, then recover.'])).toEqual([]);
  });
  it('leaves words the list settles to the list', () => {
    expect(find({ ...style, words: [{ use: 'grey', avoid: ['gray'] }] }, ['Grey, gray, gray.']).map((f) => f.check)).toEqual(['words', 'words']);
  });
});

describe('what is read', () => {
  const style = { ...EMPTY_STYLE, rules: { numbers: 'hundred', dash: 'em' } };
  it('skips headings, names, links, other languages and struck suggestions', () => {
    expect(find(style, [
      { type: 'sceneHeading', text: 'INT. ROOM 5 - DAY' }, { type: 'character', text: 'COP 2' },
      { type: 'dialogue', attrs: { lang: 'fr' }, text: 'Il a 3 chats.' }, 'See https://a.com/x -- 3 for me@a.com.'.replace(' -- 3', '/3'),
      { type: 'action', content: [{ type: 'text', text: 'He had ' }, { type: 'text', text: '3', marks: [{ type: 'suggestionDelete', attrs: { id: 'a', by: 'A', at: 1 } }] }, { type: 'text', text: ' cats.' }] },
    ])).toEqual([]);
  });
  it('can leave dialogue out, and names the scene', () => {
    const blocks: Block[] = [{ type: 'sceneHeading', text: 'INT. BAR - DAY' }, { type: 'dialogue', text: 'I have 3 cats.' }];
    expect(find(style, blocks)[0].scene).toBe('INT. BAR - DAY');
    expect(find({ ...style, skipDialogue: true }, blocks)).toEqual([]);
  });
  it('does not run past a line break, and maps positions across one', () => {
    const doc = docOf([{ type: 'action', content: [{ type: 'text', text: 'One' }, { type: 'hardBreak' }, { type: 'text', text: 'has 3 cats' }] }]);
    const [f] = checkHouseStyle(doc, style);
    expect(doc.textBetween(f.from, f.to)).toBe('3');
  });
  it('stays quiet about a finding the writer left alone', () => {
    const [f] = find(style, ['He has 3 cats.']);
    expect(find({ ...style, ignored: [f.key] }, ['New line.', 'He has 3 cats.', 'She has 3 dogs.'])).toHaveLength(1);
  });
});

describe('showing a finding', () => {
  it('gives the fix its whole word and the context whole words', () => {
    const text = 'A long sentence that goes on for a good while before James’ hat turns up and then it carries on for a good while after.';
    const [f] = find(rules({ possessive: 's' }), [text]);
    expect(shownFix(f)).toBe('James’s');
    expect(shownContext(f)).toEqual({ before: '… that goes on for a good while before James', after: ' hat turns up and then it carries on for a …' });
  });
});

describe('Fix All', () => {
  /** The script after every finding that is not marked `unsure` is fixed. */
  const all = (texts: Block[], prose = false) => {
    const doc = docOf(texts);
    const tr = EditorState.create({ doc }).tr;
    applyStyleFixes(tr, checkHouseStyle(doc, chicagoStyle(prose)).filter((f) => !f.unsure));
    return tr.doc.lastChild!.textContent.replace(/\u00a0/g, '_');
  };
  it.each([
    'Grey walks in.', 'JEAN GREY (30s) enters.', 'GREY enters.', 'An L.A.P.D. Officer waits.', 'The H.M.S. Belfast sails.', 'MIKE, 6\'2", enters.', 'MIKE, 6’2”, enters.',
    'He bought a 12", then left.', '24 HOURS LATER', '24 HOURS LATER, he wakes.', 'UP 5% BY 10AM', '12-14 men wait.', '12 to 14 men wait.', '12 or 14 men wait.',
    'It holds approx. 20 people.', 'See the dept. 12 men run it.', 'He searched the Internet Archive.', "1980's best film.", "The 1980's music.", '12 Angry Men plays.', '12 & 14 leave.', "St. James' Park opens.", '5 km away, a light.',
  ])('leaves “%s”', (text) => {
    expect(all([text])).toBe(text);
    expect(all([text], true).replace(/[“”]/g, '"').replace(/’/g, "'")).toBe(text.replace(/[“”]/g, '"').replace(/’/g, "'"));
  });
  it('leaves a character’s name wherever it stands, and fixes the plain word', () => {
    expect(all([{ type: 'character', text: 'GREY (V.O.)' }, 'He waits. Grey sees a grey cat.'])).toBe('He waits. Grey sees a gray cat.');
    expect(all(['JEAN GREY (30s) enters.', 'Grey, in a grey coat.'])).toBe('Grey, in a gray coat.');
    // Not even offered one at a time.
    expect(find(chicagoStyle(false), [{ type: 'character', text: 'GREY' }, 'Grey sits. GREY stands.'])).toEqual([]);
    expect(find(rules({ consistency: 'on' }), [{ type: 'character', text: 'GREY' }, 'Grey sits. A gray cat.'])).toEqual([]);
  });
  it('still fixes what leaves no doubt', () => {
    expect(all(['He ran. 12 men sent an e-mail at 10am in the 1980’s, up 5%.'])).toBe('He ran. Twelve men sent an email at 10 a.m. in the 1980s, up 5 percent.');
  });
});

describe('fixing', () => {
  it('keeps formatting on the text it does not change', () => {
    const doc = docOf([{ type: 'action', content: [{ type: 'text', text: 'An ' }, { type: 'text', text: 'e-mail', marks: [{ type: 'bold' }] }, { type: 'text', text: ' came.' }] }]);
    const tr = EditorState.create({ doc }).tr;
    expect(applyStyleFixes(tr, checkHouseStyle(doc, chicagoStyle(true)))).toBe(1);
    expect(tr.doc.firstChild!.child(1).text).toBe('email');
    expect(tr.doc.firstChild!.child(1).marks.map((m) => m.type.name)).toEqual(['bold']);
  });
});

describe('the stored style', () => {
  it('is saved with the script, and does not pass to the next one', () => {
    const editor = { isDestroyed: false, getJSON: () => docOf(['x']).toJSON() } as unknown as Parameters<typeof buildSaveContent>[0];
    expect(SAVE_METADATA_KEYS).toContain('_houseStyle');
    hydrateEditorStoresFromContent({ _houseStyle: chicagoStyle(true) });
    expect(buildSaveContent(editor)?._houseStyle).toEqual(chicagoStyle(true));
    hydrateEditorStoresFromContent({ _notes: [] });
    expect(buildSaveContent(editor)).not.toHaveProperty('_houseStyle');
  });
  it('is cleared by an import and by a sample', () => {
    const store = useEditorStore.getState();
    store.setHouseStyle({ ...chicagoStyle(false), ignored: ['words|text of script A'] });
    resetStoresForImport();
    expect(useEditorStore.getState().houseStyle).toBeNull();
    store.setHouseStyle(chicagoStyle(false));
    applySampleMetadataToStores(getSampleScript('short-film'));
    expect(useEditorStore.getState().houseStyle).toBeNull();
  });
  it('is cleared wherever a component replaces the script by hand', () => {
    for (const [file, resets] of [['MenuBar', 1], ['ProjectView', 1], ['ScreenplayEditor', 3]] as const) {
      const source = readFileSync(new URL(`../components/${file}.tsx`, import.meta.url), 'utf8');
      expect(source.match(/tore\.setProductionContacts\(\[\]\)/g), file).toHaveLength(resets);
      expect(source.match(/tore\.setHouseStyle\(null\)/g), file).toHaveLength(resets);
    }
    // File → Open and the URL loader both read the opened script's own.
    const editor = readFileSync(new URL('../components/ScreenplayEditor.tsx', import.meta.url), 'utf8');
    expect(editor.match(/store\.setHouseStyle\(c\._houseStyle\)/g)).toHaveLength(2);
  });
  it('drops what it does not know', () => {
    expect(normalizeHouseStyle({ rules: { dash: 'em', time: 'nope', other: 'x', toString: 'y' }, words: [{ use: 'a', avoid: ['a', 'b', 3] }, null, { use: '' }], ignored: [1, 'k'] }))
      .toEqual({ rules: { dash: 'em' }, words: [{ use: 'a', avoid: ['b'] }], skipDialogue: false, ignored: ['k'] });
    for (const bad of [null, undefined, 'x', [], {}]) expect(normalizeHouseStyle(bad)).toBeNull();
  });
  it('survives a file, without the findings left alone in one script', () => {
    const style = { ...chicagoStyle(true), ignored: ['k'] };
    expect(styleFromFile(styleToFile(style))).toEqual({ ...style, ignored: [] });
    expect(styleFromFile('{"rules":{}}')).toBeNull();
    expect(styleFromFile('nope')).toBeNull();
  });
  it('starts scripts without the typographic rules', () => {
    expect(chicagoStyle(false).rules.quotes).toBeUndefined();
    expect(chicagoStyle(true).rules.quotes).toBe('curly');
  });
});
