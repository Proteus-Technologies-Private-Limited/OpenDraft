/**
 * A writing group's rota: whose pages are due for which meeting, how long they
 * may be, and who still owes notes on them.
 *
 * Everyone in the group writes their own script, so the rota belongs to the
 * writer and not to a project (stores/writingGroupStore). The notes themselves
 * are left on reader copies (services/readerCopies): when the writer's own turn
 * is linked to one, the names on its feedback tick off who has given notes.
 */
import { t } from '../i18n';
import { formatList } from '../i18n/format';
import { dayLabel, dayOf } from './roomNotes';
import { uuid } from './uuid';

export interface GroupMember { id: string; name: string }

/** One writer's pages at one meeting. */
export interface GroupTurn {
  writer: string;
  sent: boolean;
  /** How many pages they sent; 0 while not filled in. */
  pages: number;
  /** The writer's own reader copy of the pages, by token, or ''. */
  copy: string;
  /** Who was asked for notes: everyone else in the group on the day the pages were sent. */
  readers: string[];
  given: string[];
  /** Readers already ticked off from the reader copy, so clearing a tick by hand lasts. */
  heard: string[];
}

export interface GroupMeeting {
  id: string;
  /** YYYY-MM-DD. */
  date: string;
  turns: GroupTurn[];
}

export interface WritingGroup {
  members: GroupMember[];
  /** The member who is using the app, or ''. */
  me: string;
  /** Most pages a writer may send; 0 for no cap. */
  pageCap: number;
  writersPerMeeting: number;
  weeksBetween: number;
  /** How long before a meeting its pages are due. */
  daysToRead: number;
  meetings: GroupMeeting[];
}

export const GROUP_LIMITS = {
  pageCap: [0, 999], writersPerMeeting: [1, 20], weeksBetween: [1, 52], daysToRead: [0, 90],
} as const satisfies Partial<Record<keyof WritingGroup, readonly [number, number]>>;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const records = (value: unknown): Record<string, unknown>[] =>
  (Array.isArray(value) ? value.filter((v) => v && typeof v === 'object') : []);
const whole = (value: unknown, [min, max]: readonly [number, number], fallback: number): number =>
  (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback);

/** The group as stored, without anything that points at nobody. */
export function normalizeGroup(stored: unknown): WritingGroup {
  const raw = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  const members = records(raw.members).map((m) => ({ id: text(m.id), name: text(m.name).trim() })).filter((m) => m.id && m.name);
  const known = new Set(members.map((m) => m.id));
  const ids = (value: unknown) => (Array.isArray(value) ? value.filter((id): id is string => known.has(id)) : []);
  return {
    members,
    me: known.has(text(raw.me)) ? text(raw.me) : '',
    pageCap: whole(raw.pageCap, GROUP_LIMITS.pageCap, 0),
    writersPerMeeting: whole(raw.writersPerMeeting, GROUP_LIMITS.writersPerMeeting, 1),
    weeksBetween: whole(raw.weeksBetween, GROUP_LIMITS.weeksBetween, 1),
    daysToRead: whole(raw.daysToRead, GROUP_LIMITS.daysToRead, 7),
    meetings: records(raw.meetings).filter((m) => text(m.id) && /^\d{4}-\d{2}-\d{2}$/.test(text(m.date))).map((m) => ({
      id: text(m.id),
      date: text(m.date),
      turns: records(m.turns).filter((turn) => known.has(text(turn.writer))).map((turn) => ({
        writer: text(turn.writer),
        sent: turn.sent === true,
        pages: whole(turn.pages, [0, 9999], 0),
        copy: text(turn.copy),
        readers: ids(turn.readers),
        given: ids(turn.given),
        heard: ids(turn.heard),
      })),
    })).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return dayOf(new Date(y, m - 1, d + days));
}

export const newTurn = (writer: string): GroupTurn =>
  ({ writer, sent: false, pages: 0, copy: '', readers: [], given: [], heard: [] });

export const pagesDue = (group: WritingGroup, meeting: GroupMeeting): string => addDays(meeting.date, -group.daysToRead);

export const overCap = (group: WritingGroup, pages: number): boolean => group.pageCap > 0 && pages > group.pageCap;

/** When the next meeting falls: as long after the last as they are apart, and late enough for its pages to be asked for. */
export function nextMeetingDate(group: WritingGroup, today: string): string {
  const earliest = addDays(today, group.daysToRead);
  let date = group.meetings.at(-1)?.date;
  if (!date) return earliest;
  do date = addDays(date, group.weeksBetween * 7); while (date < earliest);
  return date;
}

/** Everybody once more, from `start` on: whoever has waited longest goes first. */
export function planRound(group: WritingGroup, start: string): WritingGroup {
  const lastTurn = (id: string) => group.meetings.filter((m) => m.turns.some((turn) => turn.writer === id)).pop()?.date ?? '';
  const queue = [...group.members].sort((a, b) => lastTurn(a.id).localeCompare(lastTurn(b.id)));
  const added: GroupMeeting[] = [];
  for (let i = 0; i < queue.length; i += group.writersPerMeeting) {
    added.push({
      id: uuid(),
      date: addDays(start, added.length * group.weeksBetween * 7),
      turns: queue.slice(i, i + group.writersPerMeeting).map((m) => newTurn(m.id)),
    });
  }
  return { ...group, meetings: [...group.meetings, ...added] };
}

/**
 * Pages marked as sent ask everyone else in the group for notes. Taken back,
 * they ask nobody (`owing`), but who was asked and who gave notes is kept, so
 * marking them as sent again brings it back.
 */
export function markSent(group: WritingGroup, turn: GroupTurn, sent: boolean): GroupTurn {
  if (sent === turn.sent) return turn;
  if (!sent || turn.readers.length > 0) return { ...turn, sent };
  return { ...turn, sent, readers: group.members.map((m) => m.id).filter((id) => id !== turn.writer) };
}

export function setGiven(turn: GroupTurn, reader: string, given: boolean): GroupTurn {
  return { ...turn, given: given ? [...new Set([...turn.given, reader])] : turn.given.filter((id) => id !== reader) };
}

export const owing = (turn: GroupTurn): string[] => (!turn.sent ? [] : turn.readers.filter((id) => !turn.given.includes(id)));

/** Over, with every page sent and every note given. */
export const isFinished = (meeting: GroupMeeting, today: string): boolean =>
  meeting.date < today && meeting.turns.every((turn) => turn.sent && owing(turn).length === 0);

/** Meetings still waiting for somebody's pages, soonest first. */
export function duePages(group: WritingGroup): Array<{ meeting: GroupMeeting; due: string; writers: string[] }> {
  return group.meetings.map((meeting) => ({
    meeting, due: pagesDue(group, meeting), writers: meeting.turns.filter((turn) => !turn.sent).map((turn) => turn.writer),
  })).filter(({ writers }) => writers.length > 0);
}

/** Who still owes notes, in the group's order, and on whose pages. Notes are wanted by the meeting. */
export function owedNotes(group: WritingGroup): Array<{ reader: string; owed: Array<{ writer: string; date: string }> }> {
  return group.members.map(({ id }) => ({
    reader: id,
    owed: group.meetings.flatMap((meeting) => meeting.turns
      .filter((turn) => owing(turn).includes(id)).map((turn) => ({ writer: turn.writer, date: meeting.date }))),
  })).filter(({ owed }) => owed.length > 0);
}

/** How often a member was asked for notes, and gave them. */
export function noteTally(group: WritingGroup, id: string): { asked: number; given: number } {
  const turns = group.meetings.flatMap((m) => m.turns).filter((turn) => turn.sent && turn.readers.includes(id));
  return { asked: turns.length, given: turns.filter((turn) => turn.given.includes(id)).length };
}

const nameWords = (name: string) => name.normalize('NFC').trim().toLocaleLowerCase().split(/\s+/);

/** The member a reader's typed name belongs to: the same name, or the only one it could be short for (Ana, Ana Reyes). */
export function memberNamed(members: readonly GroupMember[], name: string): GroupMember | undefined {
  const typed = nameWords(name);
  if (!typed[0]) return undefined;
  const same = members.filter((m) => nameWords(m.name).join(' ') === typed.join(' '));
  const startsAlike = (m: GroupMember) => nameWords(m.name).every((word, i) => i >= typed.length || word === typed[i]);
  const found = same.length > 0 ? same : members.filter(startsAlike);
  return found.length === 1 ? found[0] : undefined;
}

/** Tick off whoever left notes on the turn's reader copy since it was last looked at. */
export function hearFrom(group: WritingGroup, turn: GroupTurn, names: readonly string[]): GroupTurn {
  const found = new Set(names.map((name) => memberNamed(group.members, name)?.id));
  const fresh = turn.readers.filter((id) => found.has(id) && !turn.heard.includes(id));
  return fresh.length === 0 ? turn : { ...fresh.reduce((next, id) => setGiven(next, id, true), turn), heard: [...turn.heard, ...fresh] };
}

export const editTurn = (group: WritingGroup, meetingId: string, writer: string, edit: (turn: GroupTurn) => GroupTurn): WritingGroup => ({
  ...group,
  meetings: group.meetings.map((m) => (m.id !== meetingId ? m
    : { ...m, turns: m.turns.map((turn) => (turn.writer === writer ? edit(turn) : turn)) })),
});

/** `now` with the item `id` names in `before` back in its old place, unless it is there already. */
function putBack<T>(now: T[], before: readonly T[], idOf: (item: T) => string, id: string): T[] {
  const place = before.findIndex((item) => idOf(item) === id);
  if (place < 0 || now.some((item) => idOf(item) === id)) return now;
  const ahead = new Set(before.slice(0, place).map(idOf));
  const at = now.filter((item) => ahead.has(idOf(item))).length;
  return [...now.slice(0, at), before[place], ...now.slice(at)];
}

/** Undo a member's removal: they, their turns and their places among the readers come back, and later changes stay. */
export function restoreMember(now: WritingGroup, before: WritingGroup, id: string): WritingGroup {
  const same = (item: string) => item;
  return {
    ...now,
    members: putBack(now.members, before.members, (m) => m.id, id),
    me: now.me || (before.me === id ? id : ''),
    meetings: now.meetings.map((meeting) => {
      const old = before.meetings.find((m) => m.id === meeting.id);
      if (!old) return meeting;
      const turns = meeting.turns.map((turn) => {
        const was = old.turns.find((x) => x.writer === turn.writer);
        return !was ? turn : {
          ...turn,
          readers: putBack(turn.readers, was.readers, same, id),
          given: putBack(turn.given, was.given, same, id),
          // On another reader copy they have yet to be heard from.
          heard: turn.copy === was.copy ? putBack(turn.heard, was.heard, same, id) : turn.heard,
        };
      });
      return { ...meeting, turns: putBack(turns, old.turns, (turn) => turn.writer, id) };
    }),
  };
}

/** Undo a meeting's deletion, and keep later changes. */
export const restoreMeeting = (now: WritingGroup, before: WritingGroup, id: string): WritingGroup =>
  ({ ...now, meetings: putBack(now.meetings, before.meetings, (m) => m.id, id) });

export const memberName = (group: WritingGroup, id: string): string => group.members.find((m) => m.id === id)?.name ?? '';

/** What to send the group: the pages due, the cap, the writer's own link, and who owes notes. */
export function rotaText(group: WritingGroup, linkFor: (token: string) => string): string {
  const names = (ids: string[]) => formatList(ids.map((id) => memberName(group, id)));
  const due = duePages(group).map(({ meeting, due: day, writers }) =>
    t('dialogs:writingGroup.textDue', { date: dayLabel(day), names: names(writers), meeting: dayLabel(meeting.date) }));
  if (due.length > 0 && group.pageCap > 0) due.push(t('dialogs:writingGroup.textCap', { cap: group.pageCap }));
  const owed = owedNotes(group).map(({ reader, owed: list }) =>
    t('dialogs:writingGroup.textOwed', { reader: memberName(group, reader), names: names([...new Set(list.map((o) => o.writer))]) }));
  const links = group.meetings.flatMap((m) => m.turns).filter((turn) => turn.copy && owing(turn).length > 0)
    .map((turn) => `${memberName(group, turn.writer)}: ${linkFor(turn.copy)}`);
  return [due, owed, links].filter((part) => part.length > 0).map((part) => part.join('\n')).join('\n\n');
}
