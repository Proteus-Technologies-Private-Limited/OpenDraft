/**
 * The BBC's two radio house styles, from the samples BBC Writers publishes
 * (bbc.co.uk/writers/resources/medium-and-format):
 *
 *  - Scene Style, for drama, plays and comedy recorded without an audience.
 *    Sound and music are directions in underlined capitals in the right half
 *    of the page; speeches are numbered.
 *  - Cue Style, for audience sitcoms and sketch shows, where effects are played
 *    in live. F/X, GRAMS and ATMOS cues are bold, start in the name column and
 *    share one run of numbers with the speeches.
 *
 *     1  BETH           Did you hear that?
 *     2  F/X: A DOOR SLAMS.
 *     3  TOM            (LOW) Hear what?
 *
 * Both are A4 with the name and its speech on one line (utils/speechBeside) and
 * the samples' columns: names at 1", speech at 3", directions at 3.5".
 *
 * Numbers start again at each scene. BBC scripts often restart them on each
 * page instead, but a page turns in different places in the PDF and in Word, so
 * that would give one speech two numbers (see ElementNumbering.resetOn).
 */

import type { ElementNumbering, FormattingElementRule, FormattingTemplate, StarterNode } from '../formattingTypes';
import { titlePageRuleId } from '../formattingTypes';
import { rule, disabled, outlineRules, avBlockRule, titlePageRules } from './_helpers';

export const BBC_RADIO_DRAMA_ID = '__bbc_radio_drama__';
export const BBC_RADIO_SITCOM_ID = '__bbc_radio_sitcom__';

const NAME: [number, number] = [1.0, 2.9];
const SPEECH: [number, number] = [3.0, 7.5];
const DIRECTION: [number, number] = [3.5, 7.5];
const FULL: [number, number] = [1.0, 7.5];

const column = ([leftIndent, rightIndent]: [number, number]) => ({ leftIndent, rightIndent });

const line = (type: string, text: string): StarterNode => ({ type, content: [{ type: 'text', text }] });
const cue = (customTypeId: string, customLabel: string, text: string): StarterNode =>
  ({ type: 'customElement', attrs: { customTypeId, customLabel }, content: [{ type: 'text', text }] });

const SPEECH_NUMBERS: ElementNumbering = { enabled: true, resetOn: ['sceneHeading'] };

/** The rules of both styles. `cueStyle` is how a scene heading and the sound cues are set. */
function bbcRadioRules(cueStyle: Partial<FormattingElementRule>): Record<string, FormattingElementRule> {
  const titlePage = titlePageRules();
  const title = titlePageRuleId('title');
  const contact = titlePageRuleId('contact');
  const cueRule = (id: string, label: string, placeholder: string) => rule(id, label, false, {
    underline: true,
    textTransform: 'uppercase',
    marginTop: 24,
    nextOnEnter: 'character',
    // A speech goes on after a direction without the name being repeated.
    nextOnTab: 'dialogue',
    placeholder,
    ...cueStyle,
  });
  return {
    ...titlePage,
    [title]: { ...titlePage[title], bold: false, underline: true },
    [contact]: { ...titlePage[contact], textAlign: 'left' },
    sceneHeading: rule('sceneHeading', 'Scene', true, {
      underline: true,
      textTransform: 'uppercase',
      marginTop: 36,
      nextOnEnter: 'soundEffect',
      nextOnTab: 'character',
      placeholder: 'SCENE 1.',
      ...cueStyle,
    }),
    action: rule('action', 'Action', true, {
      ...column(DIRECTION),
      underline: true,
      textTransform: 'uppercase',
      marginTop: 24,
      nextOnEnter: 'character',
      nextOnTab: 'dialogue',
      placeholder: 'FADE.',
    }),
    character: rule('character', 'Character', true, {
      ...column(NAME),
      textTransform: 'uppercase',
      marginTop: 24,
      nextOnEnter: 'dialogue',
      nextOnTab: 'parenthetical',
      placeholder: 'CHARACTER',
      speechBeside: true,
      numbering: SPEECH_NUMBERS,
    }),
    dialogue: rule('dialogue', 'Dialogue', true, {
      ...column(SPEECH),
      nextOnEnter: 'character',
      nextOnTab: 'parenthetical',
      placeholder: 'Dialogue...',
    }),
    parenthetical: rule('parenthetical', 'Parenthetical', true, {
      ...column(SPEECH),
      textTransform: 'uppercase',
      nextOnEnter: 'dialogue',
      nextOnTab: 'dialogue',
      placeholder: '(OFF) / (D) / (CLOSE)',
    }),
    transition: disabled('transition', 'Transition'),
    general: rule('general', 'General (Unformatted text)', true, { ...column(FULL), nextOnEnter: 'general' }),
    shot: disabled('shot', 'Shot'),
    newAct: rule('newAct', 'New Act', true, {
      ...column(FULL),
      underline: true,
      textTransform: 'uppercase',
      textAlign: 'center',
      marginTop: 24,
      nextOnEnter: 'sceneHeading',
      placeholder: 'PART ONE',
    }),
    endOfAct: rule('endOfAct', 'End of Act', true, {
      ...column(FULL),
      underline: true,
      textTransform: 'uppercase',
      textAlign: 'center',
      marginTop: 36,
      nextOnEnter: 'newAct',
      placeholder: 'END',
    }),
    lyrics: rule('lyrics', 'Lyrics', true, {
      ...column(SPEECH),
      italic: true,
      nextOnEnter: 'lyrics',
      placeholder: 'Lyrics...',
    }),
    showEpisode: rule('showEpisode', 'Show/Episode', true, {
      ...column(FULL),
      underline: true,
      textTransform: 'uppercase',
      textAlign: 'center',
      marginTop: 12,
      nextOnEnter: 'sceneHeading',
      placeholder: 'SHOW TITLE',
    }),
    ...outlineRules(),
    ...avBlockRule(false),
    castList: rule('castList', 'Cast List', true, {
      ...column(FULL),
      nextOnEnter: 'castList',
      placeholder: 'Cast...',
    }),
    // F/X and GRAMS keep Radio Play's ids, so a script moved between the audio formats keeps its cues.
    soundEffect: cueRule('soundEffect', 'F/X (Sound Effect)', 'F/X: ...'),
    musicCue: cueRule('musicCue', 'GRAMS (Music)', 'GRAMS: ...'),
    atmos: cueRule('atmos', 'ATMOS (Background)', 'ATMOS: ...'),
  };
}

const SHARED: Pick<FormattingTemplate, 'mode' | 'category' | 'createdAt' | 'updatedAt' | 'scriptTypeGroup'
  | 'pageTimeSeconds' | 'lineSpacing' | 'titlePageFields' | 'pageLayout'> = {
  mode: 'override',
  category: 'system',
  createdAt: '',
  updatedAt: '',
  scriptTypeGroup: 'Audio',
  // Four 28-minute sitcoms from the BBC's script library run to 46 to 49 of these pages.
  pageTimeSeconds: 35,
  // The samples' own pitch: 20.7pt between lines, where a standard line is 12.
  lineSpacing: 1.75,
  titlePageFields: ['tpTitle', 'tpCredit', 'tpWrittenBy', 'tpContact', 'tpCopyright', 'tpNotes'],
  pageLayout: {
    pageWidth: 8.27,
    pageHeight: 11.69,
    leftMargin: 1.0,
    rightMargin: 0.77,
    headerContent: { left: '', center: '', right: '' },
    footerContent: { left: '', center: '-{page}-', right: '' },
    moresContds: {
      // A speech goes on after a direction without its name, so a name that is
      // there was typed on purpose.
      characterContd: false,
      dialogueBreakContd: true,
      contdText: "(CONT'D)",
      moreText: "(CONT'D OVER)",
    },
  },
};

export const BBC_RADIO_DRAMA_TEMPLATE: FormattingTemplate = {
  ...SHARED,
  id: BBC_RADIO_DRAMA_ID,
  name: 'BBC Radio Drama',
  description: 'BBC Scene Style for radio drama, plays and non-audience comedy: A4, numbered speeches beside the character name, sound and music directions in underlined capitals.',
  scriptTypeTagline: 'BBC Scene Style, A4, numbered speeches',
  starterDocument: [
    line('sceneHeading', 'SCENE 1.'),
    cue('atmos', 'ATMOS (Background)', 'ATMOS: A SEASIDE CAFE IN WINTER. RAIN ON GLASS.'),
    line('character', 'BETH'),
    line('dialogue', 'You came, then.'),
    line('character', 'TOM'),
    line('dialogue', '(OFF) I said I would.'),
    cue('soundEffect', 'F/X (Sound Effect)', 'F/X: THE DOOR CLOSES. THE RAIN DROPS AWAY.'),
    line('endOfAct', 'END'),
  ],
  rules: bbcRadioRules(column(DIRECTION)),
};

const sitcomRules = bbcRadioRules({ ...column(FULL), bold: true });
// In cue style the name is typed again after a cue, so Tab gives the next kind of cue instead.
for (const [id, nextOnTab] of [['soundEffect', 'musicCue'], ['musicCue', 'atmos'], ['atmos', 'soundEffect']]) {
  sitcomRules[id].nextOnTab = nextOnTab;
  sitcomRules[id].numbering = { enabled: true, resetOn: [], countWith: 'character' };
}

export const BBC_RADIO_SITCOM_TEMPLATE: FormattingTemplate = {
  ...SHARED,
  id: BBC_RADIO_SITCOM_ID,
  name: 'BBC Radio Sitcom',
  description: 'BBC Cue Style for audience sitcoms and sketch shows: A4, speeches beside the character name, bold F/X, GRAMS and ATMOS cues, all numbered in one run through each scene.',
  scriptTypeTagline: 'BBC Cue Style, A4, speeches and cues numbered together',
  starterDocument: [
    line('sceneHeading', 'SCENE 1.'),
    cue('musicCue', 'GRAMS (Music)', 'GRAMS: SIGNATURE TUNE. ESTABLISH AND FADE.'),
    cue('atmos', 'ATMOS (Background)', 'ATMOS: A VILLAGE HALL. CHAIRS BEING SET OUT.'),
    line('character', 'BETH'),
    line('dialogue', 'Is that everyone?'),
    line('character', 'TOM'),
    line('dialogue', '(BEAT) That’s everyone who isn’t coming.'),
    cue('soundEffect', 'F/X (Sound Effect)', 'F/X: A CHAIR COLLAPSES.'),
    line('endOfAct', 'END'),
  ],
  rules: sitcomRules,
};
