/**
 * Micro drama / vertical series (ReelShort, DramaBox): dozens of one- to
 * three-minute episodes written in one document.
 *
 * Conventions:
 *  - screenplay elements below each episode heading
 *  - EPISODE 1, EPISODE 2…: centred, bold, underlined caps
 *  - an episode need not start a new scene or a new page, so the heading
 *    neither forces a break nor requires a scene heading after it
 *  - no end-of-episode marker
 *
 * The episode heading is the New Act element under another name, so the
 * navigator, act breaks and structure bands treat each episode as an act.
 */

import type { FormattingTemplate, StarterNode } from '../formattingTypes';
import { rule, disabled } from './_helpers';
import { singleCameraRules } from './singleCameraRules';

export const VERTICAL_SERIES_ID = '__vertical_series__';

const STARTER: StarterNode[] = [
  { type: 'newAct', content: [{ type: 'text', text: 'EPISODE 1' }] },
  { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. LOCATION - DAY' }] },
  { type: 'action', content: [{ type: 'text', text: 'Open on the hook...' }] },
  { type: 'newAct', content: [{ type: 'text', text: 'EPISODE 2' }] },
  { type: 'action', content: [{ type: 'text', text: 'Pick up from the cliffhanger...' }] },
];

export const VERTICAL_SERIES_TEMPLATE: FormattingTemplate = {
  id: VERTICAL_SERIES_ID,
  name: 'Vertical Series',
  description: 'Micro drama for phone screens: many one- to three-minute episodes in one script, each under a centred EPISODE heading, with screenplay elements below.',
  mode: 'override',
  category: 'system',
  createdAt: '',
  updatedAt: '',
  scriptTypeGroup: 'TV',
  forSeries: true,
  scriptTypeTagline: 'Micro drama, episodes of 1 to 3 minutes',
  pageTimeSeconds: 60,
  starterDocument: STARTER,
  rules: {
    ...singleCameraRules(),
    newAct: rule('newAct', 'Episode', true, {
      bold: true,
      underline: true,
      textTransform: 'uppercase',
      textAlign: 'center',
      marginTop: 24,
      nextOnEnter: 'sceneHeading',
      nextOnTab: 'action',
      placeholder: 'EPISODE 1',
    }),
    endOfAct: disabled('endOfAct', 'End of Episode'),
  },
};
