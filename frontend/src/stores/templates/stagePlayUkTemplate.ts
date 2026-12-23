/**
 * UK stage play layout: the stage play with each character's name at the
 * left margin and the speech hanging beside it, as British publishers and the
 * BBC set plays out.
 */

import type { FormattingTemplate } from '../formattingTypes';
import { rule } from './_helpers';
import { STAGE_PLAY_TEMPLATE } from './stagePlayTemplate';

export const STAGE_PLAY_UK_ID = '__stage_play_uk__';

/** Where the speech hangs: the names take the 1.5" before it. */
const SPEECH_INDENT = 3.00;

const base = STAGE_PLAY_TEMPLATE.rules;

export const STAGE_PLAY_UK_TEMPLATE: FormattingTemplate = {
  ...STAGE_PLAY_TEMPLATE,
  id: STAGE_PLAY_UK_ID,
  name: 'Stage Play (UK)',
  description: 'Theater script in the UK layout: character names at the left margin with the speech hanging beside them.',
  scriptTypeTagline: 'Theater script, UK layout (names beside the speech)',
  rules: {
    ...base,
    sceneHeading: { ...base.sceneHeading, nextOnEnter: 'setting' },
    character: rule('character', 'Character', true, {
      bold: true,
      textTransform: 'uppercase',
      marginTop: 12,
      leftIndent: 1.50,
      rightIndent: SPEECH_INDENT,
      speechBeside: true,
      nextOnEnter: 'dialogue',
      nextOnTab: 'parenthetical',
      placeholder: 'CHARACTER NAME',
    }),
    dialogue: { ...base.dialogue, leftIndent: SPEECH_INDENT },
    parenthetical: { ...base.parenthetical, leftIndent: SPEECH_INDENT, rightIndent: 7.50 },
    lyrics: { ...base.lyrics, textAlign: 'left', leftIndent: SPEECH_INDENT, rightIndent: 7.50 },
  },
};
