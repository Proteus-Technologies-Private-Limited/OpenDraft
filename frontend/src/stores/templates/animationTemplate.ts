/**
 * Animated TV teleplay (11- and 22-minute episodes).
 *
 * The screenplay layout, written fuller: action spells out what is on screen,
 * shot by shot where it matters, because every frame has to be drawn, and
 * sound effects and music get their own lines for the sound team.
 *  - Cold Open, then acts, each on a fresh page
 *  - About 1.5 pages a minute (40 seconds a page)
 *  - Length check starts at a 22-minute episode; the 11-minute one is a preset
 */

import type { FormattingTemplate, StarterNode } from '../formattingTypes';
import { rule, outlineRules, avBlockRule, textMessageRule } from './_helpers';

export const ANIMATION_ID = '__animation__';

const sound = (text: string): StarterNode =>
  ({ type: 'customElement', attrs: { customTypeId: 'soundEffect', customLabel: 'Sound Effect' }, content: [{ type: 'text', text }] });

const STARTER: StarterNode[] = [
  { type: 'newAct', content: [{ type: 'text', text: 'COLD OPEN' }] },
  { type: 'sceneHeading', content: [{ type: 'text', text: 'EXT. LOCATION - DAY' }] },
  { type: 'shot', content: [{ type: 'text', text: 'WIDE ON' }] },
  { type: 'action', content: [{ type: 'text', text: 'Describe everything we see: the setting, the colours, how the characters move and react.' }] },
  sound('SFX: ...'),
  { type: 'endOfAct', content: [{ type: 'text', text: 'END OF COLD OPEN' }] },
  { type: 'newAct', content: [{ type: 'text', text: 'ACT ONE' }] },
  { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. LOCATION - DAY' }] },
  { type: 'endOfAct', content: [{ type: 'text', text: 'END OF ACT ONE' }] },
  { type: 'newAct', content: [{ type: 'text', text: 'ACT TWO' }] },
  { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. LOCATION - NIGHT' }] },
  { type: 'endOfAct', content: [{ type: 'text', text: 'END OF ACT TWO' }] },
];

export const ANIMATION_TEMPLATE: FormattingTemplate = {
  id: ANIMATION_ID,
  name: 'Animation',
  description: 'Animated TV teleplay: the screenplay layout with fuller visual action, SOUND and MUSIC cues on their own lines, and each act on a fresh page. About 1.5 pages a minute.',
  mode: 'override',
  category: 'system',
  createdAt: '',
  updatedAt: '',
  scriptTypeGroup: 'TV',
  forSeries: true,
  scriptTypeTagline: 'Animated series, 11- or 22-minute episodes',
  pageTimeSeconds: 40,
  // A 22-minute episode at about 1.5 pages a minute; contests take a half-hour at 20 to 45.
  lengthTarget: { minPages: 30, maxPages: 36, looseMinPages: 20, looseMaxPages: 45 },
  forceBreakBefore: ['newAct'],
  starterDocument: STARTER,
  rules: {
    sceneHeading: rule('sceneHeading', 'Scene Heading', true, {
      bold: true,
      textTransform: 'uppercase',
      marginTop: 12,
      nextOnEnter: 'action',
      nextOnTab: 'action',
      placeholder: 'INT./EXT. LOCATION - TIME',
    }),
    action: rule('action', 'Action', true, {
      marginTop: 12,
      nextOnEnter: 'action',
      nextOnTab: 'character',
      placeholder: 'Describe what we see...',
    }),
    character: rule('character', 'Character', true, {
      textTransform: 'uppercase',
      marginTop: 12,
      leftIndent: 3.50,
      nextOnEnter: 'dialogue',
      nextOnTab: 'parenthetical',
      placeholder: 'CHARACTER NAME',
    }),
    dialogue: rule('dialogue', 'Dialogue', true, {
      leftIndent: 2.50,
      rightIndent: 6.00,
      nextOnEnter: 'dialogue',
      nextOnTab: 'parenthetical',
      placeholder: 'Dialogue...',
    }),
    parenthetical: rule('parenthetical', 'Parenthetical', true, {
      leftIndent: 3.00,
      rightIndent: 5.50,
      nextOnEnter: 'dialogue',
      placeholder: '(direction)',
    }),
    transition: rule('transition', 'Transition', true, {
      textTransform: 'uppercase',
      textAlign: 'right',
      marginTop: 12,
      leftIndent: 5.50,
      nextOnEnter: 'sceneHeading',
      placeholder: 'CUT TO:',
    }),
    general: rule('general', 'General (Unformatted text)', true, { nextOnEnter: 'general' }),
    // Shots are written out more often than in live action: the board artist works from them.
    shot: rule('shot', 'Shot', true, {
      textTransform: 'uppercase',
      marginTop: 12,
      nextOnEnter: 'action',
      placeholder: 'CLOSE ON / WIDE ON / ANGLE ON',
    }),
    newAct: rule('newAct', 'New Act', true, {
      bold: true,
      underline: true,
      textTransform: 'uppercase',
      textAlign: 'center',
      marginTop: 24,
      nextOnEnter: 'sceneHeading',
      placeholder: 'ACT ONE',
    }),
    endOfAct: rule('endOfAct', 'End of Act', true, {
      bold: true,
      textTransform: 'uppercase',
      textAlign: 'center',
      marginTop: 24,
      nextOnEnter: 'newAct',
      placeholder: 'END OF ACT ONE',
    }),
    lyrics: rule('lyrics', 'Lyrics', true, {
      italic: true,
      leftIndent: 2.50,
      rightIndent: 6.00,
      nextOnEnter: 'lyrics',
      placeholder: 'Lyrics...',
    }),
    showEpisode: rule('showEpisode', 'Show/Episode', true, {
      bold: true,
      textTransform: 'uppercase',
      textAlign: 'center',
      marginTop: 12,
      nextOnEnter: 'newAct',
      placeholder: 'SHOW TITLE',
    }),
    ...textMessageRule(),
    ...outlineRules(),
    ...avBlockRule(false),
    castList: rule('castList', 'Cast List', true, {
      textTransform: 'uppercase',
      leftIndent: 1.75,
      nextOnEnter: 'castList',
      placeholder: 'Cast...',
    }),
    // Custom: a sound effect on its own line, all caps, so the sound team can find every one.
    soundEffect: rule('soundEffect', 'Sound Effect', false, {
      bold: true,
      textTransform: 'uppercase',
      marginTop: 12,
      nextOnEnter: 'action',
      placeholder: 'SFX: ...',
    }),
    // Custom: a music cue, all caps and italic.
    musicCue: rule('musicCue', 'Music Cue', false, {
      bold: true,
      italic: true,
      textTransform: 'uppercase',
      marginTop: 12,
      nextOnEnter: 'action',
      placeholder: 'MUSIC: ...',
    }),
  },
};
