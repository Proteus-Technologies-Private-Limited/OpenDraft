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
 * The page stays on the Courier grid every format shares, which is what
 * manuscript format asks for anyway: 12pt Courier, double-spaced, an inch or
 * more of margin. The running head (surname / title / page) is the writer's
 * own, set in Header & Footer.
 */

import type { FormattingTemplate, StarterNode } from '../formattingTypes';
import { rule, disabled, outlineRules, avBlockRule } from './_helpers';

export const MANUSCRIPT_ID = '__manuscript__';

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
  titlePageFields: ['tpTitle', 'tpCredit', 'tpWrittenBy', 'tpContact', 'tpCopyright', 'tpNotes'],
  rules: {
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
  },
};
