/**
 * Stage play format (theater), after the Samuel French and Dramatists Guild
 * guides.
 *
 * Conventions:
 *  - Character names CENTERED above dialogue (no leftIndent slug)
 *  - Stage directions in italic, parenthesized, indented
 *  - ACT / SCENE headings instead of INT/EXT slugs; every act and every scene
 *    starts a new page, and a scene opens with Setting: and At Rise:
 *  - A cast of characters (ages, doubling) and the place and time up front
 *  - (Cont.) for a speech that carries on, and act-scene-page numbers (II-1-51)
 *  - A play's title page: title, genre and byline halfway down, copyright at
 *    the bottom left
 *  - No camera shots, no transitions
 */

import type { FormattingTemplate, StarterNode } from '../formattingTypes';
import type { PageLayout } from '../editorStore';
import { rule, disabled, outlineRules, avBlockRule } from './_helpers';

export const STAGE_PLAY_ID = '__stage_play__';

const custom = (id: string, label: string, text: string): StarterNode => ({
  type: 'customElement', attrs: { customTypeId: id, customLabel: label }, content: [{ type: 'text', text }],
});
const block = (type: string, text: string): StarterNode => ({ type, content: [{ type: 'text', text }] });

/** The cast page every play opens on, before Act I. */
export const STAGE_FRONT_MATTER: StarterNode[] = [
  custom('frontMatterHeading', 'Front Matter Heading', 'CHARACTERS'),
  block('castList', 'MARY JONES, 40s. A schoolteacher.'),
  block('castList', 'TOM JONES, 40s. Her husband.'),
  block('castList', 'THE DOCTOR / THE GHOST, any age. Played by one actor.'),
  custom('placeAndTime', 'Place and Time', 'PLACE: A small town.'),
  custom('placeAndTime', 'Place and Time', 'TIME: The present.'),
];

/** Act I, Scene 1 as a play opens: the scene's setting and what the audience sees at rise. */
export const STAGE_OPENING: StarterNode[] = [
  block('newAct', 'ACT I'),
  block('sceneHeading', 'SCENE 1'),
  custom('setting', 'Setting', 'Setting: A sparsely furnished room.'),
  custom('atRise', 'At Rise', 'At Rise: MARY sits alone, reading.'),
];

const STARTER: StarterNode[] = [...STAGE_FRONT_MATTER, ...STAGE_OPENING];

/** A play's page settings: (Cont.) for a carried-on speech and act-scene-page numbers. */
export const STAGE_PAGE_LAYOUT: Partial<PageLayout> = {
  headerContent: { left: '', center: '', right: '{act-scene-page}' },
  moresContds: { characterContd: true, dialogueBreakContd: true, contdText: '(Cont.)', moreText: '(MORE)' },
  pageBreaksBefore: ['sceneHeading'],
};

export const STAGE_PLAY_TEMPLATE: FormattingTemplate = {
  id: STAGE_PLAY_ID,
  name: 'Stage Play',
  description: 'Theater script: centered character names, italic parenthetical stage directions, ACT/SCENE structure.',
  mode: 'override',
  category: 'system',
  createdAt: '',
  updatedAt: '',
  scriptTypeGroup: 'Stage',
  scriptTypeTagline: 'Theater script (acts, scenes, centered characters)',
  pageTimeSeconds: 60,
  // Stage convention: each act and each scene starts on its own page. The
  // scene breaks come with the page settings a new play starts on
  // (STAGE_PAGE_LAYOUT.pageBreaksBefore), so a play already in this format
  // keeps its pages. An act's first scene shares the act's page
  // (utils/pageBreaks templateBreakApplies).
  forceBreakBefore: ['newAct'],
  starterDocument: STARTER,
  pageLayout: STAGE_PAGE_LAYOUT,
  titlePageFields: ['tpTitle', 'tpGenre', 'tpCredit', 'tpWrittenBy', 'tpDraft', 'tpDraftDate', 'tpContact', 'tpCopyright', 'tpNotes'],
  titlePageLayout: 'play',
  rules: {
    sceneHeading: rule('sceneHeading', 'Scene Heading', true, {
      bold: true,
      underline: true,
      textTransform: 'uppercase',
      textAlign: 'center',
      marginTop: 18,
      // Enter stays where it always went; Setting: is in the element menu.
      nextOnEnter: 'stageDirection',
      nextOnTab: 'character',
      placeholder: 'SCENE 1',
    }),
    action: rule('action', 'Action', true, {
      marginTop: 6,
      nextOnEnter: 'character',
      placeholder: 'Action description...',
    }),
    character: rule('character', 'Character', true, {
      bold: true,
      textTransform: 'uppercase',
      textAlign: 'center',
      marginTop: 12,
      leftIndent: 1.50,
      rightIndent: 7.50,
      nextOnEnter: 'dialogue',
      nextOnTab: 'parenthetical',
      placeholder: 'CHARACTER NAME',
    }),
    dialogue: rule('dialogue', 'Dialogue', true, {
      leftIndent: 1.50,
      rightIndent: 7.50,
      nextOnEnter: 'character',
      nextOnTab: 'parenthetical',
      placeholder: 'Dialogue...',
    }),
    parenthetical: rule('parenthetical', 'Parenthetical', true, {
      italic: true,
      leftIndent: 2.50,
      rightIndent: 6.50,
      nextOnEnter: 'dialogue',
      placeholder: '(direction)',
    }),
    transition: disabled('transition', 'Transition'),
    general: rule('general', 'General (Unformatted text)', true, { nextOnEnter: 'general' }),
    shot: disabled('shot', 'Shot'),
    newAct: rule('newAct', 'New Act', true, {
      bold: true,
      underline: true,
      textTransform: 'uppercase',
      textAlign: 'center',
      marginTop: 36,
      fontSize: 16,
      nextOnEnter: 'sceneHeading',
      placeholder: 'ACT I',
    }),
    endOfAct: rule('endOfAct', 'End of Act', true, {
      bold: true,
      textTransform: 'uppercase',
      textAlign: 'center',
      marginTop: 24,
      nextOnEnter: 'newAct',
      placeholder: 'END OF ACT I',
    }),
    lyrics: rule('lyrics', 'Lyrics', true, {
      italic: true,
      textAlign: 'center',
      leftIndent: 2.00,
      rightIndent: 7.00,
      nextOnEnter: 'lyrics',
      placeholder: 'Lyrics...',
    }),
    showEpisode: disabled('showEpisode', 'Show/Episode'),
    ...outlineRules(),
    // A two-column AV body, off by default in this format but present in the
    // Template Editor so a user template built on it can switch it on. See
    // avBlockRule() in _helpers.ts.
    ...avBlockRule(false),
    castList: rule('castList', 'Cast List', true, {
      marginTop: 12,
      nextOnEnter: 'castList',
      nextOnTab: 'placeAndTime',
      placeholder: 'NAME, age. Description.',
    }),
    // Custom: the centred heading of a front-matter page (CHARACTERS).
    frontMatterHeading: rule('frontMatterHeading', 'Front Matter Heading', false, {
      bold: true,
      underline: true,
      textTransform: 'uppercase',
      textAlign: 'center',
      marginTop: 12,
      nextOnEnter: 'castList',
      placeholder: 'CHARACTERS',
    }),
    // Custom: where and when the play is set, under the cast.
    placeAndTime: rule('placeAndTime', 'Place and Time', false, {
      marginTop: 12,
      nextOnEnter: 'placeAndTime',
      nextOnTab: 'newAct',
      placeholder: 'PLACE: / TIME:',
    }),
    // Custom: the scene's setting, the first thing under its heading.
    setting: rule('setting', 'Setting', false, {
      marginTop: 12,
      nextOnEnter: 'atRise',
      placeholder: 'Setting: where the scene takes place',
    }),
    // Custom: what the audience sees as the lights come up.
    atRise: rule('atRise', 'At Rise', false, {
      marginTop: 12,
      nextOnEnter: 'character',
      placeholder: 'At Rise: who is on stage, doing what',
    }),
    // Custom: italic, parenthesized stage direction set off from dialogue
    stageDirection: rule('stageDirection', 'Stage Direction', false, {
      italic: true,
      leftIndent: 2.50,
      rightIndent: 6.50,
      marginTop: 6,
      nextOnEnter: 'character',
      placeholder: '(stage direction)',
    }),
  },
};
