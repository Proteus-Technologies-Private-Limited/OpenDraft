/**
 * Musical format: the stage play page plus the song elements, after the
 * Samuel French guide and Dramatists Guild-style musical samples.
 *
 *  - Lyrics in ALL CAPS, one indent in, broken by phrase
 *  - A Song Title element opens each number; the Musical Numbers report lists
 *    them by act and scene with who sings (utils/musicalNumbers)
 *  - Duets side by side as dual dialogue, which takes lyrics
 */

import type { FormattingTemplate, StarterNode } from '../formattingTypes';
import { rule } from './_helpers';
import { STAGE_FRONT_MATTER, STAGE_OPENING, STAGE_PLAY_TEMPLATE } from './stagePlayTemplate';

export const MUSICAL_ID = '__musical__';

/** The custom element that opens a song. */
export const SONG_TITLE_ID = 'songTitle';

const STARTER: StarterNode[] = [
  ...STAGE_FRONT_MATTER,
  ...STAGE_OPENING,
  { type: 'customElement', attrs: { customTypeId: SONG_TITLE_ID, customLabel: 'Song Title' }, content: [{ type: 'text', text: '#1 "OPENING NUMBER"' }] },
  { type: 'character', content: [{ type: 'text', text: 'MARY' }] },
  { type: 'lyrics', content: [{ type: 'text', text: 'Here is the first line of the song' }] },
];

export const MUSICAL_TEMPLATE: FormattingTemplate = {
  ...STAGE_PLAY_TEMPLATE,
  id: MUSICAL_ID,
  name: 'Musical',
  description: 'Stage musical: the stage play page with lyrics in capitals, numbered songs listed by act and scene, and duets side by side.',
  scriptTypeTagline: 'Stage musical (songs, lyrics, duets)',
  starterDocument: STARTER,
  rules: {
    ...STAGE_PLAY_TEMPLATE.rules,
    // A new format: a scene opens with its Setting, as the play guides set out.
    sceneHeading: { ...STAGE_PLAY_TEMPLATE.rules.sceneHeading, nextOnEnter: 'setting' },
    lyrics: rule('lyrics', 'Lyrics', true, {
      textTransform: 'uppercase',
      leftIndent: 2.00,
      rightIndent: 7.50,
      nextOnEnter: 'lyrics',
      nextOnTab: 'character',
      placeholder: 'Lyrics...',
    }),
    // Custom: the number and title that open a song.
    [SONG_TITLE_ID]: rule(SONG_TITLE_ID, 'Song Title', false, {
      bold: true,
      textTransform: 'uppercase',
      textAlign: 'center',
      marginTop: 12,
      nextOnEnter: 'character',
      placeholder: '#1 "SONG TITLE"',
    }),
  },
};
