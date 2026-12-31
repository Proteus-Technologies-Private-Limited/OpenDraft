/**
 * Story structure templates for the Beat Board: a board's worth of acts and
 * beats to start from. Titles and descriptions are translation keys under
 * `story:beatTemplates`; the cards are written in the writer's language and
 * are theirs to rename, move or delete like any other.
 */
import { uuid } from './uuid';
import type { BeatColumn, BeatInfo } from '../stores/editorStore';

export interface TemplateBeat {
  /** Key under `beatTemplates.beat`: `<key>.title` and `<key>.text`. */
  key: string;
  /** For a numbered beat such as "Sequence 3". */
  n?: number;
  /** Card colour, for a thread that runs beside the plot. One of the Beat Board's own. */
  color?: string;
}

export interface TemplateColumn {
  /** Key under `beatTemplates.column`. */
  key: string;
  beats: TemplateBeat[];
}

export interface StructureTemplate {
  /** Key under `beatTemplates.template`: `<id>.name` and `<id>.hint`. */
  id: string;
  columns: TemplateColumn[];
}

const beats = (...keys: string[]): TemplateBeat[] => keys.map((key) => ({ key }));
const sequences = (...ns: number[]): TemplateBeat[] => ns.map((n) => ({ key: `sequence${n}`, n }));
/** A stage of the hero's inner change: heads its act, in its own colour. */
const inner = (key: string): TemplateBeat => ({ key, color: '#8b5cf6' });

export const STRUCTURE_TEMPLATES: StructureTemplate[] = [
  {
    id: 'threeAct',
    columns: [
      { key: 'actOne', beats: beats('setup', 'incitingIncident', 'plotPointOne') },
      { key: 'actTwo', beats: beats('risingAction', 'midpoint', 'plotPointTwo') },
      { key: 'actThree', beats: beats('climax', 'resolution') },
    ],
  },
  {
    id: 'fifteenBeats',
    columns: [
      { key: 'actOne', beats: beats('openingImage', 'themeStated', 'setUp', 'catalyst', 'debate') },
      { key: 'actTwo', beats: beats('breakIntoTwo', 'bStory', 'funAndGames', 'midpoint', 'badGuysCloseIn', 'allIsLost', 'darkNight') },
      { key: 'actThree', beats: beats('breakIntoThree', 'finale', 'finalImage') },
    ],
  },
  {
    id: 'herosJourney',
    columns: [
      { key: 'departure', beats: beats('ordinaryWorld', 'callToAdventure', 'refusal', 'mentor', 'threshold') },
      { key: 'initiation', beats: beats('tests', 'approach', 'ordeal', 'reward') },
      { key: 'return', beats: beats('roadBack', 'resurrection', 'elixir') },
    ],
  },
  {
    id: 'storyCircle',
    columns: [
      { key: 'order', beats: beats('you', 'need') },
      { key: 'chaos', beats: beats('go', 'search', 'find', 'take') },
      { key: 'orderAgain', beats: beats('returnHome', 'change') },
    ],
  },
  {
    id: 'sequences',
    columns: [
      { key: 'actOne', beats: sequences(1, 2) },
      { key: 'actTwo', beats: sequences(3, 4, 5, 6) },
      { key: 'actThree', beats: sequences(7, 8) },
    ],
  },
  {
    id: 'fourActs',
    columns: [
      { key: 'actOne', beats: sequences(1, 2) },
      { key: 'actTwoA', beats: sequences(3, 4) },
      { key: 'actTwoB', beats: sequences(5, 6) },
      { key: 'actThree', beats: sequences(7, 8) },
    ],
  },
  {
    id: 'innerOuter',
    columns: [
      { key: 'actOne', beats: [inner('innerDivided'), ...sequences(1), ...beats('hook'), ...sequences(2), ...beats('lock')] },
      { key: 'actTwoA', beats: [inner('innerApart'), ...sequences(3, 4)] },
      { key: 'actTwoB', beats: [inner('innerTogether'), ...sequences(5, 6)] },
      { key: 'actThree', beats: [inner('innerWhole'), ...sequences(7, 8)] },
      { key: 'cast', beats: beats('roleHero', 'roleOpponent', 'roleBond', 'roleGuide', 'roleWildCard') },
    ],
  },
  {
    id: 'ideaToDraft',
    columns: [
      { key: 'idea', beats: beats('ideaPremise', 'ideaHero', 'ideaGoal', 'ideaConflict', 'ideaStakes') },
      { key: 'actOne', beats: beats('ideaBeginning') },
      { key: 'actTwo', beats: beats('ideaMiddle') },
      { key: 'actThree', beats: beats('ideaEnd') },
    ],
  },
  {
    id: 'snowflake',
    columns: [
      { key: 'snowSummary', beats: beats('snowSentence', 'snowParagraph', 'snowCharacters') },
      { key: 'snowExpand', beats: beats('snowPage', 'snowViews', 'snowSynopsis', 'snowDetails') },
      { key: 'snowScenes', beats: beats('snowSceneList', 'snowSceneNotes', 'snowDraft') },
    ],
  },
  {
    id: 'fiveAct',
    columns: [
      { key: 'actOne', beats: beats('exposition') },
      { key: 'actTwo', beats: beats('risingAction') },
      { key: 'actThree', beats: beats('climax') },
      { key: 'actFour', beats: beats('fallingAction') },
      { key: 'actFive', beats: beats('denouement') },
    ],
  },
];

/** Translates a template's keys; i18next's `t` bound to the `story` namespace. */
export type TemplateText = (key: string, options?: { n?: number }) => string;

/** Where custom-arrange cards go: one column of the template per board column. */
const CARD_STEP_X = 280;
const CARD_STEP_Y = 180;
const CANVAS_MARGIN = 40;

/**
 * The board with `template` added after what is already on it: its acts as
 * new columns after the existing ones, and its beats placed on the free
 * canvas below any card already there.
 */
export function addTemplate(
  template: StructureTemplate,
  board: { beatColumns: BeatColumn[]; beats: BeatInfo[] },
  text: TemplateText,
): { beatColumns: BeatColumn[]; beats: BeatInfo[] } {
  const firstPosition = board.beatColumns.reduce((max, c) => Math.max(max, c.position), -1) + 1;
  const top = board.beats.reduce((max, b) => Math.max(max, (b.y || 0) + (b.cardHeight || CARD_STEP_Y)), CANVAS_MARGIN);
  const columns: BeatColumn[] = [];
  const added: BeatInfo[] = [];
  template.columns.forEach((column, c) => {
    const id = uuid();
    columns.push({ id, title: text(`beatTemplates.column.${column.key}`), position: firstPosition + c, width: 0 });
    column.beats.forEach((beat, position) => {
      added.push({
        id: uuid(),
        title: text(`beatTemplates.beat.${beat.n ? 'sequence' : beat.key}.title`, { n: beat.n }),
        description: text(`beatTemplates.beat.${beat.key}.text`),
        columnId: id,
        position,
        color: beat.color ?? '',
        imageUrl: '',
        cardWidth: 0,
        cardHeight: 0,
        x: CANVAS_MARGIN + c * CARD_STEP_X,
        y: top + position * CARD_STEP_Y,
        imageHeight: 0,
      });
    });
  });
  return { beatColumns: [...board.beatColumns, ...columns], beats: [...board.beats, ...added] };
}
