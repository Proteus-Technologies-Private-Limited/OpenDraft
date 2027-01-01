/**
 * What the writer chose to put in the Pitch Document: whether it pitches a
 * series, and which characters. Kept in the script's document data, so the
 * document opens on the same choices and the Pitch to Read Aloud
 * (utils/pitchScript) cues the slides it really prints.
 */
import { startsAsSeries, type SeriesPitch } from './seriesPitch';

/** The script's document-data key for the Pitch Document's choices. */
export const PITCH_CHOICES_KEY = 'opendraft.pitchDocument';

/** Each one is left out until the writer departs from what the document starts with. */
export interface PitchChoices {
  series?: boolean;
  /** By name. */
  characters?: string[];
}

/** As many characters as fit on one page of the document, which is how many it starts with. */
export const CHARACTERS_PER_PAGE = 4;

/** Whatever the script holds under PITCH_CHOICES_KEY, with anything unreadable left out. */
export function readPitchChoices(raw: unknown): PitchChoices {
  const { series, characters } = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    ...(typeof series === 'boolean' ? { series } : {}),
    ...(Array.isArray(characters) ? { characters: characters.filter((name) => typeof name === 'string') } : {}),
  };
}

/** Whether the pitch has the series pages: as chosen, or as it starts out. */
export const pitchesAsSeries = (choices: PitchChoices, ...start: [SeriesPitch, boolean | undefined, string | undefined]): boolean =>
  choices.series ?? startsAsSeries(...start);

/** The characters the pitch shows: those chosen, or the first few. */
export const pitchedCharacters = <C extends { name: string }>(choices: PitchChoices, candidates: readonly C[]): C[] =>
  (choices.characters ? candidates.filter((c) => choices.characters?.includes(c.name)) : candidates.slice(0, CHARACTERS_PER_PAGE));

/** With a character put in or taken out. */
export function withCharacter(choices: PitchChoices, candidates: readonly { name: string }[], name: string): PitchChoices {
  const names = pitchedCharacters(choices, candidates).map((c) => c.name);
  const next = names.includes(name) ? names.filter((n) => n !== name) : [...names, name];
  const rest = { ...choices };
  delete rest.characters;
  const first = pitchedCharacters(rest, candidates);
  // Back to what it starts with, it goes on following the script.
  return next.length === first.length && first.every((c) => next.includes(c.name)) ? rest : { ...rest, characters: next };
}

/** With the series pages in or out; `start` is how the document opens by itself. */
export function withSeries(choices: PitchChoices, series: boolean, start: boolean): PitchChoices {
  const rest = { ...choices };
  delete rest.series;
  return series === start ? rest : { ...rest, series };
}
