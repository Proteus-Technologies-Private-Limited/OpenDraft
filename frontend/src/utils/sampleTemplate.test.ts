import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DOMParser as XmldomDOMParser } from '@xmldom/xmldom';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_FOOTER_CONTENT, DEFAULT_HEADER_CONTENT, DEFAULT_PAGE_LAYOUT, useEditorStore } from '../stores/editorStore';
import { SYSTEM_TEMPLATES } from '../stores/formattingTemplateStore';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { HALF_HOUR_SINGLE_CAM_ID } from '../stores/templates/halfHourSingleCamTemplate';
import { MULTICAM_SITCOM_ID } from '../stores/templates/multicamSitcomTemplate';
import { ONE_HOUR_DRAMA_ID } from '../stores/templates/oneHourDramaTemplate';
import { STAGE_PLAY_ID } from '../stores/templates/stagePlayTemplate';
import { actOutline } from './actStructure';
import { adoptTemplateSceneNumbers } from './applyScriptFormat';
import { fdxElementStyles } from './fdxParser';
import { screenplayFromPdfPages, type PdfPageText } from './pdfImport';
import { findSampleLayout, readSample, sampleTemplate, type SampleChoices, type SampleLayout } from './sampleTemplate';
import { parseTemplateDetails, serializeTemplateDetails } from './templateDetails';
import { parseTemplateSnapshot } from './templateSnapshot';

vi.mock('../components/Toast', () => ({ showToast: vi.fn() }));
(globalThis as unknown as { DOMParser: unknown }).DOMParser = XmldomDOMParser;

const node = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent =>
  ({ type, ...(attrs ? { attrs } : {}), content: text ? [{ type: 'text', text }] : [] });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const layoutOf = (content: JSONContent[], extra = {}) => findSampleLayout({ doc: doc(...content), title: 'The Show', ...extra });
const scene = (n = 1, attrs?: Record<string, unknown>) => node('sceneHeading', `INT. ROOM ${n} - DAY`, attrs);

const choicesFor = (sample: SampleLayout, change: Partial<SampleChoices> = {}): SampleChoices => ({
  name: 'Mine', description: 'd', base: SYSTEM_TEMPLATES[sample.suggestedBase], acts: sample.acts,
  actsBreak: sample.actsBreak ?? true, scenesBreak: sample.scenesBreak ?? false, sceneNumbering: sample.sceneNumbering,
  header: sample.header ?? DEFAULT_HEADER_CONTENT, footer: sample.footer ?? DEFAULT_FOOTER_CONTENT, ...change,
});

describe('acts of a sample', () => {
  it('reads teaser, acts and tag with their closing lines and scenes', () => {
    const { acts } = layoutOf([
      node('newAct', 'TEASER'), scene(1), node('endOfAct', 'END OF TEASER'),
      node('newAct', 'ACT ONE'), scene(2), scene(3), node('endOfAct', 'END OF ACT ONE'),
      node('newAct', 'TAG'), scene(4),
    ]);
    expect(acts).toEqual([
      { name: 'TEASER', end: 'END OF TEASER', scenes: 1 },
      { name: 'ACT ONE', end: 'END OF ACT ONE', scenes: 2 },
      { name: 'TAG', end: '', scenes: 1 },
    ]);
  });

  it('knows acts by their words where the file has no act elements', () => {
    const { acts, opensUntitled } = layoutOf([
      scene(1), node('action', 'ACT ONE', { textAlign: 'center' }), scene(2), node('action', 'End of act one is near, says Bob.'),
      node('action', 'END ACT ONE'), node('section', 'Act Two'), scene(3), node('dialogue', 'TAG'),
    ]);
    expect(acts.map((a) => [a.name, a.end])).toEqual([['ACT ONE', 'END ACT ONE'], ['Act Two', '']]);
    expect(opensUntitled).toBe(true);
  });

  it('skips a rundown in front of the script and acts that carry on', () => {
    const { acts } = layoutOf([
      node('action', 'COLD OPEN'), node('action', 'ACT ONE'),
      node('action', 'COLD OPEN'), scene(1),
      node('action', 'ACT ONE, SCENE A'), scene(2), node('action', 'ACT ONE, SCENE B'), scene(3), node('action', 'ACT ONE (CONT’D)'), scene(4),
    ]);
    expect(acts.map((a) => [a.name, a.scenes])).toEqual([['COLD OPEN', 1], ['ACT ONE', 3]]);
  });

  it('takes the automatic name of an act with no text', () => {
    expect(layoutOf([node('newAct', '', { actName: 'ACT ONE' }), scene()]).acts[0].name).toBe('ACT ONE');
  });
});

describe('scene numbers and layout', () => {
  it('tells numbers, letters and none apart', () => {
    expect(layoutOf([scene(1), scene(2)]).sceneNumbering).toBe('none');
    expect(layoutOf([scene(1, { sceneNumber: '1' }), scene(2, { sceneNumber: '2A' }), scene(3)]).sceneNumbering).toBe('numbers');
    const lettered = layoutOf([scene(1, { sceneNumber: 'A' }), scene(2, { sceneNumber: 'B' })]);
    expect(lettered.sceneNumbering).toBe('letters');
    expect(lettered.suggestedBase).toBe(MULTICAM_SITCOM_ID);
  });

  it('suggests an hour drama for a long script with acts and a half-hour for a short one', () => {
    const long = Array.from({ length: 100 }, (_, i) => [scene(i), node('action', 'He walks across the room and looks out. '.repeat(40))]).flat();
    expect(layoutOf([node('newAct', 'ACT ONE'), ...long]).suggestedBase).toBe(ONE_HOUR_DRAMA_ID);
    expect(layoutOf([node('newAct', 'ACT ONE'), scene()]).suggestedBase).toBe(HALF_HOUR_SINGLE_CAM_ID);
    const short = long.slice(0, 140);
    const four = ['ACT ONE', 'ACT TWO', 'ACT THREE', 'ACT FOUR'].flatMap((name) => [node('newAct', name), scene()]);
    expect(layoutOf([node('newAct', 'ACT ONE'), ...short]).suggestedBase).toBe(HALF_HOUR_SINGLE_CAM_ID);
    expect(layoutOf([...four, ...short]).suggestedBase).toBe(ONE_HOUR_DRAMA_ID);
  });
});

/** Printed pages: [x in inches, text, line number] on the standard 12pt grid. */
type Printed = [number, string, number];
const page = (lines: Printed[]): PdfPageText => ({
  width: 612, height: 792,
  lines: [...new Set(lines.map((l) => l[2]))].sort((a, b) => a - b).map((n) => ({
    y: n * 12, fontSize: 12,
    segments: lines.filter((l) => l[2] === n).map(([x, text]) => ({ x: x * 72, xEnd: x * 72 + text.length * 7.2, text })),
  })),
});
const samplePdf = (): PdfPageText[] => {
  const header = (n: number): Printed[] => [[1.5, 'THE SHOW 3/4/22', 3], [7, `${n}.`, 3]];
  return [
    page([[3.8, 'THE SHOW', 20], [3.8, 'Written by', 24], [3.8, 'A. Writer', 26]]),
    page([[3.9, 'TEASER', 7], [1.5, 'INT. HOUSE - DAY', 9], [1.5, 'A man waits.', 11], [3.4, 'END OF TEASER', 13]]),
    page([...header(2), [3.9, 'ACT ONE', 7], [1.5, 'INT. CAR - DAY', 9], [1.5, 'It drives.', 11], [1.5, 'EXT. ROAD - DAY', 13], [1.5, 'It stops.', 15]]),
    page([...header(3), [1.5, 'INT. BAR - DAY', 7], [1.5, 'She drinks.', 9], [3.4, 'END OF ACT ONE', 11]]),
    page([...header(4), [3.9, 'ACT TWO', 7], [1.5, 'INT. CAR - NIGHT', 9], [1.5, 'It starts.', 11]]),
  ];
};
const pdfLayout = () => {
  const pages = samplePdf();
  const parsed = screenplayFromPdfPages(pages);
  return findSampleLayout({ doc: parsed.doc, title: parsed.title, pdf: { pages, layout: parsed.layout ?? [] } });
};

describe('a PDF', () => {
  it('reads acts, page breaks, page count and header off the printed pages', () => {
    const found = pdfLayout();
    expect(found.acts.map((a) => [a.name, a.end])).toEqual([
      ['TEASER', 'END OF TEASER'], ['ACT ONE', 'END OF ACT ONE'], ['ACT TWO', ''],
    ]);
    expect(found).toMatchObject({
      pages: 4, pagesEstimated: false, actsBreak: true, scenesBreak: false, pageSize: null,
      header: { left: '{title} {date}', center: '', right: '{page}.' }, headerStartPage: 2, footer: null,
    });
  });

  it('is A4 when the sheet is', () => {
    const pages = samplePdf().map((p) => ({ ...p, width: 595.3, height: 841.9 }));
    const parsed = screenplayFromPdfPages(pages);
    const found = findSampleLayout({ doc: parsed.doc, title: '', pdf: { pages, layout: parsed.layout ?? [] } });
    expect(found.pageSize).toEqual({ pageWidth: 8.27, pageHeight: 11.69 });
  });
});

describe('the template', () => {
  it('starts a script on the sample’s acts without any of its scenes', () => {
    const sample = pdfLayout();
    const template = sampleTemplate(sample, choicesFor(sample));
    expect(template.starterDocument!.map((n) => (n.content![0] as { text: string }).text)).toEqual([
      'TEASER', 'INT. LOCATION - DAY', 'END OF TEASER',
      'ACT ONE', 'INT. LOCATION - DAY', 'END OF ACT ONE',
      'ACT TWO', 'INT. LOCATION - DAY',
    ]);
    expect(template.forceBreakBefore).toEqual(['newAct']);
    expect(template.pageLayout).toMatchObject({ headerContent: { left: '{title} {date}', right: '{page}.' }, headerStartPage: 2 });
    expect(actOutline(template as FormattingTemplate)).toMatchObject({ opener: 'TEASER', prefix: 'ACT ', endPrefix: 'END OF ' });
  });

  it('is a format a script can carry, whatever layout it starts from', () => {
    const sample = pdfLayout();
    for (const base of Object.values(SYSTEM_TEMPLATES)) {
      const template = { ...sampleTemplate(sample, choicesFor(sample, { base })), id: 'mine' };
      expect(parseTemplateSnapshot(JSON.parse(JSON.stringify(template)), 'mine'), base.id).not.toBeNull();
    }
  });

  it('never changes the built-in format it starts from', () => {
    const before = JSON.stringify(SYSTEM_TEMPLATES[ONE_HOUR_DRAMA_ID]);
    const sample = layoutOf([node('newAct', 'ACT ONE'), scene()], { fdxStyles: { sceneHeading: { bold: false, underline: true } } });
    const template = sampleTemplate(sample, choicesFor(sample, { base: SYSTEM_TEMPLATES[ONE_HOUR_DRAMA_ID] }));
    expect(template.rules!.sceneHeading).toMatchObject({ bold: false, underline: true });
    expect(JSON.stringify(SYSTEM_TEMPLATES[ONE_HOUR_DRAMA_ID])).toBe(before);
  });

  it('turns scene numbers on in a new script only when it asks', () => {
    useEditorStore.setState({ sceneNumbersVisible: false, sceneLetters: false });
    adoptTemplateSceneNumbers({ sceneLetters: true });
    expect(useEditorStore.getState()).toMatchObject({ sceneNumbersVisible: false, sceneLetters: true });
    adoptTemplateSceneNumbers({ sceneNumbers: true });
    expect(useEditorStore.getState()).toMatchObject({ sceneNumbersVisible: true, sceneLetters: false });
  });
});

describe('reading a file', () => {
  beforeEach(() => useEditorStore.setState({ sceneNumbersVisible: false, documentTitle: 'Open script' }));

  it('leaves the open script alone', async () => {
    const before = useEditorStore.getState();
    const found = await readSample('Pilot.fountain', '> COLD OPEN <\n\nINT. HOUSE - DAY #1#\n\nRain.\n\n> END OF COLD OPEN <\n');
    expect(found).toMatchObject({ title: 'Pilot', sceneNumbering: 'numbers', acts: [{ name: 'COLD OPEN', end: 'END OF COLD OPEN', scenes: 1 }] });
    expect(useEditorStore.getState()).toEqual(before);
  });

  it('takes an .odraft’s own format, or its built-in one as the start', async () => {
    const file = (content: object) => JSON.stringify({ odraft_version: 2, format: 'opendraft-script', meta: { title: 'Ep 2' }, content });
    const builtIn = await readSample('a.odraft', file({ ...doc(scene()), _templateId: MULTICAM_SITCOM_ID }));
    expect(builtIn).toMatchObject({ title: 'Ep 2', own: null, suggestedBase: MULTICAM_SITCOM_ID, scenesBreak: true });
    const custom = { ...SYSTEM_TEMPLATES[ONE_HOUR_DRAMA_ID], id: 'theirs', category: 'user' };
    const own = await readSample('a.odraft', file({ ...doc(scene()), _templateId: 'theirs', _templateSnapshot: custom }));
    expect(own.own?.id).toBe('theirs');
  });

  it('reads an .fdx’s element styles', () => {
    const styles = fdxElementStyles(`<FinalDraft><ElementSettings Type="New Act"><FontSpec Style="Underline+AllCaps"/>
      <ParagraphSpec Alignment="Center" SpaceBefore="24" StartsNewPage="Yes"/></ElementSettings></FinalDraft>`);
    expect(styles.newAct).toEqual({
      bold: false, italic: false, underline: true, textTransform: 'uppercase', textAlign: 'center', marginTop: 24, startsNewPage: true,
    });
    const found = layoutOf([node('newAct', 'ACT ONE'), scene()], { fdxStyles: styles, pageLayout: DEFAULT_PAGE_LAYOUT });
    expect(found.actsBreak).toBe(true);
    expect(found.styles.newAct).not.toHaveProperty('startsNewPage');
  });
});

describe('stored details of a template', () => {
  it('keeps the outline and page settings of every built-in format', () => {
    for (const template of Object.values(SYSTEM_TEMPLATES)) {
      const back = parseTemplateDetails(serializeTemplateDetails(template), template.rules);
      expect(back.starterDocument, template.id).toEqual(template.starterDocument);
      expect(back.pageLayout, template.id).toEqual(template.pageLayout);
    }
  });

  it('lets a copy of the stage play be saved in the Template Editor', () => {
    const copy = { ...SYSTEM_TEMPLATES[STAGE_PLAY_ID], id: 'copy' };
    expect(parseTemplateSnapshot(copy, 'copy')).not.toBeNull();
    expect(parseTemplateSnapshot({ ...copy, pageLayout: { pageBreaksBefore: 'sceneHeading' } }, 'copy')).toBeNull();
  });

  it('drops only what it cannot read', () => {
    const { rules } = SYSTEM_TEMPLATES[ONE_HOUR_DRAMA_ID];
    expect(parseTemplateDetails('{"pageTimeSeconds":-1,"scriptTypeGroup":"TV"}', rules)).toEqual({ scriptTypeGroup: 'TV' });
    expect(parseTemplateDetails('not json', rules)).toEqual({});
    expect(serializeTemplateDetails({ sceneNumbers: false })).toBeNull();
  });
});
