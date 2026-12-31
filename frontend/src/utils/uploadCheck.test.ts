import { describe, expect, it } from 'vitest';
import { getSchema, type JSONContent } from '@tiptap/core';
import FontFamily from '@tiptap/extension-font-family';
import TextStyle from '@tiptap/extension-text-style';
import { testExtensions } from '../test/screenplaySchema';
import { buildTemplateHints } from '../editor/pagination';
import { DEFAULT_PAGE_LAYOUT, type PageLayout } from '../stores/editorStore';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';
import { ANIMATION_TEMPLATE } from '../stores/templates/animationTemplate';
import { HALF_HOUR_SINGLE_CAM_TEMPLATE } from '../stores/templates/halfHourSingleCamTemplate';
import { MULTICAM_SITCOM_TEMPLATE } from '../stores/templates/multicamSitcomTemplate';
import { ONE_HOUR_DRAMA_TEMPLATE } from '../stores/templates/oneHourDramaTemplate';
import { STAGE_PLAY_TEMPLATE } from '../stores/templates/stagePlayTemplate';
import { buildTitlePageBlocks, type TitlePageFields } from './titlePageBlocks';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { UPLOAD_KINDS, UPLOAD_SITES, UPLOAD_SITE_IDS, checkUpload, guessUploadKind, guideFor, kindFor, laterEpisode, questionsFor, type UploadKind, type UploadScript, type UploadSite } from './uploadCheck';

const schema = getSchema([...testExtensions, TextStyle, FontFamily]);
const site = UPLOAD_SITES.blackList;

const block = (type: string, text: string, fontFamily?: string): JSONContent => ({
  type, content: [{ type: 'text', text, ...(fontFamily ? { marks: [{ type: 'textStyle', attrs: { fontFamily } }] } : {}) }],
});
/** One-line actions, 27 to a page: 54 lines, each after a blank one. */
const actions = (pages: number): JSONContent[] => Array.from({ length: pages * 27 }, (_, i) => block('action', `Beat ${i}.`));

function script(nodes: JSONContent[], over: Partial<UploadScript> & { layout?: PageLayout } = {}, template: FormattingTemplate = INDUSTRY_STANDARD_TEMPLATE): UploadScript {
  return {
    doc: schema.nodeFromJSON({ type: 'doc', content: nodes }),
    title: 'Harbour', layout: DEFAULT_PAGE_LAYOUT, hints: buildTemplateHints(template), footnotes: null,
    font: 'Courier Prime', template, titlePage: true, ...over,
  };
}
const check = (s: UploadScript, kind: UploadKind = 'feature') => checkUpload(s, site, kind);
const find = (s: UploadScript, id: string, kind?: UploadKind) => check(s, kind).find((f) => f.id === id);

describe('upload check', () => {
  it('passes a feature of the right length in standard format', () => {
    const findings = check(script(actions(90)));
    expect(findings.map(({ id, level }) => [id, level])).toEqual([['pages', 'ok'], ['fontOk', 'ok'], ['marginsOk', 'ok']]);
    expect(findings[0].values).toEqual({ total: 90, min: 65, max: 160 });
  });

  it('uses each kind of script\'s own page limits, ends included', () => {
    const level = (pages: number, kind: UploadKind) => find(script(actions(pages)), 'pages', kind)!.level;
    for (const [kind, min, max] of [['feature', 65, 160], ['oneHour', 45, 75], ['halfHour', 20, 45], ['multiCam', 35, 65]] as const) {
      expect([level(min - 1, kind), level(min, kind), level(max, kind), level(max + 1, kind)], kind).toEqual(['fix', 'ok', 'ok', 'fix']);
    }
  });

  it('mentions the title page only when it takes the PDF over the limit', () => {
    const title: JSONContent = { type: 'titlePage', attrs: { field: 'title', tpTitle: 'Harbour' }, content: [{ type: 'text', text: 'Harbour' }] };
    expect(find(script([title, ...actions(160)]), 'titlePage')?.values).toEqual({ total: 161 });
    expect(find(script([title, ...actions(160)]), 'pages')?.level).toBe('ok');
    expect(find(script([title, ...actions(159)]), 'titlePage')).toBeUndefined();
    expect(find(script([title, ...actions(160)], { titlePage: false }), 'titlePage')).toBeUndefined();
  });

  it('reports a font other than Courier, with its pages', () => {
    expect(find(script(actions(70), { font: 'Arial' }), 'font')?.values).toEqual({ font: 'Arial' });
    for (const font of ['Courier New', 'Courier Final Draft']) expect(find(script(actions(70), { font }), 'font')).toBeUndefined();
    const mixed = script([...actions(2), block('action', 'A SIGN', 'Georgia'), block('action', 'Plain', 'Courier New'), ...actions(70)]);
    expect(find(mixed, 'fontRuns')).toMatchObject({ level: 'fix', values: { fonts: 'Georgia' }, pages: [3] });
    expect(find(mixed, 'fontOk')).toBeUndefined();
  });

  it('only advises on a title page font', () => {
    const s = script([{ ...block('titlePage', 'HARBOUR', 'Bebas Neue'), attrs: { field: 'title', tpTitle: 'HARBOUR' } }, ...actions(70)]);
    expect(find(s, 'titleFont')).toMatchObject({ level: 'advice', values: { fonts: 'Bebas Neue' } });
    expect(find(s, 'fontRuns')).toBeUndefined();
  });

  it('reports size, margins and paper', () => {
    const page = (over: Partial<PageLayout>) => script(actions(70), { layout: { ...DEFAULT_PAGE_LAYOUT, ...over } });
    expect(find(page({ fontSize: 11 }), 'fontSize')?.values).toEqual({ size: 11 });
    expect(find(page({ topMargin: 36 }), 'margins')).toMatchObject({ level: 'fix', values: { top: 0.5, bottom: 1 } });
    expect(find(page({ topMargin: 108 }), 'margins')?.level).toBe('advice');
    // Final Draft's own page.
    expect(find(page({ topMargin: 90, bottomMargin: 62 }), 'marginsOk')?.level).toBe('ok');
    expect(find(page({ pageWidth: 8.27, pageHeight: 11.69 }), 'paper')?.level).toBe('advice');
    expect(find(page({ pageWidth: 8 }), 'paper')?.level).toBe('fix');
  });

  it('asks for double-spaced dialogue in multi-camera scripts only', () => {
    expect(find(script(actions(40)), 'dialogueSpacing', 'multiCam')?.level).toBe('fix');
    const sitcom = script(actions(40), {}, MULTICAM_SITCOM_TEMPLATE);
    expect(find(sitcom, 'dialogueSpacingOk', 'multiCam')?.level).toBe('ok');
    expect(find(sitcom, 'lineSpacing', 'multiCam')).toBeUndefined();
    expect(find(sitcom, 'lineSpacing', 'halfHour')?.level).toBe('advice');
    const open = { ...INDUSTRY_STANDARD_TEMPLATE, lineSpacing: 1.25 };
    expect(find(script(actions(70), {}, open), 'lineSpacing')?.level).toBe('advice');
  });

  it('measures the tag, up to the next act or the end', () => {
    const pilot = (tag: JSONContent[]) => script([
      block('newAct', 'ACT ONE'), ...actions(25), block('endOfAct', 'END OF ACT ONE'), block('newAct', 'TAG'), ...tag,
    ], {}, HALF_HOUR_SINGLE_CAM_TEMPLATE);
    expect(find(pilot(actions(2)), 'tagOk', 'halfHour')?.level).toBe('ok');
    const long = find(pilot(actions(4)), 'tag', 'halfHour')!;
    expect(long.level).toBe('advice');
    expect(long.values.length).toBeGreaterThan(4);
    expect(long.values.length).toBeLessThan(4.2);
    expect(long.pages).toEqual([27]);
    expect(find(pilot([...actions(1), block('newAct', 'ACT TWO'), ...actions(5)]), 'tag', 'halfHour')).toBeUndefined();
    // A film has no tag to measure.
    expect(find(pilot(actions(4)), 'tag', 'feature')).toBeUndefined();
  });

  it('spots a later episode, and leaves pilots alone', () => {
    expect(laterEpisode(['Harbour S01E04'])).toBe('S01E04');
    expect(laterEpisode(['Harbour S2E1'])).toBe('S2E1');
    expect(laterEpisode(['Harbour', 'Episode 3: The Tide'])).toBe('Episode 3');
    expect(laterEpisode(['EPISODE #204'])).toBe('EPISODE #204');
    for (const pilot of ['S01E01', 'Episode 1', 'Episode 101', 'Pilot', 'The Last Episode', 'Step 12']) {
      expect(laterEpisode([pilot]), pilot).toBeNull();
    }
    expect(find(script(actions(50), { title: 'Harbour - Episode 2' }), 'laterEpisode', 'oneHour')?.level).toBe('advice');
    expect(find(script(actions(70), { title: 'Harbour - Episode 2' }), 'laterEpisode')).toBeUndefined();
  });

  it('says when the script is not a film or TV script', () => {
    expect(find(script(actions(70), {}, STAGE_PLAY_TEMPLATE), 'format')?.level).toBe('fix');
    expect(find(script(actions(70)), 'format')).toBeUndefined();
  });

  it('starts on the kind the format suggests', () => {
    expect([INDUSTRY_STANDARD_TEMPLATE, ONE_HOUR_DRAMA_TEMPLATE, HALF_HOUR_SINGLE_CAM_TEMPLATE, ANIMATION_TEMPLATE, MULTICAM_SITCOM_TEMPLATE]
      .map(guessUploadKind)).toEqual(['feature', 'oneHour', 'halfHour', 'halfHour', 'multiCam']);
  });
});

describe('contest rules', () => {
  /** A title page as Format → Title Page and the importers lay it out. */
  const laidOut = (fields: TitlePageFields) => buildTitlePageBlocks({ tpTitle: 'Harbour', ...fields }) as JSONContent[];

  const { blackList, nicholl, page, austin } = UPLOAD_SITES;
  const findAt = (at: UploadSite, s: UploadScript, id: string, kind: UploadKind = 'feature') =>
    checkUpload(s, at, kind).find((f) => f.id === id);
  const titlePage = (attrs: Record<string, string>): JSONContent[] => [
    { type: 'titlePage', attrs: { field: 'title', tpTitle: 'Harbour', ...attrs }, content: [{ type: 'text', text: 'Harbour' }] },
  ];

  it('holds Nicholl to 80 to 125 pages, ends included', () => {
    expect([79, 80, 125, 126].map((n) => findAt(nicholl, script(actions(n)), 'pages')!.level)).toEqual(['fix', 'ok', 'ok', 'fix']);
  });

  it('takes features only at Nicholl', () => {
    expect(UPLOAD_KINDS.map((kind) => kindFor(nicholl, kind))).toEqual(UPLOAD_KINDS.map(() => 'feature'));
    expect(findAt(nicholl, script(actions(90), {}, ONE_HOUR_DRAMA_TEMPLATE), 'featureOnly', 'oneHour')?.level).toBe('fix');
    expect(findAt(nicholl, script(actions(90), {}, STAGE_PLAY_TEMPLATE), 'featureOnly')?.level).toBe('fix');
    expect(findAt(nicholl, script(actions(90)), 'featureOnly')).toBeUndefined();
    expect(findAt(page, script(actions(60), {}, ONE_HOUR_DRAMA_TEMPLATE), 'featureOnly', 'oneHour')).toBeUndefined();
  });

  it('only advises on PAGE\'s lengths, up to the 135 pages it accepts', () => {
    const levels = (kind: UploadKind, pages: number[]) => pages.map((n) => findAt(page, script(actions(n)), 'pagesAbout', kind)?.level);
    expect(levels('feature', [79, 80, 120, 121, 135, 136])).toEqual(['advice', 'ok', 'ok', 'advice', 'advice', undefined]);
    expect(levels('oneHour', [29, 30, 75, 76])).toEqual(['advice', 'ok', 'ok', 'advice']);
    expect(findAt(page, script(actions(136)), 'tooLong')).toMatchObject({ level: 'fix', values: { total: 136, max: 135 } });
    expect(findAt(page, script(actions(29)), 'pagesUnder', 'short')?.level).toBe('ok');
    expect(findAt(page, script(actions(30)), 'pagesUnder', 'short')).toMatchObject({ level: 'advice', values: { total: 30, limit: 30 } });
  });

  it('uses Austin\'s own range for each category', () => {
    for (const [kind, min, max] of [['feature', 90, 120], ['oneHour', 45, 70], ['halfHour', 22, 40], ['multiCam', 52, 58]] as const) {
      expect([min - 1, min, max, max + 1].map((n) => findAt(austin, script(actions(n)), 'pagesAbout', kind)!.level), kind)
        .toEqual(['advice', 'ok', 'ok', 'advice']);
    }
    expect([4, 5, 40, 41].map((n) => findAt(austin, script(actions(n)), 'pages', 'short')!.level)).toEqual(['fix', 'ok', 'ok', 'fix']);
    expect(findAt(austin, script(actions(140)), 'readTo')).toBeUndefined();
    expect(findAt(austin, script(actions(141)), 'readTo')).toMatchObject({ level: 'advice', values: { page: 140 } });
  });

  it('warns about the title page only where the rules leave it open', () => {
    expect(findAt(nicholl, script([...titlePage({}), ...actions(125)]), 'titlePage')?.values).toEqual({ total: 126 });
    // PAGE says it does not count, and Austin's 120 is not a limit.
    expect(findAt(page, script([...titlePage({}), ...actions(135)]), 'titlePage')).toBeUndefined();
    expect(findAt(austin, script([...titlePage({}), ...actions(120)]), 'titlePage')).toBeUndefined();
  });

  it('finds the writer on the title page, unless it is left out of the PDF', () => {
    for (const attrs of [{ tpWrittenBy: 'Ann Lee' }, { tpContact: 'ann@example.com' }] as Record<string, string>[]) {
      const named = [...titlePage(attrs), ...actions(90)];
      for (const at of [nicholl, page, austin]) expect(findAt(at, script(named), 'writerTitlePage')?.level).toBe('fix');
      expect(findAt(blackList, script(named), 'writerTitlePage')).toBeUndefined();
      expect(findAt(nicholl, script(named, { titlePage: false }), 'writerTitlePage')).toBeUndefined();
    }
    const typed = (field: string, text: string): JSONContent => ({ type: 'titlePage', attrs: { field }, content: [{ type: 'text', text }] });
    expect(findAt(nicholl, script([...titlePage({}), typed('author', 'Ann Lee'), ...actions(90)]), 'writerTitlePage')?.level).toBe('fix');
    expect(findAt(austin, script([...titlePage({ tpBasedOn: 'Based on the novel by Jo March' }), typed('author', 'Based on the novel by Jo March'), ...actions(90)]), 'writerTitlePage')).toBeUndefined();
    expect(findAt(nicholl, script([...titlePage({ tpWgaRegistration: '12345' }), ...actions(90)]), 'writerTitlePage')).toBeUndefined();
  });

  it('leaves the credit out of the name', () => {
    const page = laidOut({ tpWrittenBy: 'Ann Lee' });
    expect(page.some((node) => node.content?.[0]?.text === 'Written by\nAnn Lee')).toBe(true);
    const at = (text: string, fields: TitlePageFields = { tpWrittenBy: 'Ann Lee' }) =>
      findAt(nicholl, script([...laidOut(fields), ...actions(2), block('action', text), ...actions(88)]), 'writerScript');
    expect(at('A novel written by his father.')).toBeUndefined();
    expect(at('ANN LEE waves.')?.pages).toEqual([3]);
    expect(at('A film from the sea.', { tpCredit: 'A film from', tpWrittenBy: 'Ann Lee' })).toBeUndefined();
    expect(at('Jo March waves.', { tpWrittenBy: 'Ann Lee', tpBasedOn: 'Based on the novel by\nJo March' })).toBeUndefined();
    expect(at('Sammy Davis waves.', { tpWrittenBy: 'Sammy Davis, Jr.' })?.pages).toEqual([3]);
    expect(at('Mara O\u2019Hara waves.', { tpWrittenBy: "Mara O'Hara" })?.pages).toEqual([3]);
  });

  it('finds a name left elsewhere on the title page', () => {
    const at = (fields: TitlePageFields, writer?: UploadScript['writer']) =>
      findAt(nicholl, script([...laidOut(fields), ...actions(90)], { writer }), 'writerTitlePage')?.level;
    for (const line of ['\u00a9 2026 Jane Doe', 'Copyright (c) 2025-2026 by Jane Doe', '(C) Jane Doe. All rights reserved.']) {
      expect(at({ tpCopyright: line }), line).toBe('fix');
    }
    for (const line of ['\u00a9 2026', 'Copyright 2026. All rights reserved.']) expect(at({ tpCopyright: line }), line).toBeUndefined();
    expect(at({ tpWgaRegistration: 'WGA #1234567' })).toBeUndefined();
    // The project knows a name the page does not credit.
    expect(at({ tpNotes: 'Draft for Jane Doe' }, { author: 'Jane Doe', contact: '' })).toBe('fix');
    expect(at({ tpNotes: 'Draft for the reading' }, { author: 'Jane Doe', contact: '' })).toBeUndefined();
  });

  it('finds the project\'s writer in the header and the script', () => {
    const s = script([...actions(2), block('action', 'A film by Jane Doe.'), ...actions(88)], {
      writer: { author: 'Jane Doe', contact: '' },
      layout: { ...DEFAULT_PAGE_LAYOUT, headerContent: { left: 'Doe / {title}', center: '', right: '{page}.' } },
    });
    expect(findAt(nicholl, s, 'writerScript')?.pages).toEqual([3]);
    expect(findAt(nicholl, s, 'writerHeader')?.level).toBe('fix');
    expect(findAt(nicholl, s, 'writerTitlePage')).toBeUndefined();
  });

  it('finds the writer in the header, by surname too', () => {
    const headed = (right: string) => script([...titlePage({ tpWrittenBy: 'Ann Lee' }), ...actions(90)],
      { titlePage: false, layout: { ...DEFAULT_PAGE_LAYOUT, headerContent: { left: '', center: '', right } } });
    expect(findAt(nicholl, headed('Lee / {title} / {page}'), 'writerHeader')?.level).toBe('fix');
    expect(findAt(nicholl, headed('Leeds / {page}'), 'writerHeader')).toBeUndefined();
    // A separator with nothing beside it names nobody.
    expect(findAt(nicholl, headed('/ {title}'), 'writerHeader')).toBeUndefined();
  });

  it('finds the writer in the script, by whole names only', () => {
    const named = (text: string, attrs: Record<string, string> = { tpWrittenBy: 'Ann Lee & Bo Roe', tpContact: 'Paris\nann@example.com' }) =>
      findAt(nicholl, script([...titlePage(attrs), ...actions(2), block('action', text), ...actions(88)]), 'writerScript');
    expect(named('A film by ANN LEE.')).toMatchObject({ level: 'fix', pages: [3] });
    expect(named('Bo Roe waves.')?.pages).toEqual([3]);
    expect(named('Write to ann@example.com')?.pages).toEqual([3]);
    for (const text of ['Joann Leeds waves.', 'Ann waves.', 'EXT. PARIS']) expect(named(text), text).toBeUndefined();
    expect(named('Prince waves.', { tpWrittenBy: 'Prince' })).toBeUndefined();
  });

  it('asks for page numbers at the top right where the rules do', () => {
    const headed = (right: string, center = '') => script(actions(100),
      { layout: { ...DEFAULT_PAGE_LAYOUT, headerContent: { left: '', center, right } } });
    expect(findAt(austin, headed('', '{page}'), 'pageNumbers')?.level).toBe('fix');
    expect(findAt(page, headed(''), 'pageNumbers')?.level).toBe('advice');
    expect(findAt(nicholl, headed(''), 'pageNumbers')).toBeUndefined();
    expect(findAt(austin, headed('{page}.'), 'pageNumbers')).toBeUndefined();
  });

  it('leaves The Black List\'s own television rules to it', () => {
    const episode = script(actions(55), { title: 'Harbour - Episode 2' });
    expect(findAt(page, episode, 'laterEpisode', 'oneHour')?.level).toBe('advice');
    // Austin also takes episodes of existing shows.
    expect(findAt(austin, episode, 'laterEpisode', 'oneHour')).toBeUndefined();
    expect(findAt(austin, episode, 'dialogueSpacing', 'multiCam')?.level).toBe('advice');
    expect(questionsFor(page, 'oneHour')).toContain('pilot');
    expect(questionsFor(page, 'short')).not.toContain('pilot');
  });

  it('links every site to its rules', () => {
    for (const id of UPLOAD_SITE_IDS) {
      const guide = guideFor(UPLOAD_SITES[id], 'feature');
      expect(guide.url).toMatch(/^https:/);
      expect(Boolean(guide.date) !== Boolean(guide.edition), id).toBe(true);
    }
  });
});
