/**
 * Bookmarks and document info in exported PDFs: built from the script, moved
 * with the pages, and read back with pdf.js — in other scripts and behind a
 * password too.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import type { PdfBookmark } from './pdfDocumentInfo';

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

const { addBookmarks, placeBookmarks, pdfTextString, scriptBookmarks, scriptLanguage, titlePageAuthor } = await import('./pdfDocumentInfo');
const { renderPDF } = await import('./pdfExporter');
const { DEFAULT_PAGE_LAYOUT } = await import('../stores/editorStore');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });

describe('bookmarks from the script', () => {
  const content = [
    T('sceneHeading', 'INT. COLD OPEN - NIGHT', { sceneNumber: '1' }),
    T('newAct', 'ACT ONE'),
    T('sceneHeading', 'INT. HARBOUR - DAY', { sceneNumber: '2' }),
    T('sceneHeading', '', { sceneNumber: '3' }),
    T('sceneHeading', 'SCENE 4', { sceneNumber: '4' }),
    T('newAct', 'ACT TWO'),
    T('sceneHeading', 'EXT. QUAY - DAY', { sceneNumber: '5A' }),
    T('sceneHeading', 'INT. NOT DRAWN - DAY', { sceneNumber: '6' }),
  ];
  const sheets = new Map([[0, 1], [1, 2], [2, 2], [3, 2], [4, 3], [5, 4], [6, 4]]);
  const B = (title: string, sheet: number, children: PdfBookmark[] = [], lastSheet = sheet): PdfBookmark => ({ title, sheet, lastSheet, children });

  it('puts scenes under their act, numbered as the PDF numbers them, leaving out empty and undrawn headings', () => {
    expect(scriptBookmarks(content, sheets, sheets, true)).toEqual([
      B('1. INT. COLD OPEN - NIGHT', 1),
      B('ACT ONE', 2, [
        // Its empty-headed scene 3 runs on with it.
        B('2. INT. HARBOUR - DAY', 2),
        // The heading already says its number.
        B('SCENE 4', 3),
      ]),
      B('ACT TWO', 4, [B('5A. EXT. QUAY - DAY', 4)]),
    ]);
  });

  it('numbers a heading that has the same number in its place, and not one that opens with it', () => {
    const sheet = new Map([[0, 1], [1, 1], [2, 1], [3, 1]]);
    expect(scriptBookmarks([
      T('sceneHeading', 'INT. ROOM 1 - DAY', { sceneNumber: '1' }),
      T('sceneHeading', 'SCENE 2 - KITCHEN', { sceneNumber: '2' }),
      T('sceneHeading', '3. THE YARD', { sceneNumber: '3' }),
      // A number straight after INT. is the address, not the scene's.
      T('sceneHeading', 'INT. 5 PENNY LANE - DAY', { sceneNumber: '5' }),
    ], sheet, sheet, true).map((b) => b.title)).toEqual(['1. INT. ROOM 1 - DAY', 'SCENE 2 - KITCHEN', '3. THE YARD', '5. INT. 5 PENNY LANE - DAY']);
  });

  it('leaves the numbers off when the PDF does not print them', () => {
    expect(scriptBookmarks(content, sheets, sheets, false)[1].children[0].title).toBe('INT. HARBOUR - DAY');
  });

  it('leaves out struck-through scenes, and a struck act unless it still holds a scene', () => {
    // ACT ONE and its scene 2 struck, and ACT TWO's heading; scene 4 and 5A are not.
    const struck = (i: number) => [1, 2, 5].includes(i);
    expect(scriptBookmarks(content, sheets, sheets, true, struck)).toEqual([
      B('1. INT. COLD OPEN - NIGHT', 1),
      // A struck act still holds the scenes that are not, opening where the first does.
      B('ACT ONE', 3, [B('SCENE 4', 3)]),
      B('ACT TWO', 4, [B('5A. EXT. QUAY - DAY', 4)]),
    ]);
    // An act with every scene struck goes.
    expect(scriptBookmarks(content, sheets, sheets, true, (i) => i >= 1 && i <= 4).map((b) => b.title)).toEqual(['1. INT. COLD OPEN - NIGHT', 'ACT TWO']);
  });

  it('runs a scene to the last sheet any of its blocks is on', () => {
    const scene = [T('sceneHeading', 'INT. HARBOUR - DAY'), T('action', 'Long.'), T('action', 'Longer.'), T('sceneHeading', 'EXT. QUAY - DAY')];
    const marks = scriptBookmarks(scene, new Map([[0, 2], [1, 2], [2, 3], [3, 5]]), new Map([[0, 2], [1, 3], [2, 4], [3, 5]]), false);
    expect(marks.map((b) => [b.sheet, b.lastSheet])).toEqual([[2, 4], [5, 5]]);
  });

  it('moves bookmarks to the pages they end up on, dropping those left out', () => {
    const marks = scriptBookmarks(content, sheets, sheets, true);
    // Sides of sheets 1, 3 and 4.
    expect(placeBookmarks(marks, new Set([1, 3, 4]), 1)).toEqual([
      B('1. INT. COLD OPEN - NIGHT', 1),
      // Act One's own sheet is gone; it opens where its scene that stayed is.
      B('ACT ONE', 2, [B('SCENE 4', 2)]),
      B('ACT TWO', 3, [B('5A. EXT. QUAY - DAY', 3)]),
    ]);
    // Two to a sheet: sheets 1–2 on the first, 3–4 on the second.
    expect(placeBookmarks(marks, null, 2).map((b) => b.sheet)).toEqual([1, 1, 2]);
    // Index cards four to a sheet.
    expect(placeBookmarks(marks, null, 4).map((b) => b.sheet)).toEqual([1, 1, 1]);
    expect(placeBookmarks(marks, new Set([4]), 1)).toEqual([B('ACT TWO', 1, [B('5A. EXT. QUAY - DAY', 1)])]);
  });

  it('keeps a scene whose first sheet is left out on the first of its sheets that is kept', () => {
    // Revised pages only: the scene starts on sheet 2, which is not revised, and runs onto sheet 3, which is.
    const marks = [B('INT. HARBOUR - DAY', 2, [], 3), B('EXT. QUAY - DAY', 4)];
    expect(placeBookmarks(marks, new Set([3]), 1)).toEqual([B('INT. HARBOUR - DAY', 1)]);
  });
});

describe('text for the PDF', () => {
  it('keeps plain ASCII and writes anything else as UTF-16 with a byte-order mark', () => {
    expect(pdfTextString('INT. HARBOUR')).toBe('INT. HARBOUR');
    expect(pdfTextString('é')).toBe('\u00fe\u00ff\u0000\u00e9');
    expect(pdfTextString('दिन')).toBe('\u00fe\u00ff\u0009\u0026\u0009\u003f\u0009\u0028');
  });

  it('takes the author from the title page', () => {
    expect(titlePageAuthor([{ type: 'titlePage', attrs: { field: 'title', tpWrittenBy: 'Maya Rao' } }])).toBe('Maya Rao');
    expect(titlePageAuthor([T('titlePage', 'Sam Lee', { field: 'author' })])).toBe('Sam Lee');
    expect(titlePageAuthor([T('sceneHeading', 'INT. HARBOUR - DAY')])).toBe('');
  });

  it('names the language from the script’s own text, whatever the interface language, and only when it is clear', () => {
    expect(scriptLanguage('காட்சி ஒன்று')).toBe('ta');
    expect(scriptLanguage('INT. CASA - DÍA. María entra. ¿Qué es esto? No sé, es una carta por el correo y los niños están en el colegio.')).toBe('es');
    // "van" is Dutch, but Spanish says it every day ("ellos van"): it must not cost a short Spanish script its tag.
    expect(scriptLanguage('INT. CASA - NOCHE. Los niños van al mar. ¿Por qué van? No, van con el perro.')).toBe('es');
    // Nor is Italian "che": Argentine Spanish says it to everyone.
    expect(scriptLanguage('INT. BAR - NOCHE. Che, ¿qué hacés? Che, el bondi y los pibes. Che, ¿por qué una birra? Che.')).toBe('es');
    expect(scriptLanguage('INT. HOUSE - DAY. Sam waits by the door. What is it? It is a letter, and you are late with the rent.')).toBe('en');
    expect(scriptLanguage('INT. MAISON - JOUR. Je ne sais pas. Vous êtes en retard et les enfants ne sont pas là, qui est à la porte ?')).toBe('fr');
    expect(scriptLanguage('मी घरी आहे आणि तू काय करत आहेस? मला माहीत नाही, पण ते तिथे होता.')).toBe('mr');
    expect(scriptLanguage('यह मेरा घर है और वह नहीं है। क्या तुम मेरे साथ हो? मैं घर में हूँ और यह सब तुम्हारे लिए है।')).toBe('hi');
    expect(scriptLanguage('هل أنت في البيت؟ لا، أنا على الطريق إلى المدينة من هذا الصباح وكان الجو جميلا.')).toBe('ar');
    // Too short to tell which language shares the alphabet.
    expect(scriptLanguage('INT. HOUSE - DAY')).toBeNull();
    // Chinese with some Latin letters: no clear majority in a writing system the app knows.
    expect(scriptLanguage('内景 咖啡馆 日 MAYA 走进来 她点了一杯茶 然后坐下 CUT TO')).toBeNull();
    expect(scriptLanguage('123')).toBeNull();
  });

  it('leaves the language off a script in a neighbour of the app’s languages, rather than naming the wrong one', () => {
    // Italian, German and Dutch share the Latin alphabet with Portuguese, Spanish and English; Ukrainian and Bulgarian share Russian's.
    expect(scriptLanguage('INT. CASA - GIORNO. Io e te andiamo da Marco e da Anna, e lui è a casa o no? Non so cosa sia questo, è per te e per me, e sono qui da ieri.')).toBeNull();
    expect(scriptLanguage('INT. HAUS - TAG. Ich weiß es nicht. Das ist der Brief, und die Kinder sind nicht mit dir auf der Straße. Du bist zu spät.')).toBeNull();
    expect(scriptLanguage('INT. HUIS - DAG. Ik weet het niet. Dat is een brief van hem, maar hij is er ook nog niet. Wat zijn we laat.')).toBeNull();
    expect(scriptLanguage('Я не знаю, що це. Він живе в місті, а я на селі. Я не можу, і ти не підеш на роботу в неділю. Це не так.')).toBeNull();
    expect(scriptLanguage('Не знам какво е това. Той си е вкъщи и ще дойде, да се видим във града, който е голям. Те са тук.')).toBeNull();
    // The app's own languages are still named beside them.
    expect(scriptLanguage('INT. CASA - DIA. Você não sabe o que é isso? É uma carta do banco, e os meninos da escola estão lá fora.')).toBe('pt');
    expect(scriptLanguage('Я не знаю, что это. Он говорит, что ты и мы там, а вы здесь. Как это так? Это не он.')).toBe('ru');
  });

  it('does not let a neighbour\u2019s word that the app\u2019s languages use too take a script\u2019s language away', () => {
    // "il", "non" and "du" are everyday French; "да", "та" and "той" everyday Russian.
    const french = 'INT. APPARTEMENT - NUIT. Il pleut. Claire ferme la fenêtre. CLAIRE : Non, il ne viendra pas. Il me l\u2019a dit. '
      + 'MARC : Il a promis du pain et du vin. CLAIRE : Il promet beaucoup. Non, merci, je le connais.';
    expect(scriptLanguage(french)).toBe('fr');
    expect(scriptLanguage(Array(20).fill(french).join(' '))).toBe('fr');
    const russian = 'ИНТ. КУХНЯ - НОЧЬ. МАША: Да, да, я знаю. Та женщина была здесь? ПЕТЯ: Да. Той ночью она не спала, и я тоже. МАША: Да ну, ты шутишь. Что это?';
    expect(scriptLanguage(russian)).toBe('ru');
    expect(scriptLanguage('INT. HOUSE - NIGHT. Do not let the old dog die. You and I will see what is in the box, and it is late.')).toBe('en');
    expect(scriptLanguage('INT. CASA - NOITE. Você não sabe? É o carro das meninas, e o pai da Ana está lá fora com um amigo.')).toBe('pt');
  });
});

describe('an exported PDF', () => {
  const script: JSONContent = {
    type: 'doc',
    content: [
      { type: 'titlePage', attrs: { field: 'title', tpTitle: 'Ferry', tpWrittenBy: 'Maya Rao' }, content: [{ type: 'text', text: 'Ferry' }] },
      T('newAct', 'ACT ONE'),
      T('sceneHeading', 'INT. HARBOUR - DAY', { sceneNumber: '1' }),
      T('action', 'Maya waits at the end of the quay, and it is cold. What is she waiting for? You can see that the ferry is late.'),
      T('sceneHeading', 'EXT. QUAY - NIGHT', { sceneNumber: '2', startsNewPage: true }),
      T('action', 'Fog.'),
      T('sceneHeading', 'INT. CAFÉ - DAY', { sceneNumber: '3' }),
      T('action', 'Tea.'),
    ],
  };
  const open = async (options: Record<string, unknown> = {}, password?: string) => {
    const { bytes } = await renderPDF(script, 'Ferry', DEFAULT_PAGE_LAYOUT, {
      documentTitle: 'Ferry', includeTitlePage: true, sceneNumbersVisible: true, ...options,
    });
    return pdfjs.getDocument({ data: bytes, ...(password ? { password } : {}) }).promise;
  };
  const outlineOf = async (doc: Awaited<ReturnType<typeof open>>) => {
    const walk = async (items: Awaited<ReturnType<typeof doc.getOutline>>): Promise<unknown[]> => Promise.all((items ?? []).map(async (item) => {
      const dest = Array.isArray(item.dest) ? item.dest : null;
      const page = dest ? (await doc.getPageIndex(dest[0] as never)) + 1 : null;
      return item.items.length ? [item.title, page, await walk(item.items)] : [item.title, page];
    }));
    return walk(await doc.getOutline());
  };

  it('has bookmarks to the act and every scene, on the pages they are on, without opening the sidebar', async () => {
    const doc = await open();
    expect(await outlineOf(doc)).toEqual([
      ['ACT ONE', 2, [['1. INT. HARBOUR - DAY', 2], ['2. EXT. QUAY - NIGHT', 3], ['3. INT. CAFÉ - DAY', 3]]],
    ]);
    expect(await doc.getPageMode()).not.toBe('UseOutlines');
  });

  it('carries the title, the author and the language, and asks the viewer to show the title', async () => {
    const doc = await open();
    const { info } = await doc.getMetadata() as unknown as { info: Record<string, unknown> };
    expect(info.Title).toBe('Ferry');
    expect(info.Author).toBe('Maya Rao');
    expect(info.Creator).toBe('OpenDraft');
    expect(info.Language).toBe('en');
    expect(((await doc.getViewerPreferences()) as Record<string, unknown> | null)?.DisplayDocTitle).toBe(true);
  });

  it('writes bookmarks and title in other scripts as they are', async () => {
    const { bytes } = await renderPDF({ type: 'doc', content: [T('sceneHeading', 'अंदर। बंदरगाह - दिन', { sceneNumber: '1' }), T('action', 'माया।')] }, 'नाव', DEFAULT_PAGE_LAYOUT, {
      documentTitle: 'नाव', includeTitlePage: false, sceneNumbersVisible: true,
    });
    const doc = await pdfjs.getDocument({ data: bytes }).promise;
    expect(await outlineOf(doc)).toEqual([['1. अंदर। बंदरगाह - दिन', 1]]);
    expect(((await doc.getMetadata()) as unknown as { info: Record<string, unknown> }).info.Title).toBe('नाव');
  });

  it('encrypts them with the rest of a password-protected file, and leaves out the language', async () => {
    const doc = await open({ security: { userPassword: 'hunter2' } }, 'hunter2');
    expect(await outlineOf(doc)).toEqual([
      ['ACT ONE', 2, [['1. INT. HARBOUR - DAY', 2], ['2. EXT. QUAY - NIGHT', 3], ['3. INT. CAFÉ - DAY', 3]]],
    ]);
    const { info } = await doc.getMetadata() as unknown as { info: Record<string, unknown> };
    expect(info.Title).toBe('Ferry');
    expect(info.Language).toBeNull();
  });

  it('points the bookmarks of sides at the pages kept', async () => {
    const doc = await open({ includeTitlePage: false, pageSelection: { keep: (i: number) => script.content![i].content?.[0]?.text === 'Fog.' } });
    expect(doc.numPages).toBe(1);
    expect(await outlineOf(doc)).toEqual([['ACT ONE', 1, [['2. EXT. QUAY - NIGHT', 1], ['3. INT. CAFÉ - DAY', 1]]]]);
  });

  it('gives sides no bookmarks for the scenes they strike through', async () => {
    // Scene 2 chosen: scene 3, on the same page, is crossed out, and so is the act heading.
    const chosen = (i: number) => i === 4 || i === 5;
    const doc = await open({ includeTitlePage: false, pageSelection: { keep: chosen, crossOutOthers: true } });
    expect(doc.numPages).toBe(1);
    expect(await outlineOf(doc)).toEqual([['ACT ONE', 1, [['2. EXT. QUAY - NIGHT', 1]]]]);
  });

  it('names the writer only when the title page is printed, so a blind copy carries no name', async () => {
    const authorOf = async (options: Record<string, unknown>) =>
      ((await (await open(options)).getMetadata()) as unknown as { info: Record<string, unknown> }).info.Author;
    expect(await authorOf({})).toBe('Maya Rao');
    expect(await authorOf({ includeTitlePage: false })).toBeUndefined();
    // Sides leave the title page out too.
    expect(await authorOf({ pageSelection: { keep: (i: number) => script.content![i].content?.[0]?.text === 'Fog.' } })).toBeUndefined();
  });

  it('is titled by its own name, as sides are', async () => {
    const { bytes } = await renderPDF(script, 'Ferry - Sides', DEFAULT_PAGE_LAYOUT, { documentTitle: 'Ferry', includeTitlePage: false });
    const doc = await pdfjs.getDocument({ data: bytes }).promise;
    expect(((await doc.getMetadata()) as unknown as { info: Record<string, unknown> }).info.Title).toBe('Ferry - Sides');
  });

  it('still comes out, without bookmarks, if jsPDF changes what they rely on', async () => {
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF();
    (pdf as unknown as { outline: { objStart?: unknown } }).outline.objStart = undefined;
    addBookmarks(pdf, [{ title: 'INT. HARBOUR - DAY', sheet: 1, lastSheet: 1, children: [] }]);
    const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf.output('arraybuffer')) }).promise;
    expect(doc.numPages).toBe(1);
    expect(await doc.getOutline()).toBeNull();
  });
});
