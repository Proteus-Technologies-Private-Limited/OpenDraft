import { describe, expect, it } from 'vitest';
import {
  activePeople, addPeople, draftsByPerson, emailAddresses, emptyDistribution, groupsOf, normalizeDistribution, recordSend, recordSendByName,
  removePeople, statusOf, todayIso, type Distribution, type SendDetails,
} from './distribution';
import { readPeople } from './distributionPeople';
import { distributionLogReport, distributionReport } from './distributionReport';
import { exportedContent } from './exportPrivacy';

const send = (over: Partial<SendDetails>): SendDetails => ({ date: '2026-12-01', draft: 'Shooting Script', color: '', kind: 'script', note: '', ...over });
const people = (...names: string[]): Distribution => ({
  people: names.map((name) => ({ id: name, name, email: `${name.toLowerCase()}@example.com`, group: '' })), sends: [],
});
const labels = (d: Distribution, id: string) => draftsByPerson(d).get(id)!.missing.map((s) => s.color || s.draft);
const status = (d: Distribution, id: string) => statusOf(draftsByPerson(d).get(id)!);

describe('who has which draft', () => {
  it('names the drafts a person was not sent', () => {
    let d = recordSend(people('Ana', 'Ben', 'Cy'), send({}), ['Ana', 'Ben']);
    d = recordSend(d, send({ date: '2026-12-05', color: 'Blue' }), ['Ana']);
    expect(status(d, 'Ana')).toBe('current');
    expect(status(d, 'Ben')).toBe('behind');
    expect(labels(d, 'Ben')).toEqual(['Blue']);
    expect(status(d, 'Cy')).toBe('nothing');
  });

  it('counts a skipped set of revised pages as missing, until a complete script makes up for it', () => {
    let d = recordSend(people('Ana', 'Ben'), send({}), ['Ana', 'Ben']);
    d = recordSend(d, send({ date: '2026-12-05', color: 'Blue', kind: 'pages' }), ['Ana']);
    d = recordSend(d, send({ date: '2026-12-09', color: 'Pink', kind: 'pages' }), ['Ana', 'Ben']);
    expect(labels(d, 'Ben')).toEqual(['Blue']);
    d = recordSend(d, send({ date: '2026-12-10', color: 'Pink', kind: 'script' }), ['Ben']);
    expect(status(d, 'Ben')).toBe('current');
    expect(status(d, 'Ana')).toBe('current');
  });

  it('keeps an old draft old when it is sent late, and reads sends by date, not by when they were recorded', () => {
    let d = recordSend(people('Ana', 'Ben'), send({ date: '2026-12-05', color: 'Blue' }), ['Ana']);
    d = recordSend(d, send({ date: '2026-12-01' }), ['Ana']);
    d = recordSend(d, send({ date: '2026-12-08' }), ['Ben']);
    expect(draftsByPerson(d).get('Ana')!.latest!.color).toBe('Blue');
    expect(labels(d, 'Ben')).toEqual(['Blue']);
  });

  it('adds to a send of the same thing on the same day', () => {
    let d = recordSend(people('Ana', 'Ben'), send({}), ['Ana']);
    d = recordSend(d, send({ draft: ' shooting script ' }), ['Ana', 'Ben']);
    expect(d.sends).toHaveLength(1);
    expect(d.sends[0].to).toEqual(['Ana', 'Ben']);
    expect(recordSend(d, send({ note: 'printed' }), ['Ana']).sends).toHaveLength(2);
    expect(recordSend(d, send({}), [])).toBe(d);
  });
});

describe('people', () => {
  it('are added once, filling in what was missing', () => {
    let d = addPeople(emptyDistribution(), [{ name: 'Ana Ruiz', email: '', group: '' }, { name: '', email: '', group: 'Crew' }]);
    d = addPeople(d, [{ name: 'ana ruiz', email: 'ana@example.com', group: 'Network' }, { name: 'A. Ruiz', email: 'ANA@example.com', group: '' }]);
    expect(d.people).toHaveLength(1);
    expect(d.people[0]).toMatchObject({ name: 'Ana Ruiz', email: 'ana@example.com', group: 'Network' });
    // Another address is another person of the same name.
    expect(addPeople(d, [{ name: 'Ana Ruiz', email: 'other@example.com', group: '' }]).people).toHaveLength(2);
  });

  it('stay in the record when removed after a send, and come back as themselves', () => {
    let d = recordSend(people('Ana', 'Ben'), send({}), ['Ana']);
    d = removePeople(d, new Set(['Ana', 'Ben']));
    expect(activePeople(d)).toEqual([]);
    expect(d.people.map((p) => p.id)).toEqual(['Ana']);
    expect(distributionLogReport(d).rows).toHaveLength(1);
    d = recordSendByName(d, send({ color: 'Blue' }), ['ana', 'New Person']);
    expect(activePeople(d).map((p) => p.name)).toEqual(['Ana', 'New Person']);
    expect(d.sends[1].to).toEqual(['Ana', d.people[1].id]);
  });

  it('are read from pasted lines, a spreadsheet or an address book', () => {
    expect(readPeople('Jane Producer, jane@example.com, Network\n\nSam Director\nBo Lee <bo@example.com>')).toEqual([
      { name: 'Jane Producer', email: 'jane@example.com', group: 'Network' },
      { name: 'Sam Director', email: '', group: '' },
      { name: 'Bo Lee', email: 'bo@example.com', group: '' },
    ]);
    expect(readPeople('Name\tEmail\tGroup\nAna\tana@example.com\tCostume, Hair')).toEqual([
      { name: 'Ana', email: 'ana@example.com', group: 'Costume, Hair' },
    ]);
    expect(readPeople('"Ruiz, Ana",ana@example.com')).toEqual([{ name: 'Ruiz, Ana', email: 'ana@example.com', group: '' }]);
  });

  it('give their groups and addresses once each', () => {
    const list = [
      { id: '1', name: 'A', email: 'a@example.com', group: 'Network' }, { id: '2', name: 'B', email: 'A@example.com', group: 'network ' },
      { id: '3', name: 'C', email: '', group: 'Crew' },
    ];
    expect(groupsOf(list)).toEqual(['Crew', 'Network']);
    expect(emailAddresses(list)).toEqual(['a@example.com']);
  });
});

describe('the saved list', () => {
  it('drops what it cannot read and is null when empty', () => {
    expect(normalizeDistribution(undefined)).toBeNull();
    expect(normalizeDistribution('{bad')).toBeNull();
    expect(normalizeDistribution({ people: [], sends: [] })).toBeNull();
    const d = normalizeDistribution(JSON.stringify({
      people: [{ id: 'a', name: 'Ana' }, { name: 'no id' }, 5],
      sends: [{ id: 's', date: 'soon', draft: 'One', color: 'mauve', to: ['a', 'a', 'gone', 7] }],
    }))!;
    expect(d.people).toEqual([{ id: 'a', name: 'Ana', email: '', group: '' }]);
    expect(d.sends).toEqual([{ id: 's', date: '', draft: 'One', color: '', kind: 'script', note: '', to: ['a'] }]);
  });

  it('stays out of exported files unless the writer includes it', () => {
    const list = people('Ana');
    expect(exportedContent({ type: 'doc', _distribution: list })).toEqual({ type: 'doc' });
    const included = { type: 'doc', _distribution: { ...list, includeInExports: true } };
    expect(exportedContent(included)).toBe(included);
    // An older version follows the choice made now.
    expect(exportedContent(included, { type: 'doc', _distribution: list })).toEqual({ type: 'doc' });
    expect(exportedContent(included, { type: 'doc' })).toEqual({ type: 'doc' });
    expect(exportedContent({ _distribution: list }, included)).toEqual({ _distribution: list });
  });

  it('uses the writer\'s own day', () => {
    expect(todayIso(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});

describe('reports', () => {
  it('list who has what, and every copy sent, newest first', () => {
    let d = recordSend(people('Ana', 'Ben'), send({}), ['Ana', 'Ben']);
    d = recordSend(d, send({ date: '2026-12-05', color: 'Blue', kind: 'pages', note: 'printed' }), ['Ana']);
    const table = distributionReport(d);
    expect(table.rows[0].slice(3)).toEqual(['Shooting Script (Blue)', 'Dec 5, 2026', '']);
    expect(table.rows[1].slice(3)).toEqual(['Shooting Script', 'Dec 1, 2026', 'Shooting Script (Blue)']);
    expect(table.summary).toBe('People: 2 · Up to date: 1 · Missing a draft: 1 · Nothing sent yet: 0');
    const log = distributionLogReport(d);
    expect(log.rows).toHaveLength(3);
    expect(log.rows[0]).toEqual(['Dec 5, 2026', 'Shooting Script (Blue)', 'Revised pages', 'Ana', '', 'printed']);
    expect(distributionReport(null).rows).toEqual([]);
  });
});
