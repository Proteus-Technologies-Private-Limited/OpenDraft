/**
 * Setups and payoffs: a script note can mark its text as a setup, or as the
 * payoff of a setup note. Script Health and the Story Timeline read the links.
 */
export type StoryRole = 'setup' | 'payoff';

export interface StoryLinkNote {
  id: string;
  content: string;
  anchorText?: string;
  storyRole?: StoryRole;
  /** The setup note a payoff pays off. */
  setupId?: string;
}

export interface StoryLinks<N extends StoryLinkNote> {
  setups: N[];
  /** Payoffs of each setup, by setup id. */
  payoffsOf: Map<string, N[]>;
  /** Payoffs that name no setup, or one that is gone or no longer a setup. */
  orphanPayoffs: N[];
}

export function storyLinks<N extends StoryLinkNote>(notes: readonly N[]): StoryLinks<N> {
  const setups = notes.filter((note) => note.storyRole === 'setup');
  const payoffsOf = new Map<string, N[]>(setups.map((setup) => [setup.id, []]));
  const orphanPayoffs: N[] = [];
  for (const note of notes) {
    if (note.storyRole !== 'payoff') continue;
    const payoffs = note.setupId ? payoffsOf.get(note.setupId) : undefined;
    if (payoffs) payoffs.push(note);
    else orphanPayoffs.push(note);
  }
  return { setups, payoffsOf, orphanPayoffs };
}

/** What a story-link note is about: the text it marks, else its own words. */
export function storyLinkLabel(note: StoryLinkNote): string {
  return (note.anchorText?.trim() || note.content.trim()).replace(/\s+/gu, ' ');
}

/** The note fields for one choice of the Notes panel's story link menu. */
export function storyLinkUpdate(value: string): Pick<StoryLinkNote, 'storyRole' | 'setupId'> {
  if (value === 'setup') return { storyRole: 'setup', setupId: undefined };
  if (value === 'payoff') return { storyRole: 'payoff', setupId: undefined };
  if (value.startsWith('payoff:')) return { storyRole: 'payoff', setupId: value.slice('payoff:'.length) };
  return { storyRole: undefined, setupId: undefined };
}

export function storyLinkValue(note: StoryLinkNote): string {
  if (note.storyRole === 'payoff') return note.setupId ? `payoff:${note.setupId}` : 'payoff';
  return note.storyRole ?? '';
}
