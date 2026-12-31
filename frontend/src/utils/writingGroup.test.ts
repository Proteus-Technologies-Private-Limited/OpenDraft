import { beforeEach, describe, expect, it } from 'vitest';
import {
  addDays, duePages, editTurn, hearFrom, isFinished, markSent, memberNamed, nextMeetingDate, normalizeGroup, noteTally,
  overCap, owedNotes, planRound, restoreMeeting, restoreMember, rotaText, setGiven, type WritingGroup,
} from './writingGroup';

const members = [{ id: 'a', name: 'Ana Reyes' }, { id: 'b', name: 'Ben' }, { id: 'c', name: 'Chidi' }];
let group: WritingGroup;
beforeEach(() => { group = normalizeGroup({ members, pageCap: 10, writersPerMeeting: 2 }); });
const send = (g: WritingGroup, meeting: number, writer: string) =>
  editTurn(g, g.meetings[meeting].id, writer, (turn) => markSent(g, turn, true));

describe('planning', () => {
  it('gives everybody a turn, so many to a meeting, in order', () => {
    const planned = planRound(group, '2027-01-12');
    expect(planned.meetings.map((m) => [m.date, m.turns.map((turn) => turn.writer)]))
      .toEqual([['2027-01-12', ['a', 'b']], ['2027-01-19', ['c']]]);
  });

  it('starts the next round with whoever has waited longest, and somebody new before them', () => {
    const planned = planRound({ ...group, writersPerMeeting: 1 }, '2027-01-12');
    const joined = { ...planned, members: [...members, { id: 'd', name: 'Dee' }] };
    expect(planRound(joined, '2027-02-09').meetings.slice(3).map((m) => m.turns[0].writer)).toEqual(['d', 'a', 'b', 'c']);
  });

  it('keeps the day of the week, and leaves time to read', () => {
    expect(nextMeetingDate(group, '2026-12-30')).toBe('2027-01-06');
    const planned = planRound(group, '2027-01-12');
    expect(nextMeetingDate(planned, '2026-12-30')).toBe('2027-01-26');
    // A group back from a long break does not plan meetings in the past.
    expect(nextMeetingDate(planned, '2027-06-02')).toBe('2027-06-15');
  });

  it('counts days over a month end and a clock change', () => {
    expect(addDays('2027-03-01', -7)).toBe('2027-02-22');
    expect(addDays('2027-03-27', 7)).toBe('2027-04-03');
  });
});

describe('pages and notes', () => {
  it('lists whose pages are due and when, until they are sent', () => {
    const planned = planRound(group, '2027-01-12');
    expect(duePages(send(planned, 0, 'a')).map(({ due, writers }) => [due, writers]))
      .toEqual([['2027-01-05', ['b']], ['2027-01-12', ['c']]]);
  });

  it('asks everyone else for notes once pages are sent, and nobody who joins later', () => {
    const sent = send(planRound(group, '2027-01-12'), 0, 'a');
    const joined = normalizeGroup({ ...sent, members: [...members, { id: 'd', name: 'Dee' }] });
    expect(owedNotes(joined)).toEqual([
      { reader: 'b', owed: [{ writer: 'a', date: '2027-01-12' }] },
      { reader: 'c', owed: [{ writer: 'a', date: '2027-01-12' }] },
    ]);
    const given = editTurn(joined, joined.meetings[0].id, 'a', (turn) => setGiven(turn, 'b', true));
    expect(owedNotes(given).map((o) => o.reader)).toEqual(['c']);
    expect(noteTally(given, 'b')).toEqual({ asked: 1, given: 1 });
    expect(noteTally(given, 'c')).toEqual({ asked: 1, given: 0 });
  });

  it('is finished once it is over with every page sent and every note given', () => {
    const planned = planRound(group, '2027-01-12');
    let done = send(planned, 1, 'c');
    expect(isFinished(done.meetings[1], '2027-02-01')).toBe(false);
    for (const id of ['a', 'b']) done = editTurn(done, done.meetings[1].id, 'c', (turn) => setGiven(turn, id, true));
    expect(isFinished(done.meetings[1], '2027-02-01')).toBe(true);
    expect(isFinished(done.meetings[1], '2027-01-19')).toBe(false);
  });

  it('warns past the cap only when there is one', () => {
    expect([overCap(group, 10), overCap(group, 11), overCap({ ...group, pageCap: 0 }, 200)]).toEqual([false, true, false]);
  });

  it('forgets a member everywhere when they leave', () => {
    const sent = send(planRound(group, '2027-01-12'), 0, 'a');
    const left = normalizeGroup({ ...sent, me: 'b', members: members.filter((m) => m.id !== 'b') });
    expect(left.me).toBe('');
    expect(left.meetings[0].turns).toHaveLength(1);
    expect(left.meetings[0].turns[0].readers).toEqual(['c']);
  });
});

describe('pages marked as sent by mistake, or not', () => {
  it('asks nobody while they are taken back, and keeps who gave notes', () => {
    const sent = send(planRound({ ...group, me: 'a' }, '2027-01-12'), 0, 'a');
    const ticked = editTurn(sent, sent.meetings[0].id, 'a', (turn) => ({ ...setGiven(turn, 'c', true), copy: 'tok', heard: ['b'], pages: 9 }));
    const back = normalizeGroup(editTurn(ticked, ticked.meetings[0].id, 'a', (turn) => markSent(ticked, turn, false)));
    expect(owedNotes(back)).toEqual([]);
    expect(noteTally(back, 'c')).toEqual({ asked: 0, given: 0 });
    expect(rotaText(back, (token) => token)).not.toContain('tok');
    expect(duePages(back)[0].writers).toEqual(['a', 'b']);
    expect(send(back, 0, 'a')).toEqual(ticked);
  });
});

describe('undoing a removal', () => {
  const without = (g: WritingGroup, id: string) => normalizeGroup({ ...g, members: g.members.filter((m) => m.id !== id) });
  const dee = { id: 'd', name: 'Dee' };
  let before: WritingGroup;
  beforeEach(() => {
    const sent = send(planRound({ ...group, me: 'b' }, '2027-01-12'), 0, 'a');
    before = editTurn(sent, sent.meetings[0].id, 'a', (turn) => ({ ...setGiven(setGiven(turn, 'b', true), 'c', true), copy: 'tok', heard: ['b'] }));
  });

  it('puts a member back exactly as they were when nothing else changed', () => {
    expect(normalizeGroup(restoreMember(without(before, 'b'), before, 'b'))).toEqual(before);
  });

  it('keeps what changed since the member was removed', () => {
    const left = without(before, 'b');
    let now = normalizeGroup({ ...left, me: 'c', pageCap: 25, members: [...left.members.map((m) => (m.id === 'a' ? { ...m, name: 'Ana R.' } : m)), dee] });
    now = editTurn(now, now.meetings[0].id, 'a', (turn) => ({ ...setGiven(turn, 'c', false), pages: 12 }));
    now = planRound({ ...now, meetings: now.meetings.slice(0, 1) }, '2027-03-02');
    const undone = normalizeGroup(restoreMember(now, before, 'b'));
    expect(undone.members.map((m) => m.name)).toEqual(['Ana R.', 'Ben', 'Chidi', 'Dee']);
    expect([undone.me, undone.pageCap]).toEqual(['c', 25]);
    expect(undone.meetings.slice(1)).toEqual(now.meetings.slice(1));
    expect(undone.meetings[0].turns.map((turn) => turn.writer)).toEqual(['a', 'b']);
    expect(undone.meetings[0].turns[0]).toEqual({ writer: 'a', sent: true, pages: 12, copy: 'tok', readers: ['b', 'c'], given: ['b'], heard: ['b'] });
  });

  it('looks for a member again on a reader copy chosen since', () => {
    const now = editTurn(without(before, 'b'), before.meetings[0].id, 'a', (turn) => ({ ...turn, copy: 'new' }));
    expect(restoreMember(now, before, 'b').meetings[0].turns[0].heard).toEqual([]);
  });

  it('puts a deleted meeting back and keeps what changed since', () => {
    const [first, second] = before.meetings;
    const left = without({ ...before, meetings: [second] }, 'c');
    const now = { ...left, members: [...left.members, dee], meetings: [{ ...second, date: '2027-01-26' }] };
    const undone = normalizeGroup(restoreMeeting(now, before, first.id));
    expect(undone.members.map((m) => m.id)).toEqual(['a', 'b', 'd']);
    expect(undone.meetings.map((m) => m.date)).toEqual(['2027-01-12', '2027-01-26']);
    // Chidi has left since, so the meeting comes back without them.
    expect(undone.meetings[0].turns[0]).toEqual({ ...first.turns[0], readers: ['b'], given: ['b'] });
  });
});

describe('notes on the reader copy', () => {
  it('knows a member by their name, or part of it when only one fits', () => {
    expect(memberNamed(members, ' ana ')?.id).toBe('a');
    expect(memberNamed(members, 'Ben Okafor')?.id).toBe('b');
    expect(memberNamed(members, 'An')).toBeUndefined();
    expect(memberNamed(members, '')).toBeUndefined();
    expect(memberNamed([...members, { id: 'x', name: 'Ana Silva' }], 'Ana')).toBeUndefined();
    expect(memberNamed([...members, { id: 'x', name: 'Ana' }], 'Ana')?.id).toBe('x');
  });

  it('ticks off who left notes, once, so a tick cleared by hand stays cleared', () => {
    const sent = send(planRound(group, '2027-01-12'), 0, 'a');
    const heard = hearFrom(sent, sent.meetings[0].turns[0], ['ben', 'Stranger', 'Ana Reyes']);
    expect(heard.given).toEqual(['b']);
    const cleared = setGiven(heard, 'b', false);
    expect(hearFrom(sent, cleared, ['Ben'])).toBe(cleared);
  });
});

it('writes the rota out for the group, with the link to pages still waiting for notes', () => {
  const sent = send(planRound(group, '2027-01-12'), 0, 'a');
  const linked = editTurn(sent, sent.meetings[0].id, 'a', (turn) => ({ ...turn, copy: 'tok' }));
  const text = rotaText(linked, (token) => `https://example.com/read/${token}`);
  expect(text).toMatch(/^Pages due .*2027.*: Ben\nPages due .*: Chidi\nPage cap: 10\n\nBen owes notes to Ana Reyes\nChidi owes notes to Ana Reyes\n\nAna Reyes: https:\/\/example\.com\/read\/tok$/);
});

it('reads back what it stored and survives anything else', () => {
  const sent = send(planRound(group, '2027-01-12'), 0, 'a');
  expect(normalizeGroup(JSON.parse(JSON.stringify(sent)))).toEqual(sent);
  for (const bad of [null, 5, 'x', [], { members: 'no', meetings: [{ id: 'm', date: 'soon' }], pageCap: -3, weeksBetween: 0 }]) {
    expect(normalizeGroup(bad)).toEqual(normalizeGroup(null));
  }
});
