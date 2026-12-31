/**
 * Scriptment: the story told in prose, scene by scene, with lines of dialogue
 * where the writer already has them.
 *
 *     INT. LIGHTHOUSE - NIGHT
 *
 *     Mara climbs the stairs, counting under her breath. Someone has been
 *     here: the lamp is warm.
 *
 *     MARA: Who lit it?                      ← speech, run on in the prose
 *
 *                         KEEPER             ← or on a cue of its own
 *               You did. Last night.
 *
 * It is the screenplay page with prose for action, so scenes, characters,
 * reports and exports all work on it, and changing its format makes it a
 * script: see utils/scriptment for what becomes of the prose and the run-on
 * speech.
 */

import type { FormattingTemplate, StarterNode } from '../formattingTypes';
import { rule, outlineRules, avBlockRule, textMessageRule } from './_helpers';

export const SCRIPTMENT_ID = '__scriptment__';

/** The template group of outline documents: what a copy of Scriptment is still known by. */
export const OUTLINE_GROUP = 'Outline';

const para = (type: string, text: string): StarterNode => ({ type, content: [{ type: 'text', text }] });

const STARTER: StarterNode[] = [
  para('sceneHeading', 'INT. LIGHTHOUSE - NIGHT'),
  para('action', 'Mara climbs the stairs as she does every night, counting them under her breath. At the top she stops. The lamp is already lit, and the glass is warm.'),
  para('action', 'MARA: Who lit it?'),
  para('action', 'The keeper steps out of the dark. He has been waiting for her to ask, and he is sorry that she did.'),
  para('character', 'KEEPER'),
  para('dialogue', 'You did. Last night.'),
  para('action', 'She does not remember any of it. The rest of the scene is her working out what else she has forgotten.'),
];

export const SCRIPTMENT_TEMPLATE: FormattingTemplate = {
  id: SCRIPTMENT_ID,
  name: 'Scriptment',
  description: 'Part treatment, part script: the story in prose under scene headings, with dialogue wherever you already have it. Change its format when you are ready to write the pages.',
  mode: 'override',
  category: 'system',
  createdAt: '',
  updatedAt: '',
  scriptTypeGroup: OUTLINE_GROUP,
  scriptTypeTagline: 'Prose outline with dialogue, ready to turn into a script',
  starterDocument: STARTER,
  rules: {
    sceneHeading: rule('sceneHeading', 'Scene Heading', true, {
      bold: true,
      textTransform: 'uppercase',
      marginTop: 24,
      nextOnEnter: 'action',
      nextOnTab: 'action',
      placeholder: 'INT./EXT. LOCATION - TIME',
    }),
    action: rule('action', 'Prose', true, {
      marginTop: 12,
      nextOnEnter: 'action',
      nextOnTab: 'character',
      placeholder: 'Prose...',
    }),
    character: rule('character', 'Character', true, {
      textTransform: 'uppercase',
      marginTop: 12,
      leftIndent: 3.50,
      nextOnEnter: 'dialogue',
      nextOnTab: 'parenthetical',
      placeholder: 'CHARACTER NAME',
    }),
    // A line of dialogue is an interruption here: Enter goes back to the prose, Tab to the reply.
    dialogue: rule('dialogue', 'Dialogue', true, {
      leftIndent: 2.50,
      rightIndent: 6.00,
      nextOnEnter: 'action',
      nextOnTab: 'character',
      placeholder: 'Dialogue...',
    }),
    parenthetical: rule('parenthetical', 'Parenthetical', true, {
      leftIndent: 3.00,
      rightIndent: 5.50,
      nextOnEnter: 'dialogue',
      nextOnTab: 'dialogue',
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
    shot: rule('shot', 'Shot', true, {
      textTransform: 'uppercase',
      marginTop: 12,
      nextOnEnter: 'action',
      placeholder: 'SHOT DESCRIPTION',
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
  },
};
