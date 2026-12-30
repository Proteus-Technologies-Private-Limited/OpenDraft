/**
 * Setups and payoffs: a script note can mark its text as a setup, or as the
 * payoff of a setup note. Script Health and the Story Timeline read the links.
 *
 * A payoff can also name a setup in another script of the project, so what an
 * early episode plants a later one can pay off. The link is kept on the payoff
 * alone; the setup's own script learns of it by reading the others
 * (stores/storySeriesStore).
 */
export type StoryRole = 'setup' | 'payoff';

export interface StoryLinkNote {
  id: string;
  content: string;
  anchorText?: string;
  storyRole?: StoryRole;
  /** The setup note a payoff pays off. */
  setupId?: string;
  /** The script that setup is in, when it is another one, and its title then:
   *  an imported or copied project gives its scripts new ids. */
  setupScriptId?: string;
  setupScript?: string;
}

/** A script of the project, with its notes; null when they could not be read. */
export interface StoryScript {
  id: string;
  title: string;
  notes: readonly StoryLinkNote[] | null;
}

/** The project's scripts around the open one. */
export interface StorySeries {
  /** In the project's order, the open one among them. */
  scripts: readonly StoryScript[];
  openId: string;
  /** Some scripts were not read, or may not be shared with this writer, so a
   *  setup not found here is not known to be gone. */
  incomplete: boolean;
}

/** The other end of a link between two scripts. */
export interface OutsideLink {
  scriptId: string;
  title: string;
  note: StoryLinkNote;
  /** The payoff's script comes before the setup's. */
  early: boolean;
}

export interface StoryLinks<N extends StoryLinkNote> {
  setups: N[];
  /** Payoffs of each setup, by setup id. */
  payoffsOf: Map<string, N[]>;
  /** Payoffs that name no setup, or one that is gone or no longer a setup. */
  orphanPayoffs: N[];
  /** Payoffs of a setup in another script, by payoff id; null while that script is not known. */
  setupElsewhere: Map<string, OutsideLink | null>;
  /** Payoffs in other scripts of each setup that has any, by setup id. */
  payoffsElsewhere: Map<string, OutsideLink[]>;
}

/** The setup a payoff names in another script: where it is, or that it is gone or not known. */
export function findOutsideSetup(
  payoff: StoryLinkNote, ownScript: number, scripts: readonly StoryScript[], incomplete: boolean,
): { script: number; note: StoryLinkNote } | 'gone' | 'unknown' {
  const setupIn = (script: StoryScript) => script.notes?.find((n) => n.id === payoff.setupId && n.storyRole === 'setup');
  const named = scripts.findIndex((s) => s.id === payoff.setupScriptId);
  if (named >= 0) {
    const note = setupIn(scripts[named]);
    if (note) return { script: named, note };
    return scripts[named].notes ? 'gone' : 'unknown';
  }
  const holding = scripts.flatMap((s, script) => {
    const note = script === ownScript ? undefined : setupIn(s);
    return note ? [{ script, note }] : [];
  });
  return holding.find(({ script }) => scripts[script].title === payoff.setupScript) ?? holding[0]
    ?? (incomplete || scripts.some((s) => !s.notes) ? 'unknown' : 'gone');
}

/** `series` is the rest of the project; without it, links to other scripts are left as not known. */
export function storyLinks<N extends StoryLinkNote>(notes: readonly N[], series?: StorySeries | null): StoryLinks<N> {
  const setups = notes.filter((note) => note.storyRole === 'setup');
  const payoffsOf = new Map<string, N[]>(setups.map((setup) => [setup.id, []]));
  const orphanPayoffs: N[] = [];
  const setupElsewhere: StoryLinks<N>['setupElsewhere'] = new Map();
  const payoffsElsewhere: StoryLinks<N>['payoffsElsewhere'] = new Map();
  const open = series ? series.scripts.findIndex((s) => s.id === series.openId) : -1;
  const scripts = (series?.scripts ?? []).map((s, i) => (i === open ? { ...s, notes } : s));

  for (const note of notes) {
    if (note.storyRole !== 'payoff') continue;
    if (note.setupId && note.setupScriptId) {
      const found = series ? findOutsideSetup(note, open, scripts, series.incomplete) : 'unknown';
      if (found === 'gone') orphanPayoffs.push(note);
      else if (found === 'unknown') setupElsewhere.set(note.id, null);
      else {
        const { id, title } = scripts[found.script];
        setupElsewhere.set(note.id, { scriptId: id, title, note: found.note, early: open >= 0 && open < found.script });
      }
      continue;
    }
    const payoffs = note.setupId ? payoffsOf.get(note.setupId) : undefined;
    if (payoffs) payoffs.push(note);
    else orphanPayoffs.push(note);
  }

  if (series && open >= 0 && setups.length) {
    scripts.forEach((script, i) => {
      if (i === open) return;
      for (const note of script.notes ?? []) {
        if (note.storyRole !== 'payoff' || !note.setupScriptId || !payoffsOf.has(note.setupId ?? '')) continue;
        const found = findOutsideSetup(note, i, scripts, series.incomplete);
        if (typeof found === 'string' || found.script !== open) continue;
        const link = { scriptId: script.id, title: script.title, note, early: i < open };
        payoffsElsewhere.set(found.note.id, [...(payoffsElsewhere.get(found.note.id) ?? []), link]);
      }
    });
  }
  return { setups, payoffsOf, orphanPayoffs, setupElsewhere, payoffsElsewhere };
}

/** Whether a setup is paid off, in its own script or another. */
export function isPaidOff(links: StoryLinks<StoryLinkNote>, setupId: string): boolean {
  return !!links.payoffsOf.get(setupId)?.length || links.payoffsElsewhere.has(setupId);
}

/** Whether a setup is known to have no payoff: not while other scripts are being read, or could not be. */
export function isUnpaid(links: StoryLinks<StoryLinkNote>, setupId: string, series: StorySeries | null | undefined): boolean {
  return payoffsKnown(series) && !isPaidOff(links, setupId);
}

/** Whether every script that could hold a payoff has been read. */
export const payoffsKnown = (series: StorySeries | null | undefined) => series !== null && !series?.incomplete;

/** What a story-link note is about: the text it marks, else its own words. */
export function storyLinkLabel(note: StoryLinkNote): string {
  return (note.anchorText?.trim() || note.content.trim()).replace(/\s+/gu, ' ');
}

type StoryLinkFields = Pick<StoryLinkNote, 'storyRole' | 'setupId' | 'setupScriptId' | 'setupScript'>;

const OUTSIDE = 'outside:';

/** The Notes panel's choice for a setup in another script. */
export const outsideSetupValue = (scriptId: string, setupId: string) => OUTSIDE + JSON.stringify([scriptId, setupId]);

/** The note fields for one choice of the Notes panel's story link menu. */
export function storyLinkUpdate(value: string, scripts: readonly StoryScript[] = []): StoryLinkFields {
  const fields: StoryLinkFields = { storyRole: undefined, setupId: undefined, setupScriptId: undefined, setupScript: undefined };
  if (value === 'setup' || value === 'payoff') return { ...fields, storyRole: value };
  if (value.startsWith('payoff:')) return { ...fields, storyRole: 'payoff', setupId: value.slice('payoff:'.length) };
  if (value.startsWith(OUTSIDE)) {
    const [setupScriptId, setupId] = JSON.parse(value.slice(OUTSIDE.length)) as [string, string];
    return { storyRole: 'payoff', setupId, setupScriptId, setupScript: scripts.find((s) => s.id === setupScriptId)?.title };
  }
  return fields;
}

export function storyLinkValue(note: StoryLinkNote): string {
  if (note.storyRole !== 'payoff') return note.storyRole ?? '';
  if (!note.setupId) return 'payoff';
  return note.setupScriptId ? outsideSetupValue(note.setupScriptId, note.setupId) : `payoff:${note.setupId}`;
}

/** A saved script's setup and payoff notes. */
export function savedStoryNotes(content: Record<string, unknown> | null | undefined): StoryLinkNote[] {
  let notes = content?._notes;
  if (typeof notes === 'string') {
    try { notes = JSON.parse(notes); } catch { return []; }
  }
  if (!Array.isArray(notes)) return [];
  return (notes as Array<Partial<StoryLinkNote> | null>).flatMap((n) => (
    typeof n?.id === 'string' && (n.storyRole === 'setup' || n.storyRole === 'payoff')
      ? [{ ...n, id: n.id, content: typeof n.content === 'string' ? n.content : '' }] : []));
}
