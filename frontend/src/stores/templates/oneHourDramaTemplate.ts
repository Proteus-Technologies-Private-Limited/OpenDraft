/**
 * Single-camera 1-hour TV drama (Breaking Bad, Stranger Things).
 *
 * Very close to feature screenplay; main differences:
 *  - Acts I–V structure (Teaser optional)
 *  - 1 page = ~60 sec
 */

import type { FormattingTemplate, StarterNode } from '../formattingTypes';
import { singleCameraRules } from './singleCameraRules';

export const ONE_HOUR_DRAMA_ID = '__one_hour_drama__';

const STARTER: StarterNode[] = [
  { type: 'newAct', content: [{ type: 'text', text: 'TEASER' }] },
  { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. LOCATION - DAY' }] },
  { type: 'action', content: [{ type: 'text', text: 'Open on...' }] },
  { type: 'endOfAct', content: [{ type: 'text', text: 'END OF TEASER' }] },
  { type: 'newAct', content: [{ type: 'text', text: 'ACT ONE' }] },
  { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. LOCATION - DAY' }] },
  { type: 'endOfAct', content: [{ type: 'text', text: 'END OF ACT ONE' }] },
  { type: 'newAct', content: [{ type: 'text', text: 'TAG' }] },
  { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. LOCATION - DAY' }] },
  { type: 'action', content: [{ type: 'text', text: 'Closing beat...' }] },
  { type: 'endOfAct', content: [{ type: 'text', text: 'END OF TAG' }] },
];

export const ONE_HOUR_DRAMA_TEMPLATE: FormattingTemplate = {
  id: ONE_HOUR_DRAMA_ID,
  name: '1-Hour TV Drama',
  description: 'Single-camera teleplay for hour-long dramas. Same look as a feature screenplay with TV act structure (Teaser, Acts I–V).',
  mode: 'override',
  category: 'system',
  createdAt: '',
  updatedAt: '',
  scriptTypeGroup: 'TV',
  forSeries: true,
  scriptTypeTagline: '1-hour single-camera drama (Breaking Bad, Stranger Things)',
  pageTimeSeconds: 60,
  // Network 52 to 60 pages (2026); cable 55 to 65 and streaming 48 to 58 are presets
  // (utils/lengthTarget). The Black List accepts 45 to 75, the lighter warning.
  lengthTarget: { minPages: 52, maxPages: 60, looseMinPages: 45, looseMaxPages: 75 },
  // TV convention: every act opens on a fresh page.
  forceBreakBefore: ['newAct'],
  starterDocument: STARTER,
  rules: singleCameraRules(),
};
