/**
 * Single-camera half-hour comedy (Abbott Elementary, The Bear).
 *
 * The screenplay page, as in the 1-hour drama, with the half-hour act pattern:
 *  - a cold open, two or three acts and an optional tag of three pages or fewer
 *  - every act on a new page
 *  - 30 to 35 pages, 1 page = ~60 sec
 */

import type { FormattingTemplate, StarterNode } from '../formattingTypes';
import { singleCameraRules } from './singleCameraRules';

export const HALF_HOUR_SINGLE_CAM_ID = '__half_hour_single_cam__';

const STARTER: StarterNode[] = [
  { type: 'newAct', content: [{ type: 'text', text: 'COLD OPEN' }] },
  { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. LOCATION - DAY' }] },
  { type: 'action', content: [{ type: 'text', text: 'Open on...' }] },
  { type: 'endOfAct', content: [{ type: 'text', text: 'END OF COLD OPEN' }] },
  { type: 'newAct', content: [{ type: 'text', text: 'ACT ONE' }] },
  { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. LOCATION - DAY' }] },
  { type: 'endOfAct', content: [{ type: 'text', text: 'END OF ACT ONE' }] },
  { type: 'newAct', content: [{ type: 'text', text: 'ACT TWO' }] },
  { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. LOCATION - DAY' }] },
  { type: 'endOfAct', content: [{ type: 'text', text: 'END OF ACT TWO' }] },
  { type: 'newAct', content: [{ type: 'text', text: 'TAG' }] },
  { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. LOCATION - DAY' }] },
  { type: 'action', content: [{ type: 'text', text: 'Closing button...' }] },
  { type: 'endOfAct', content: [{ type: 'text', text: 'END OF TAG' }] },
];

export const HALF_HOUR_SINGLE_CAM_TEMPLATE: FormattingTemplate = {
  id: HALF_HOUR_SINGLE_CAM_ID,
  name: 'Half-Hour Single-Cam',
  description: 'Single-camera teleplay for half-hour comedies. Same look as a feature screenplay with a cold open, two or three acts and an optional short tag.',
  mode: 'override',
  category: 'system',
  createdAt: '',
  updatedAt: '',
  scriptTypeGroup: 'TV',
  forSeries: true,
  scriptTypeTagline: 'Half-hour single-camera comedy (Abbott Elementary, The Bear)',
  pageTimeSeconds: 60,
  // A single-camera half hour runs 28 to 34 pages; contests take 20 to 45, the
  // lighter warning, as the Typical lengths entry for it does (utils/lengthTarget).
  lengthTarget: { minPages: 28, maxPages: 34, looseMinPages: 20, looseMaxPages: 45 },
  forceBreakBefore: ['newAct'],
  starterDocument: STARTER,
  rules: singleCameraRules(),
};
