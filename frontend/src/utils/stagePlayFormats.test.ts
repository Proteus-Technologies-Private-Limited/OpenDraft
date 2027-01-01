/**
 * Stage play and musical formats: act and scene page breaks, act-scene-page
 * numbers, the play title page, the Musical Numbers list and the UK layout.
 */
import { describe, it, expect } from 'vitest';
import { computeBreaks, buildTemplateHints, getPageMetrics } from '../editor/pagination';
import { DEFAULT_PAGE_LAYOUT, resolveHFFields, useEditorStore, type PageLayout } from '../stores/editorStore';
import { adoptTemplatePageLayout } from './applyScriptFormat';
import { ONE_HOUR_DRAMA_TEMPLATE } from '../stores/templates/oneHourDramaTemplate';
import { block, doc, pmDoc } from '../test/screenplaySchema';
import { templateBreakApplies, startsOwnPage, withLayoutBreaks } from './pageBreaks';
import { actScenesByPage, formatActScenePage, pageOfFromBreaks, usesActScenePage } from './actScenePages';
import { collectMusicalNumbers } from './musicalNumbers';
import { buildTitlePageBlocks, keptArrangement, titlePageLines } from './titlePageBlocks';
import { besideSpeechIds, speechBesideOn } from './speechBeside';
import { STAGE_PLAY_TEMPLATE } from '../stores/templates/stagePlayTemplate';
import { STAGE_PLAY_UK_TEMPLATE } from '../stores/templates/stagePlayUkTemplate';
import { MUSICAL_TEMPLATE, SONG_TITLE_ID } from '../stores/templates/musicalTemplate';
import { MULTICAM_SITCOM_TEMPLATE } from '../stores/templates/multicamSitcomTemplate';
import { MANUSCRIPT_TEMPLATE } from '../stores/templates/manuscriptTemplate';

const stageLayout: PageLayout = { ...DEFAULT_PAGE_LAYOUT, ...STAGE_PLAY_TEMPLATE.pageLayout };
const breaksFor = (json: ReturnType<typeof doc>, tpl = STAGE_PLAY_TEMPLATE) =>
  computeBreaks(pmDoc(json), stageLayout, buildTemplateHints(tpl));

describe('an act heads the page its first scene starts on', () => {
  it('breaks before every scene but not between an act and its first scene', () => {
    const result = breaksFor(doc(
      block('newAct', 'ACT I'),
      block('sceneHeading', 'SCENE 1'),
      block('action', 'Something happens.'),
      block('sceneHeading', 'SCENE 2'),
      block('action', 'More happens.'),
      block('newAct', 'ACT II'),
      block('sceneHeading', 'SCENE 1'),
      block('action', 'The end.'),
    ));
    expect(result.breaks.map((b) => b.nodeIndex)).toEqual([3, 5]);
  });

  it('leaves a format\'s own breaks as they were: multi-cam acts and manuscript parts keep their own page', () => {
    const sitcom = breaksFor(doc(
      block('newAct', 'COLD OPEN'),
      block('sceneHeading', 'INT. LIVING ROOM - DAY'),
      block('action', 'A BEAT.'),
      block('newAct', 'ACT ONE'),
      block('sceneHeading', 'INT. KITCHEN - DAY'),
    ), MULTICAM_SITCOM_TEMPLATE);
    expect(sitcom.breaks.map((b) => b.nodeIndex)).toEqual([1, 3, 4]);
    const book = computeBreaks(pmDoc(doc(
      block('newAct', 'PART ONE'), block('sceneHeading', 'Chapter One'), block('action', 'x'),
      block('sceneHeading', 'Chapter Two'), block('action', 'y'),
      block('newAct', 'PART TWO'), block('sceneHeading', 'Chapter Three'), block('action', 'z'),
    )), DEFAULT_PAGE_LAYOUT, buildTemplateHints(MANUSCRIPT_TEMPLATE));
    expect(book.breaks.map((b) => b.nodeIndex)).toEqual([1, 3, 5, 6]);
  });

  it('still breaks between two acts and for a manual break', () => {
    const stage = withLayoutBreaks(new Set(['newAct']), { pageBreaksBefore: ['sceneHeading'] });
    expect(templateBreakApplies('newAct', 'newAct', stage)).toBe(true);
    expect(templateBreakApplies('sceneHeading', 'newAct', stage)).toBe(false);
    expect(templateBreakApplies('sceneHeading', 'action', stage)).toBe(true);
    expect(startsOwnPage({ type: 'sceneHeading', attrs: { startsNewPage: true } }, stage, { after: 'newAct' })).toBe(true);
  });

  it('breaks before a scene after an act heading that did not open the page', () => {
    // Scene breaks from the page layout, no act breaks: the act heading sits mid-page.
    const scenesOnly = withLayoutBreaks(new Set<string>(), { pageBreaksBefore: ['sceneHeading'] });
    expect(templateBreakApplies('sceneHeading', 'newAct', scenesOnly)).toBe(true);
    expect(startsOwnPage({ type: 'sceneHeading' }, scenesOnly, { after: 'newAct' })).toBe(true);
    // A format's own scene breaks always apply.
    expect(templateBreakApplies('sceneHeading', 'newAct', new Set(['newAct', 'sceneHeading']))).toBe(true);
  });
});

describe('the script\'s own page breaks', () => {
  it('adds them to the format\'s, and leaves a script without them as it was', () => {
    const format = new Set(['newAct']);
    expect([...withLayoutBreaks(format, { pageBreaksBefore: ['sceneHeading'] })]).toEqual(['newAct', 'sceneHeading']);
    expect(withLayoutBreaks(format, {})).toBe(format);
    expect(withLayoutBreaks(format, null)).toBe(format);
  });

  it('starts a new stage play on scene breaks, and leaves an existing one alone', () => {
    const scenes = doc(block('newAct', 'ACT I'), block('sceneHeading', 'SCENE 1'), block('action', 'x'), block('sceneHeading', 'SCENE 2'));
    const hints = buildTemplateHints(STAGE_PLAY_TEMPLATE);
    const existing = computeBreaks(pmDoc(scenes), DEFAULT_PAGE_LAYOUT, hints);
    const fresh = computeBreaks(pmDoc(scenes), { ...DEFAULT_PAGE_LAYOUT, ...STAGE_PLAY_TEMPLATE.pageLayout }, hints);
    expect(existing.breaks.map((b) => b.nodeIndex)).toEqual([]);
    expect(fresh.breaks.map((b) => b.nodeIndex)).toEqual([3]);
  });
});

describe('act-scene-page numbers', () => {
  it('numbers each page by the act and scene at its top', () => {
    const result = breaksFor(doc(
      block('castList', 'MARY, 40s.'),
      block('newAct', 'ACT I'),
      block('sceneHeading', 'SCENE 1'),
      block('action', 'Something happens.'),
      block('sceneHeading', 'SCENE 2'),
      block('action', 'More happens.'),
      block('newAct', 'ACT II'),
      block('sceneHeading', 'SCENE 1'),
    ));
    expect(result.actScenes).toEqual([
      { act: 0, scene: 0 }, { act: 1, scene: 1 }, { act: 1, scene: 2 }, { act: 2, scene: 1 },
    ]);
    expect(result.actScenes!.map((a, i) => formatActScenePage(a, i + 1))).toEqual(['1', 'I-1-2', 'I-2-3', 'II-1-4']);
  });

  it('carries the scene onto a page no heading opens', () => {
    const types = ['newAct', 'sceneHeading', 'action', 'action', 'sceneHeading'].map((type) => ({ type }));
    const pages = [1, 1, 1, 2, 3];
    expect(actScenesByPage(types, (i) => pages[i], 3)).toEqual([
      { act: 1, scene: 1 }, { act: 1, scene: 1 }, { act: 1, scene: 2 },
    ]);
  });

  it('places nodes on pages from the breaks, the title page as page 0', () => {
    const pageOf = pageOfFromBreaks([
      { nodeIndex: 2, pageNumber: 1, isTitlePage: true },
      { nodeIndex: 5, pageNumber: 2, isTitlePage: false },
    ]);
    expect([0, 1, 2, 4, 5, 9].map(pageOf)).toEqual([0, 0, 1, 1, 2, 2]);
    expect(pageOfFromBreaks([])(3)).toBe(1);
  });

  it('resolves the header field and leaves out what the page lacks', () => {
    expect(resolveHFFields('{act-scene-page}', 51, 90, 'T', '', { act: 2, scene: 1 })).toBe('II-1-51');
    expect(resolveHFFields('{act-scene-page}', 3, 90, 'T', '', { act: 2, scene: 0 })).toBe('II-3');
    expect(resolveHFFields('{act-scene-page}', 4, 90, 'T', '')).toBe('4');
  });

  it('is computed only when a header or footer prints it', () => {
    expect(usesActScenePage(stageLayout)).toBe(true);
    expect(usesActScenePage(DEFAULT_PAGE_LAYOUT)).toBe(false);
    expect(computeBreaks(pmDoc(doc(block('action', 'x'))), DEFAULT_PAGE_LAYOUT).actScenes).toBeUndefined();
  });
});

describe('the stage play format', () => {
  it('starts every act on a new page, and a new play every scene too, with the cast list on and (Cont.)', () => {
    expect(STAGE_PLAY_TEMPLATE.forceBreakBefore).toEqual(['newAct']);
    expect(STAGE_PLAY_TEMPLATE.pageLayout?.pageBreaksBefore).toEqual(['sceneHeading']);
    expect(STAGE_PLAY_TEMPLATE.rules.castList.enabled).toBe(true);
    expect(STAGE_PLAY_TEMPLATE.pageLayout?.moresContds?.contdText).toBe('(Cont.)');
    // Enter after a scene heading stays as it was for existing plays; the new formats open on Setting.
    expect(STAGE_PLAY_TEMPLATE.rules.sceneHeading.nextOnEnter).toBe('stageDirection');
    expect(STAGE_PLAY_TEMPLATE.rules.setting.nextOnEnter).toBe('atRise');
  });

  it('lays a play title page out halfway down with the copyright at the bottom left', () => {
    const data = { tpTitle: 'The Bench', tpGenre: 'A Comedy in Two Acts', tpWrittenBy: 'A. Writer', tpCredit: 'by', tpCopyright: '© 2026', tpContact: 'agent@example.com' };
    const play = buildTitlePageBlocks(data, DEFAULT_PAGE_LAYOUT, 'play');
    const screenplay = buildTitlePageBlocks(data, DEFAULT_PAGE_LAYOUT);
    const titleAt = (blocks: typeof play) => blocks.findIndex((b) => b.attrs?.field === 'title');
    expect(titleAt(play)).toBeGreaterThan(titleAt(screenplay));
    const { titleLine, pageLines } = titlePageLines(DEFAULT_PAGE_LAYOUT, 'play', 4);
    expect(titleLine).toBeGreaterThan(pageLines / 2 - 6);
    expect(play.find((b) => b.attrs?.field === 'author')?.content?.[0]?.text).toBe('A Comedy in Two Acts\nby\nA. Writer');
    expect(play.find((b) => b.attrs?.field === 'copyright')?.attrs?.tpAlign).toBe('left');
    expect(play.find((b) => b.attrs?.field === 'contact')?.attrs?.tpAlign).toBeUndefined();
    expect(screenplay.find((b) => b.attrs?.field === 'copyright')?.attrs?.tpAlign).toBeUndefined();
  });

  it('keeps an older play\'s title page as it was laid out', () => {
    const data = { tpTitle: 'The Bench', tpWrittenBy: 'A. Writer', tpCredit: 'by', tpCopyright: '© 2026' };
    const lines = getPageMetrics(DEFAULT_PAGE_LAYOUT).linesPerPage;
    expect(keptArrangement('play', buildTitlePageBlocks(data, DEFAULT_PAGE_LAYOUT), lines)).toBe('standard');
    expect(keptArrangement('play', buildTitlePageBlocks(data, DEFAULT_PAGE_LAYOUT, 'play'), lines)).toBe('play');
    expect(keptArrangement('play', [], lines)).toBe('play');
    expect(keptArrangement('shortStory', buildTitlePageBlocks(data, DEFAULT_PAGE_LAYOUT), lines)).toBe('shortStory');
  });
});

describe('the musical format', () => {
  it('sets lyrics in capitals, not italics', () => {
    expect(MUSICAL_TEMPLATE.rules.lyrics.textTransform).toBe('uppercase');
    expect(MUSICAL_TEMPLATE.rules.lyrics.italic).toBe(false);
    expect(MUSICAL_TEMPLATE.forceBreakBefore).toEqual(STAGE_PLAY_TEMPLATE.forceBreakBefore);
  });

  it('lists each song by act and scene with who sings it, a duet included', () => {
    const song = (text: string) => ({ type: 'customElement', attrs: { customTypeId: SONG_TITLE_ID }, content: [{ type: 'text', text }] });
    const numbers = collectMusicalNumbers(doc(
      block('newAct', 'ACT I'),
      block('sceneHeading', 'SCENE 1'),
      song('#1 "MORNING"'),
      block('character', 'MARY'),
      block('lyrics', 'Wake up'),
      block('character', 'TOM'),
      block('dialogue', 'Spoken, not sung.'),
      block('sceneHeading', 'SCENE 2'),
      song('#2 "TOGETHER"'),
      {
        type: 'dualDialogue',
        content: [
          { type: 'dualDialogueColumn', content: [block('character', 'MARY'), block('lyrics', 'Side by side')] },
          { type: 'dualDialogueColumn', content: [block('character', 'TOM (CONT\'D)'), block('lyrics', 'Side by side')] },
        ],
      },
    ));
    expect(numbers).toEqual([
      { number: 1, act: 'ACT I', scene: 'SCENE 1', title: '#1 "MORNING"', nodeIndex: 2, singers: ['MARY'] },
      { number: 2, act: 'ACT I', scene: 'SCENE 2', title: '#2 "TOGETHER"', nodeIndex: 8, singers: ['MARY', 'TOM'] },
    ]);
  });

  it('lets a duet hold lyrics in dual dialogue', () => {
    const json = doc({
      type: 'dualDialogue',
      content: [
        { type: 'dualDialogueColumn', content: [block('character', 'MARY'), block('lyrics', 'La')] },
        { type: 'dualDialogueColumn', content: [block('character', 'TOM'), block('lyrics', 'La')] },
      ],
    });
    expect(() => pmDoc(json).check()).not.toThrow();
  });
});

describe('the UK stage play layout', () => {
  it('runs the character name into the speech beside it', () => {
    expect(STAGE_PLAY_UK_TEMPLATE.rules.character.speechBeside).toBe(true);
    expect(STAGE_PLAY_UK_TEMPLATE.rules.dialogue.leftIndent).toBe(STAGE_PLAY_UK_TEMPLATE.rules.character.rightIndent);
    // The speech-beside layout, so pagination, PDF and Word draw it too.
    expect(speechBesideOn(STAGE_PLAY_UK_TEMPLATE)).toBe(true);
    expect([...besideSpeechIds(STAGE_PLAY_UK_TEMPLATE)].sort()).toEqual(['dialogue', 'lyrics', 'parenthetical']);
    expect(speechBesideOn(STAGE_PLAY_TEMPLATE)).toBe(false);
  });
});

describe('a format\'s page settings on an empty script', () => {
  it('drops what the last format brought, and keeps what the writer set', () => {
    const store = useEditorStore.getState();
    store.setPageLayout({ ...DEFAULT_PAGE_LAYOUT, fontSize: 13, headerContent: { left: 'MY SHOW', center: '', right: '' } });
    adoptTemplatePageLayout(ONE_HOUR_DRAMA_TEMPLATE, null);
    expect(useEditorStore.getState().pageLayout.fontSize).toBe(13);
    expect(useEditorStore.getState().pageLayout.headerContent?.left).toBe('MY SHOW');

    adoptTemplatePageLayout(STAGE_PLAY_TEMPLATE, ONE_HOUR_DRAMA_TEMPLATE);
    expect(useEditorStore.getState().pageLayout.pageBreaksBefore).toEqual(['sceneHeading']);
    expect(useEditorStore.getState().pageLayout.fontSize).toBe(13);
    adoptTemplatePageLayout(ONE_HOUR_DRAMA_TEMPLATE, STAGE_PLAY_TEMPLATE);
    const after = useEditorStore.getState().pageLayout;
    expect(after.pageBreaksBefore).toBeUndefined();
    expect(after.moresContds).toEqual(DEFAULT_PAGE_LAYOUT.moresContds);
    expect(after.headerContent).toEqual(DEFAULT_PAGE_LAYOUT.headerContent);
    expect(after.fontSize).toBe(13);
  });
});
