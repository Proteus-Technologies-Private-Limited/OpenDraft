/**
 * Writers' room notes: what was said in each session of the room, which
 * episodes it was about, and who does what next.
 *
 * They belong to the project (`properties.room_notes`), beside its Idea Inbox,
 * because a session is often about several episodes or about the whole season.
 * An episode is one of the project's scripts, linked by its id, so renaming or
 * reordering the scripts never loses the link.
 */
import type { ReportTable } from '../plugins/registry';
import type { ReportPart } from './scriptReports';
import type { ProjectProperties } from '../services/api';
import { t } from '../i18n';
import { compareText, formatDate, formatList } from '../i18n/format';

/** Something somebody took away to do. */
export interface RoomStep {
  id: string;
  text: string;
  /** Who does it; '' while nobody has it. */
  who: string;
  /** The day it is wanted by (YYYY-MM-DD), or ''. */
  due: string;
  /** The episode it is for, or ''. */
  script_id: string;
  done: boolean;
}

export interface RoomSession {
  id: string;
  /** The day of the session (YYYY-MM-DD), or '' when cleared. */
  date: string;
  title: string;
  /** Who was there, as typed. */
  present: string;
  /** The episodes it was about; none means the season as a whole. */
  script_ids: string[];
  notes: string;
  steps: RoomStep[];
}

/** A step with the session it came from. */
export interface SessionStep {
  session: RoomSession;
  step: RoomStep;
}

type EpisodeName = { id: string; title: string };

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const records = (value: unknown): Record<string, unknown>[] =>
  (Array.isArray(value) ? value.filter((v) => v && typeof v === 'object' && text(v.id)) : []);

/** The sessions as stored, whatever else is in there. Fields a newer version added are kept. */
export function readRoomNotes(stored: unknown): RoomSession[] {
  return records(stored).map((s) => ({
    ...s,
    id: text(s.id),
    date: text(s.date),
    title: text(s.title),
    present: text(s.present),
    script_ids: Array.isArray(s.script_ids) ? s.script_ids.filter((id): id is string => typeof id === 'string') : [],
    notes: text(s.notes),
    steps: records(s.steps).map((step) => ({
      ...step,
      id: text(step.id),
      text: text(step.text),
      who: text(step.who),
      due: text(step.due),
      script_id: text(step.script_id),
      done: step.done === true,
    })),
  }));
}

/** Project properties to save without touching the room notes, which may have changed since they were read. */
export function withoutRoomNotes<P extends Partial<ProjectProperties>>(properties: P): Omit<P, 'room_notes'> {
  const rest = { ...properties };
  delete rest.room_notes;
  return rest;
}

/** A calendar day as it is stored, by the writer's own clock. */
export function dayOf(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** A stored day in the interface language. Read as a local day: as an ISO date it would be midnight UTC, the day before in the Americas. */
export function dayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return y && m && d ? formatDate(new Date(y, m - 1, d)) : '';
}

/** A new session, with whoever was in the last one. */
export function newSession(id: string, now: Date, last?: RoomSession): RoomSession {
  return { id, date: dayOf(now), title: '', present: last?.present ?? '', script_ids: [], notes: '', steps: [] };
}

/** Latest first; sessions of the same day in the order they were added, latest first. */
export function sortSessions(sessions: readonly RoomSession[]): RoomSession[] {
  return sessions.map((session, i) => ({ session, i }))
    .sort((a, b) => b.session.date.localeCompare(a.session.date) || b.i - a.i)
    .map(({ session }) => session);
}

/** Whether a session has anything to do with an episode: it was about it, or left something to do for it. */
export const isAbout = (session: RoomSession, scriptId: string): boolean =>
  session.script_ids.includes(scriptId) || session.steps.some((s) => s.script_id === scriptId);

const nameKey = (who: string) => who.trim().toLocaleLowerCase();

/** Whoever has been given something to do, for offering their names again. */
export function roomPeople(sessions: readonly RoomSession[]): string[] {
  const names = new Map<string, string>();
  for (const { steps } of sessions) for (const { who } of steps) if (who.trim() && !names.has(nameKey(who))) names.set(nameKey(who), who.trim());
  return [...names.values()].sort(compareText);
}

/** Soonest first, those with no day last. */
const byDue = (a: SessionStep, b: SessionStep) =>
  Number(!a.step.due) - Number(!b.step.due) || a.step.due.localeCompare(b.step.due) || a.session.date.localeCompare(b.session.date);

const allSteps = (sessions: readonly RoomSession[]): SessionStep[] =>
  sessions.flatMap((session) => session.steps.map((step) => ({ session, step })));

/**
 * What is still to do from every session, by person, so nothing agreed three
 * sessions ago is lost. Steps nobody has come last, under ''.
 */
export function openSteps(sessions: readonly RoomSession[], scriptId = ''): Array<{ who: string; steps: SessionStep[] }> {
  const open = allSteps(sessions).filter(({ session, step }) =>
    !step.done && (!scriptId || step.script_id === scriptId || (!step.script_id && session.script_ids.includes(scriptId))));
  return ['', ...roomPeople(sessions)].map((who) => ({
    who, steps: open.filter(({ step }) => nameKey(step.who) === nameKey(who)).sort(byDue),
  })).filter((group) => group.steps.length > 0)
    .sort((a, b) => Number(!a.who) - Number(!b.who));
}

/** Sessions brought in with a project whose scripts were given new ids. A script that did not come across is unlinked. */
export function withNewScriptIds(sessions: readonly RoomSession[], ids: ReadonlyMap<string, string>): RoomSession[] {
  return sessions.map((s) => ({
    ...s,
    script_ids: s.script_ids.flatMap((id) => ids.get(id) ?? []),
    steps: s.steps.map((step) => ({ ...step, script_id: ids.get(step.script_id) ?? '' })),
  }));
}

/** What stands before and after a writer's own notes once what was written elsewhere is kept with them. */
export interface NotesAround { before: string; after: string }

export const putAround = (own: string, { before, after }: NotesAround): string =>
  (own ? before + own + after : before.trimEnd() + (before && after ? after : after.trimStart()));

/** `theirs` as paragraphs added before and after `base`, or null when it was changed in some other way. */
function addedAround(base: string, theirs: string): NotesAround | null {
  if (theirs === base) return { before: '', after: '' };
  const at = base.trim() ? theirs.indexOf(base) : -1;
  if (at < 0) return null;
  const before = theirs.slice(0, at);
  const after = theirs.slice(at + base.length);
  return (!before || before.endsWith('\n')) && (!after || after.startsWith('\n')) ? { before, after } : null;
}

/**
 * What to keep with notes typed over `base` when they are now `theirs`. Paragraphs
 * added there stay where they are; notes rewritten there are kept whole, ahead of the writer's own.
 */
export function keptWith(base: string, theirs: string): NotesAround {
  return addedAround(base, theirs) ?? { before: theirs.trim() ? `${theirs.trim()}\n\n` : '', after: '' };
}

/** Notes changed on two sides, with nothing either side wrote lost. Without a base, nobody knows who wrote first. */
export function mergeNotes(base: string | undefined, mine: string, theirs: string): string {
  if (theirs === base || (base === undefined && mine.includes(theirs))) return mine;
  if (mine === base || mine === theirs || (base === undefined && theirs.includes(mine))) return theirs;
  const mineAdded = base === undefined ? null : addedAround(base, mine);
  if (mineAdded && !addedAround(base!, theirs)) return putAround(theirs, mineAdded);
  return putAround(mine, keptWith(base ?? '', theirs));
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Each field from the side that changed it; from `mine` where both did. */
function mergeFields<T extends object>(base: T | undefined, mine: T, theirs: T): T {
  const [b, m, c] = [base, mine, theirs] as Array<Record<string, unknown> | undefined>;
  const changed = (key: string) => (b ? !same(m![key], b[key]) : m![key] !== undefined && m![key] !== '' && m![key] !== false);
  return Object.fromEntries([...new Set([...Object.keys(theirs), ...Object.keys(mine)])]
    .map((key) => [key, (changed(key) ? m : c)![key]])) as T;
}

function mergeSteps(base: RoomStep[] | undefined, mine: RoomStep[], theirs: RoomStep[]): RoomStep[] {
  const find = (steps: RoomStep[] | undefined, id: string) => steps?.find((s) => s.id === id);
  return [...mine, ...theirs.filter((s) => !find(mine, s.id))].flatMap((step) => {
    const [b, m, c] = [find(base, step.id), find(mine, step.id), find(theirs, step.id)];
    if (m && c) return [mergeFields(b, m, c)];
    // Removed on one side: gone, unless the other changed it since.
    return b && same(step, b) ? [] : [step];
  });
}

/**
 * A session changed on two devices, `mine` being this one's: field by field and
 * step by step, with both texts of the notes. `base` is what they last agreed on.
 */
export function mergeSessions(base: RoomSession | undefined, mine: RoomSession, theirs: RoomSession): RoomSession {
  const linked = [...new Set([...mine.script_ids, ...theirs.script_ids])];
  return {
    ...mergeFields(base, mine, theirs),
    script_ids: linked.filter((id) => !base?.script_ids.includes(id) || (mine.script_ids.includes(id) && theirs.script_ids.includes(id))),
    notes: mergeNotes(base?.notes, mine.notes, theirs.notes),
    steps: mergeSteps(base?.steps, mine.steps, theirs.steps),
  };
}

/** What a session is called: its day, and its title or the episodes it was about. */
export function sessionName(session: RoomSession, episodes: readonly EpisodeName[]): string {
  const about = session.title.trim() || formatList(episodes.filter((e) => session.script_ids.includes(e.id)).map((e) => e.title));
  return [dayLabel(session.date), about].filter(Boolean).join(' · ') || t('story:room.untitled');
}

// ── Reports ─────────────────────────────────────────────────────────────────

/** The sessions the notes can be narrowed to, latest first: one session's are what goes round afterwards. */
export function roomNotesParts(sessions: readonly RoomSession[], episodes: readonly EpisodeName[]): ReportPart[] {
  return sortSessions(sessions).map((s) => ({ id: s.id, label: sessionName(s, episodes) }));
}

/** What each session said, a paragraph to a row, ending with who does what next. */
export function roomNotesReport(sessions: readonly RoomSession[], episodes: readonly EpisodeName[], part?: string): ReportTable {
  const one = sessions.find((s) => s.id === part);
  const shown = one ? [one] : sortSessions(sessions);
  const rows = shown.flatMap((session) => {
    const about = episodes.filter((e) => session.script_ids.includes(e.id)).map((e) => e.title);
    const section = (label: string, lines: string[]) =>
      lines.map((l) => l.trim()).filter(Boolean).map((line, i) => [i === 0 ? label : '', line]);
    const lines = [
      ...section(t('story:room.episodes'), [about.join(', ')]),
      ...section(t('story:room.present'), [session.present]),
      ...section(t('story:room.notes'), session.notes.split('\n')),
      ...section(t('story:room.next'), session.steps.map((step) => stepLine(step, episodes))),
    ];
    return one ? lines : lines.map((line, i) => [i === 0 ? sessionName(session, episodes) : '', ...line]);
  });
  return {
    title: t('story:room.report.label'),
    summary: one ? sessionName(one, episodes) : t('story:room.report.summary', { sessions: shown.length }),
    columns: [...(one ? [] : [t('story:room.report.session')]), t('story:room.report.section'), t('story:room.notes')],
    rows,
    portrait: true,
  };
}

function stepLine(step: RoomStep, episodes: readonly EpisodeName[]): string {
  const detail = [
    episodes.find((e) => e.id === step.script_id)?.title,
    step.due && t('story:room.dueOn', { date: dayLabel(step.due) }),
    step.done && t('story:room.done'),
  ].filter(Boolean).join(', ');
  return `${step.who.trim() || t('story:room.nobody')}: ${step.text}${detail ? ` (${detail})` : ''}`;
}

/** The people the next steps can be narrowed to, and those nobody has. */
export function nextStepsParts(sessions: readonly RoomSession[]): ReportPart[] {
  const people = roomPeople(sessions).map((who) => ({ id: `who:${nameKey(who)}`, label: who }));
  const loose = allSteps(sessions).some(({ step }) => !step.who.trim());
  return loose ? [...people, { id: 'who:', label: t('story:room.nobody') }] : people;
}

/** Everything the room gave somebody to do, what is still open first. */
export function nextStepsReport(sessions: readonly RoomSession[], episodes: readonly EpisodeName[], part?: string): ReportTable {
  const steps = allSteps(sessions).filter(({ step }) => !part || part === `who:${nameKey(step.who)}`)
    .sort((a, b) => Number(a.step.done) - Number(b.step.done)
      || Number(!a.step.who.trim()) - Number(!b.step.who.trim()) || compareText(a.step.who.trim(), b.step.who.trim()) || byDue(a, b));
  return {
    title: t('story:room.steps.label'),
    summary: t('story:room.steps.summary', { open: steps.filter(({ step }) => !step.done).length, done: steps.filter(({ step }) => step.done).length }),
    columns: [
      t('story:room.who'), t('story:room.what'), t('projects:seriesReports.columns.episode'),
      t('story:room.due'), t('story:room.report.session'), t('story:room.steps.status'),
    ],
    rows: steps.map(({ session, step }) => [
      step.who.trim() || t('story:room.nobody'), step.text, episodes.find((e) => e.id === step.script_id)?.title ?? '',
      dayLabel(step.due), sessionName(session, episodes), step.done ? t('story:room.done') : t('story:room.steps.open'),
    ]),
  };
}
