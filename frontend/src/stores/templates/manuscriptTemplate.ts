/**
 * Manuscript: a novel or other prose book, in standard manuscript format.
 *
 *                     CHAPTER ONE              ← Chapter: starts a new page
 *
 *          The lighthouse had not gone dark    ← Paragraph: double-spaced,
 *     in twenty years.                            first line indented ½"
 *          Mara climbed …
 *                          #                   ← Scene Break
 *
 * Chapter is the Scene Heading underneath, so the navigator, index cards,
 * outline and reports work chapter by chapter with nothing new to learn; Part
 * is New Act. Paragraphs sit flush against each other, as in print — the
 * indent is what separates them (utils/firstLineIndent).
 *
 * Set in Times New Roman 12, which is what manuscript submissions ask for (the
 * Black List turns away any other face). The page is still laid out on the
 * Courier grid every format shares — double-spaced, an inch or more of margin —
 * and Times, being narrower, fits each line inside it. The title page carries
 * a word count the editor keeps current (utils/titlePageWordCount). The running
 * head (surname / title / page) is the writer's own, set in Header & Footer.
 *
 * Short Story is the same page in the standard short story manuscript format
 * (Shunn): name and contact at the top left of the title page, the word count
 * at the top right, the title a third of the way down, a running head of
 * surname / title / page, and sections that run on rather than start a page.
 */

import type { FormattingElementRule, FormattingTemplate, StarterNode } from '../formattingTypes';
import { rule, disabled, outlineRules, avBlockRule, textMessageRule, titlePageRules } from './_helpers';

export const MANUSCRIPT_ID = '__manuscript__';
export const SHORT_STORY_ID = '__short_story__';

/** The face manuscript submissions ask for. */
export const MANUSCRIPT_FONT = 'Times New Roman';

/** The custom element id, for the template's rules and tests. */
export const MANUSCRIPT_SCENE_BREAK = 'sceneBreak';

const para = (type: string, text: string): StarterNode => ({ type, content: [{ type: 'text', text }] });

const STARTER: StarterNode[] = [
  para('sceneHeading', 'Chapter One'),
  para('action', 'The lighthouse had not gone dark in twenty years, and Mara had begun to believe it never would.'),
  para('action', 'She climbed the stairs at dusk as she always did, counting them under her breath, one hand on the cold iron rail.'),
  {
    type: 'customElement',
    attrs: { customTypeId: MANUSCRIPT_SCENE_BREAK, customLabel: 'Scene Break' },
    content: [{ type: 'text', text: '#' }],
  },
  para('action', 'By morning the lamp was out.'),
];

const SHORT_STORY_STARTER: StarterNode[] = [
  para('action', 'The lighthouse had not gone dark in twenty years, and Mara had begun to believe it never would.'),
  {
    type: 'customElement',
    attrs: { customTypeId: MANUSCRIPT_SCENE_BREAK, customLabel: 'Scene Break' },
    content: [{ type: 'text', text: '#' }],
  },
  para('action', 'By morning the lamp was out.'),
  para('endOfAct', 'END'),
];

/** Every enabled rule set in the manuscript face; the writer's own font on the text still wins. */
function inManuscriptFont(rules: Record<string, FormattingElementRule>): Record<string, FormattingElementRule> {
  return Object.fromEntries(Object.entries(rules).map(([id, r]) => [id, r.enabled ? { ...r, fontFamily: MANUSCRIPT_FONT } : r]));
}

export const MANUSCRIPT_TEMPLATE: FormattingTemplate = {
  id: MANUSCRIPT_ID,
  name: 'Manuscript',
  description: 'A novel or other book in standard manuscript format: chapters that start a new page, double-spaced paragraphs with an indented first line, and scene breaks.',
  mode: 'override',
  category: 'system',
  createdAt: '',
  updatedAt: '',
  scriptTypeGroup: 'Prose',
  scriptTypeTagline: 'Novel / prose manuscript, double-spaced, chapter by chapter',
  starterDocument: STARTER,
  forceBreakBefore: ['sceneHeading', 'newAct'],
  lineSpacing: 2,
  firstLineIndent: { action: 0.5 },
  titlePageFields: ['tpTitle', 'tpCredit', 'tpWrittenBy', 'tpContact', 'tpWordCount', 'tpCopyright', 'tpNotes'],
  rules: inManuscriptFont({
    ...titlePageRules(),
    sceneHeading: rule('sceneHeading', 'Chapter', true, {
      textAlign: 'center',
      marginTop: 24,
      nextOnEnter: 'action',
      placeholder: 'Chapter One',
    }),
    action: rule('action', 'Paragraph', true, {
      nextOnEnter: 'action',
      nextOnTab: MANUSCRIPT_SCENE_BREAK,
      placeholder: 'Prose...',
    }),
    character: disabled('character', 'Character'),
    dialogue: disabled('dialogue', 'Dialogue'),
    parenthetical: disabled('parenthetical', 'Parenthetical'),
    transition: disabled('transition', 'Transition'),
    general: rule('general', 'General (Unformatted text)', true, { nextOnEnter: 'action' }),
    shot: disabled('shot', 'Shot'),
    newAct: rule('newAct', 'Part', true, {
      textTransform: 'uppercase',
      textAlign: 'center',
      marginTop: 24,
      nextOnEnter: 'sceneHeading',
      placeholder: 'PART ONE',
    }),
    endOfAct: rule('endOfAct', 'The End', true, {
      textTransform: 'uppercase',
      textAlign: 'center',
      marginTop: 24,
      nextOnEnter: 'newAct',
      placeholder: 'THE END',
    }),
    lyrics: disabled('lyrics', 'Lyrics'),
    showEpisode: disabled('showEpisode', 'Show/Episode'),
    ...textMessageRule('prose'),
    ...outlineRules(),
    ...avBlockRule(false),
    castList: disabled('castList', 'Cast List'),
    // Custom: the centred mark between two scenes inside a chapter.
    [MANUSCRIPT_SCENE_BREAK]: rule(MANUSCRIPT_SCENE_BREAK, 'Scene Break', false, {
      textAlign: 'center',
      nextOnEnter: 'action',
      nextOnTab: 'sceneHeading',
      placeholder: '#',
    }),
  }),
};

export const SHORT_STORY_TEMPLATE: FormattingTemplate = {
  ...MANUSCRIPT_TEMPLATE,
  id: SHORT_STORY_ID,
  name: 'Short Story',
  description: 'A short story in standard manuscript format: contact details and word count at the top of the title page, double-spaced paragraphs, # between scenes, and a surname / title / page running head.',
  scriptTypeTagline: 'Short story manuscript (Shunn), double-spaced, word count on top',
  starterDocument: SHORT_STORY_STARTER,
  // A story runs on: a numbered section or part does not start a new page.
  forceBreakBefore: [],
  titlePageLayout: 'shortStory',
  titlePageFields: ['tpTitle', 'tpCredit', 'tpWrittenBy', 'tpContact', 'tpWordCount', 'tpCopyright'],
  pageLayout: {
    // "Surname" is for the writer to replace: the page has no field for it.
    headerContent: { left: '', center: '', right: 'Surname / {title} / {page}' }, // i18n-ignore: printed running head, the writer's own text
  },
};
