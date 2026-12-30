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
import type { FormattingTemplate } from '../stores/formattingTypes';
import { UPLOAD_SITES, checkUpload, guessUploadKind, laterEpisode, type UploadKind, type UploadScript } from './uploadCheck';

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
