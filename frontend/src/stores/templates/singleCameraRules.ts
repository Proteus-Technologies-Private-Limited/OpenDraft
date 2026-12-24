/**
 * The element rules every single-camera teleplay shares: the feature
 * screenplay page with New Act / End of Act markers. The 1-hour drama, the
 * half-hour single-camera comedy and the vertical series differ only in their
 * act pattern, page time and (for the vertical series) what New Act is called.
 */

import type { FormattingElementRule } from '../formattingTypes';
import { rule, outlineRules, avBlockRule, textMessageRule } from './_helpers';

export function singleCameraRules(): Record<string, FormattingElementRule> {
  return {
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
      placeholder: 'Describe the action...',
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
    // A two-column AV body, off by default in this format but present in the
    // Template Editor so a user template built on it can switch it on. See
    // avBlockRule() in _helpers.ts.
    ...avBlockRule(false),
    castList: rule('castList', 'Cast List', true, {
      textTransform: 'uppercase',
      leftIndent: 1.75,
      nextOnEnter: 'castList',
      placeholder: 'Cast...',
    }),
  };
}
