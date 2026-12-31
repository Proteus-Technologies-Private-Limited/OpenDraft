/**
 * StudioBinder (.sbx) import. The script here is made up for these tests. Its
 * markup follows a real export for scene headings, general, action, character
 * and dialogue; the other elements follow the shapes the parser accepts.
 */
import { describe, it, expect } from 'vitest';
import { parseStudioBinder } from './studioBinderParser';
import { OMITTED_TEXT } from '../editor/omitScene';
import type { ImportNode } from './importArchive';

let id = 0;
const div = (type: number, inner: string, attrs = '') => `<div class="divtype${type}" id="par${++id}"${attrs}>${inner}</div>`;
const heading = (inner: string, scene: string) => div(0, inner, ` data-scene="${scene}"`);

const blocksOf = (html: string) => parseStudioBinder(html).doc.content!;
const typesOf = (html: string) => blocksOf(html).map((n) => n.type);
const textOf = (node: ImportNode): string =>
  node.type === 'hardBreak' ? '\n' : (node.text ?? '') + (node.content ?? []).map(textOf).join('');

describe('parseStudioBinder', () => {
  it('maps each element type, straight from divs with nothing around them', () => {
    const html =
      heading('INT. LIGHTHOUSE - NIGHT', '1') + div(2, 'The lamp turns.') + div(3, 'ODA') + div(4, '(quietly)') +
      div(5, 'Who left the door open?') + div(6, 'CUT TO:') + div(7, 'ANGLE ON THE STAIRS') + div(1, 'A note to self.') +
      div(8, 'ODA, TOR') + div(9, 'ACT TWO') + div(9, 'END OF ACT TWO');
    const { doc, title, warnings } = parseStudioBinder(html);
    expect(doc.content!.map((n) => n.type)).toEqual([
      'sceneHeading', 'action', 'character', 'parenthetical', 'dialogue', 'transition', 'shot', 'general', 'general', 'newAct', 'endOfAct',
    ]);
    expect(doc.content!.map(textOf).slice(0, 4)).toEqual(['INT. LIGHTHOUSE - NIGHT', 'The lamp turns.', 'ODA', '(quietly)']);
    expect(title).toBe('');
    expect(warnings).toEqual([]);
  });

  it('reads a whole page the same way, leaving out its scripts, styles and comments', () => {
    const html = `\uFEFF<!DOCTYPE html><html><head><title>Export</title><style>.divtype2 { color: red }</style></head>
      <body><!-- made by an app -->
      ${heading('EXT. PIER - DAY', '1')}
      <script>alert("x < y")</script>
      ${div(2, 'Gulls.')}
      </body></html>`;
    expect(blocksOf(html).map(textOf)).toEqual(['EXT. PIER - DAY', 'Gulls.']);
  });

  it('keeps a bracketed line typed inside dialogue where it is', () => {
    const blocks = blocksOf(div(3, 'TOR') + div(5, '(beat) Not me.'));
    expect(blocks.map((n) => [n.type, textOf(n)])).toEqual([['character', 'TOR'], ['dialogue', '(beat) Not me.']]);
  });

  it('decodes entities, turns non-breaking spaces into ordinary ones and skips empty divs', () => {
    const blocks = blocksOf(div(2, 'Salt &amp;&nbsp;rope &lt;wet&gt;.') + div(2, '') + div(2, '&nbsp;') + div(2, '<br>'));
    expect(blocks).toEqual([{ type: 'action', content: [{ type: 'text', text: 'Salt & rope <wet>.' }] }]);
  });

  it('keeps everything after an emoji, with its marks', () => {
    const [action] = blocksOf(div(2, ' Great 😀 see <b>you 👩‍🚀 there</b><br> &#x1F600; 你好. '));
    expect(textOf(action)).toBe('Great 😀 see you 👩‍🚀 there\n😀 你好.');
    expect(action.content![1]).toEqual({ type: 'text', text: 'you 👩‍🚀 there', marks: [{ type: 'bold' }] });
  });

  it('decodes accented letters by name, in either case, and leaves unknown names as typed', () => {
    const [action] = blocksOf(div(2, 'Ren&eacute;e, &Eacute;TIENNE, ma&ntilde;ana, &OElig;uvre, &frac12;, &AMP; &nosuch;'));
    expect(textOf(action)).toBe('Renée, ÉTIENNE, mañana, Œuvre, ½, & &nosuch;');
  });

  it('keeps bold, italic and underline, and line breaks', () => {
    const [action, dialogue] = blocksOf(
      div(2, 'A <strong>loud</strong> <em>knock</em>.<br>Then <span style="text-decoration: underline">nothing</span>.') +
      div(5, '<p>One.</p><p>Two.</p>'),
    );
    expect(action.content).toEqual([
      { type: 'text', text: 'A ' }, { type: 'text', text: 'loud', marks: [{ type: 'bold' }] }, { type: 'text', text: ' ' },
      { type: 'text', text: 'knock', marks: [{ type: 'italic' }] }, { type: 'text', text: '.' }, { type: 'hardBreak' },
      { type: 'text', text: 'Then ' }, { type: 'text', text: 'nothing', marks: [{ type: 'underline' }] }, { type: 'text', text: '.' },
    ]);
    expect(textOf(dialogue)).toBe('One.\nTwo.');
  });

  it('starts a new page after a page break', () => {
    const blocks = blocksOf(div(2, 'Before.') + div(11, 'PAGE BREAK') + div(2, 'After.') + div(2, 'Later.'));
    expect(blocks.map((n) => [textOf(n), n.attrs?.startsNewPage])).toEqual([['Before.', undefined], ['After.', true], ['Later.', undefined]]);
  });

  it('imports an unknown element, or text outside any, as Action and names the type', () => {
    const { doc, warnings } = parseStudioBinder(div(2, 'Known.') + div(42, 'Odd.') + '<p>Loose.</p>');
    expect(doc.content!.map((n) => [n.type, textOf(n)])).toEqual([['action', 'Known.'], ['action', 'Odd.'], ['action', 'Loose.']]);
    expect(warnings).toEqual([expect.stringContaining('divtype42')]);
  });

  it('says when the file is not a StudioBinder script, or is empty', () => {
    expect(() => parseStudioBinder('<html><body><p>Please sign in</p></body></html>')).toThrow(/no screenplay elements/);
    expect(() => parseStudioBinder('')).toThrow(/no screenplay elements/);
    expect(() => parseStudioBinder(div(2, ''))).toThrow(/no text/);
  });
});

describe('scene numbers', () => {
  const numbersOf = (...scenes: string[]) => {
    const { doc, warnings } = parseStudioBinder(scenes.map((s) => heading('INT. ROOM - DAY', s)).join(''));
    return { numbers: doc.content!.map((n) => n.attrs?.sceneNumber), warnings };
  };

  it('keeps a running order, production numbers included', () => {
    expect(numbersOf('1', '2', '3').numbers).toEqual(['1', '2', '3']);
    expect(numbersOf('11', '12', '12A', 'A13', '13', '15').numbers).toEqual(['11', '12', '12A', 'A13', '13', '15']);
  });

  it('leaves out ids that are not scene numbers', () => {
    expect(numbersOf('scene-1', 'scene-2')).toEqual({ numbers: [undefined, undefined], warnings: [] });
    expect(numbersOf('0', '1')).toEqual({ numbers: [undefined, undefined], warnings: [] });
  });

  it('leaves out numbers that repeat or go backwards, and says so', () => {
    for (const scenes of [['1', '1'], ['7', '2', '5']]) {
      const { numbers, warnings } = numbersOf(...scenes);
      expect(numbers.every((n) => n === undefined)).toBe(true);
      expect(warnings).toEqual([expect.stringContaining('not in order')]);
    }
  });

  it('keeps an omitted scene and its number, however it is marked', () => {
    const blocks = blocksOf(
      heading('INT. ROOM - DAY', '1') + div(0, '', ' data-scene="2" data-omitted="true"') +
      heading('<span class="omitted">OMITTED</span>', '3') + heading('EXT. SEA - DAY', '4'),
    );
    expect(blocks.map((n) => [textOf(n), n.attrs])).toEqual([
      ['INT. ROOM - DAY', { sceneNumber: '1' }],
      [OMITTED_TEXT, { sceneNumber: '2', omitted: true }],
      [OMITTED_TEXT, { sceneNumber: '3', omitted: true }],
      ['EXT. SEA - DAY', { sceneNumber: '4' }],
    ]);
  });
});

describe('dual dialogue', () => {
  const oda = div(3, 'ODA') + div(5, 'Run!');
  const tor = div(3, 'TOR') + div(4, '(over her)') + div(5, 'Wait!');
  const columns = (node: ImportNode) => node.content!.map((column) => column.content!.map(textOf));
  const expected = [['ODA', 'Run!'], ['TOR', '(over her)', 'Wait!']];

  it.each([
    ['named sides', `<div class="dual"><div class="left">${oda}</div><div class="right">${tor}</div></div>`],
    ['named sides inside a typed block', div(10, `<div class="left">${oda}</div><div class="right">${tor}</div>`)],
    ['two speeches with no sides', div(10, oda + tor)],
    ['side classes with no block', `<div class="dual-left">${oda}</div><div class="dual-right">${tor}</div>`],
  ])('pairs %s', (_name, html) => {
    const { doc, warnings } = parseStudioBinder(div(2, 'Before.') + html + div(2, 'After.'));
    expect(doc.content!.map((n) => n.type)).toEqual(['action', 'dualDialogue', 'action']);
    expect(columns(doc.content![1])).toEqual(expected);
    expect(warnings).toEqual([]);
  });

  it('keeps two pairs in a row apart', () => {
    const block = div(10, oda + tor);
    const sides = `<div class="dual-left">${oda}</div><div class="dual-right">${tor}</div>`;
    expect(typesOf(block + block)).toEqual(['dualDialogue', 'dualDialogue']);
    expect(typesOf(sides + sides)).toEqual(['dualDialogue', 'dualDialogue']);
  });

  it('puts a page break on the pair, not on the first speaker', () => {
    const pair = blocksOf(div(2, 'Before.') + div(11, '') + div(10, oda + tor))[1];
    expect(pair.attrs).toEqual({ startsNewPage: true });
    expect(pair.content![0].content![0].attrs).toBeUndefined();
  });

  it('keeps the words of a block it cannot split, and says so', () => {
    const { doc, warnings } = parseStudioBinder(div(10, `${oda}Loose words.`));
    expect(doc.content!.map((n) => [n.type, textOf(n)])).toEqual([['character', 'ODA'], ['dialogue', 'Run!'], ['dialogue', 'Loose words.']]);
    expect(warnings).toEqual([expect.stringMatching(/Dual dialogue/)]);
  });
});
