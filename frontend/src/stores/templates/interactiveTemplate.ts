/**
 * Interactive script: games, interactive film and branching audio, where what
 * the player chooses decides which scene comes next.
 *
 * Conventions:
 *  - screenplay elements, a scene for every step of the story
 *  - CHOICE lines under one another are offered together, and each is linked
 *    to the scene it goes to (utils/branches)
 *  - GO TO sends the story to another scene without asking
 *  - ENDING names one of the ways the story can end
 *
 * A scene without any of the three runs on into the scene below it, as in any
 * other script.
 */

import type { FormattingElementRule, FormattingTemplate, StarterNode } from '../formattingTypes';
import { CHOICE_ID, CHOICE_LABEL, ENDING_ID, ENDING_LABEL, GO_TO_ID, GO_TO_LABEL } from '../formattingTypes';
import { rule } from './_helpers';
import { singleCameraRules } from './singleCameraRules';

export const INTERACTIVE_ID = '__interactive__';

const line = (type: string, text: string, attrs?: Record<string, unknown>): StarterNode => (
  { type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });
const branchLine = (customTypeId: string, customLabel: string, text: string, to?: string): StarterNode => line(
  'customElement', text, { customTypeId, customLabel, ...(to ? { branch: { to } } : {}) });

/** The ids are replaced each time the outline is put in a script (withFreshSceneIds in utils/branches). */
const STARTER: StarterNode[] = [
  line('sceneHeading', 'INT. HALLWAY - NIGHT'),
  line('action', 'Two doors. Behind one of them, somebody is knocking.'),
  branchLine(CHOICE_ID, CHOICE_LABEL, 'Open the door', 'door'),
  branchLine(CHOICE_ID, CHOICE_LABEL, 'Walk away', 'street'),
  line('sceneHeading', 'INT. CELLAR - NIGHT', { sceneUid: 'door' }),
  line('action', 'The knocking stops.'),
  branchLine(ENDING_ID, ENDING_LABEL, 'The door closes behind you'),
  line('sceneHeading', 'EXT. STREET - NIGHT', { sceneUid: 'street' }),
  line('action', 'Rain. The knocking follows you.'),
  branchLine(ENDING_ID, ENDING_LABEL, 'You never find out'),
];

function branchRules(): Record<string, FormattingElementRule> {
  return {
    [CHOICE_ID]: rule(CHOICE_ID, CHOICE_LABEL, false, {
      bold: true,
      marginTop: 12,
      leftIndent: 2.00,
      nextOnEnter: CHOICE_ID,
      nextOnTab: 'action',
      placeholder: 'What the player can choose...',
    }),
    [GO_TO_ID]: rule(GO_TO_ID, GO_TO_LABEL, false, {
      italic: true,
      marginTop: 12,
      leftIndent: 2.00,
      nextOnEnter: 'sceneHeading',
      nextOnTab: 'action',
      placeholder: 'Go to...',
    }),
    [ENDING_ID]: rule(ENDING_ID, ENDING_LABEL, false, {
      bold: true,
      textTransform: 'uppercase',
      textAlign: 'center',
      marginTop: 24,
      nextOnEnter: 'sceneHeading',
      nextOnTab: 'action',
      placeholder: 'NAME OF THIS ENDING',
    }),
  };
}

export const INTERACTIVE_TEMPLATE: FormattingTemplate = {
  id: INTERACTIVE_ID,
  name: 'Interactive Script',
  description: 'Branching scripts for games, interactive film and audio: screenplay elements with choices linked to the scenes they lead to, a branch map, and endings.',
  mode: 'override',
  category: 'system',
  createdAt: '',
  updatedAt: '',
  scriptTypeGroup: 'Interactive',
  scriptTypeTagline: 'Games and interactive film, with linked choices',
  pageTimeSeconds: 60,
  starterDocument: STARTER,
  rules: { ...singleCameraRules(), ...branchRules() },
};
