import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import {
  characterMatcher, BUILT_IN_REPORTS, collectReportScenes, cueName, formatEighths, reportToCsv, scriptHealthReport, type ReportInput,
} from './scriptReports';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import type { CharacterProfile, TagCategory, TagItem } from '../stores/editorStore';

const el = (type: string, text: string, attrs?: Record<string, unknown>, marks?: JSONContent['marks']): JSONContent => ({
  type, content: [{ type: 'text', text, ...(marks ? { marks } : {}) }], ...(attrs ? { attrs } : {}),
});
const tagged = (tagId: string) => [{ type: 'productionTag', attrs: { tagId, categoryId: 'props' } }];

const doc: JSONContent = {
  type: 'doc',
  content: [
    { type: 'titlePage', attrs: { field: 'title', tpTitle: 'X' } },
    el('sceneHeading', 'INT. KITCHEN - NIGHT', { sceneNumber: '1' }),
    el('action', 'Maya grips the knife.', undefined, tagged('t-knife')),
    el('character', 'MAYA'),
    el('dialogue', 'You came back.'),
    el('character', "DEV (CONT'D)"),
    el('parenthetical', '(quietly)'),
    el('dialogue', 'I never left.'),
    el('sceneHeading', 'EXT. ROOF - DAY', { sceneNumber: '2' }),
    {
      type: 'dualDialogue',
      content: [
        { type: 'dualDialogueColumn', content: [el('character', 'MAYA'), el('dialogue', 'Now.')] },
        { type: 'dualDialogueColumn', content: [el('character', 'SAM (O.S.)'), el('dialogue', 'Not yet.')] },
      ],
    },
    el('sceneHeading', 'INT. KITCHEN - LATER', { sceneNumber: '2A' }),
    el('action', 'The knife is gone.', undefined, tagged('t-knife')),
  ],
};

const profiles = [
  { name: 'MAYA', role: 'Lead', gender: 'Female', age: '34', description: '<p>A cook &amp; a liar.</p>' },
] as unknown as CharacterProfile[];
const tags = [
  { id: 't-knife', categoryId: 'props', name: 'Kitchen knife', text: 'knife', notes: 'Rubber for stunts', sceneId: null, elementType: 'action', createdAt: '' },
] as TagItem[];
const categories: TagCategory[] = [{ id: 'props', name: 'Props', color: '#000', isBuiltIn: true }];

const input: ReportInput = { doc, characterProfiles: profiles, tags, tagCategories: categories, timing: DEFAULT_TIMING_OPTIONS };
it('lists each report once', () => {
  const ids = BUILT_IN_REPORTS.map((r) => r.id);
  expect(ids).toEqual([...new Set(ids)]);
});

const report = (id: string) => BUILT_IN_REPORTS.find((r) => r.id === id)!.build(input);

describe('collecting scenes', () => {
  const scenes = collectReportScenes(doc, DEFAULT_TIMING_OPTIONS);

  it('reads numbers, locations and speakers, dual dialogue included', () => {
    expect(scenes.map((s) => s.number)).toEqual(['1', '2', '2A']);
    expect(scenes.map((s) => s.location)).toEqual(['KITCHEN', 'ROOF', 'KITCHEN']);
    expect(scenes[0].speakers).toEqual(['MAYA', 'DEV']);
    expect(scenes[1].speakers).toEqual(['MAYA', 'SAM']);
    expect(scenes[0].dialogue.get('DEV')).toEqual({ speeches: 1, words: 3 });
  });

  it('finds the tags marked in each scene', () => {
    expect(scenes.map((s) => s.tagIds.has('t-knife'))).toEqual([true, false, true]);
  });

  it('measures every scene as at least an eighth of a page', () => {
    for (const s of scenes) expect(s.eighths).toBeGreaterThanOrEqual(1);
  });
});

describe('the built-in reports', () => {
  it('scene report: one row per scene', () => {
    const t = report('scenes');
    expect(t.rows.map((r) => r[0])).toEqual(['1', '2', '2A']);
    expect(t.rows[0][7]).toBe('MAYA, DEV');
  });

  it('character report: totals across scenes, most words first', () => {
    const t = report('characters');
    const maya = t.rows.find((r) => r[0] === 'MAYA')!;
    expect(maya.slice(0, 5)).toEqual(['MAYA', 'Lead', 'Female', 2, 4]);
    expect(maya[7]).toBe('1, 2');
    expect(t.rows[0][0]).toBe('MAYA');
  });

  it('location report: a location used twice is one row', () => {
    const t = report('locations');
    const kitchen = t.rows.find((r) => r[0] === 'KITCHEN')!;
    expect(kitchen[1]).toBe('INT.');
    expect(kitchen[3]).toBe(2);
    expect(kitchen[5]).toBe('1, 2A');
  });

  it('cast report: profile text without its HTML', () => {
    const t = report('cast');
    expect(t.rows.find((r) => r[0] === 'MAYA')).toEqual(['MAYA', 'Lead', 'Female', '34', 2, 0, '', 'A cook & a liar.']);
  });

  it('cast report: scenes a character is in without a line, named in the action or tagged as Cast', () => {
    const quiet: JSONContent = {
      type: 'doc',
      content: [
        el('sceneHeading', 'INT. KITCHEN - NIGHT', { sceneNumber: '1' }),
        el('action', 'DEV washes up. Maya watches from the door.'),
        el('character', 'MAYA'),
        el('dialogue', 'Leave it.'),
        el('sceneHeading', 'EXT. ROOF - DAY', { sceneNumber: '2' }),
        el('action', 'A man smokes beside Dev’s jacket.'),
        el('sceneHeading', 'INT. HALL - DAY', { sceneNumber: '3' }),
        el('action', 'Footsteps.', undefined, [{ type: 'productionTag', attrs: { tagId: 't-sam', categoryId: 'cast' } }]),
        el('sceneHeading', 'INT. CAR - DAY', { sceneNumber: '4' }),
        el('character', 'DEV'),
        el('dialogue', 'Drive.'),
      ],
    };
    const castTags = [{ id: 't-sam', categoryId: 'cast', name: 'Sam', text: 'Footsteps', notes: '', sceneId: null, elementType: 'action', createdAt: '' }] as TagItem[];
    const man = [{ name: 'MAN', role: '', gender: '', age: '', description: '' }] as unknown as CharacterProfile[];
    const t = BUILT_IN_REPORTS.find((r) => r.id === 'cast')!.build({ ...input, doc: quiet, tags: castTags, characterProfiles: man });
    const row = (name: string) => t.rows.find((r) => r[0] === name)!;
    // Named in capitals or as a name; a possessive counts.
    expect(row('DEV').slice(4, 7)).toEqual([1, 2, '1, 2']);
    // Speaking in scene 1 is not also a silent appearance there.
    expect(row('MAYA').slice(4, 7)).toEqual([1, 0, '']);
    // Tagged as Cast without being named.
    expect(row('SAM').slice(4, 7)).toEqual([0, 1, '3']);
    // "A man" is a word, not the character MAN.
    expect(row('MAN').slice(4, 7)).toEqual([0, 0, '']);
  });

  it('cast report: a name that is also a word is not read into a scene', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        el('sceneHeading', 'INT. KITCHEN - NIGHT', { sceneNumber: '1' }),
        el('action', 'Will she stay? Hope drains from her face. Rent is due May 1st.'),
        el('sceneHeading', 'INT. HALL - NIGHT', { sceneNumber: '2' }),
        el('action', 'She waits for Will. "Hope," she says.'),
        el('sceneHeading', 'EXT. YARD - DAY', { sceneNumber: '3' }),
        el('action', 'An empty yard.'),
        el('sceneHeading', 'INT. CAR - DAY', { sceneNumber: '4', sceneDetails: { present: ['MAY'] } }),
        el('character', 'WILL'),
        el('dialogue', 'Go.'),
        el('character', 'HOPE'),
        el('dialogue', 'No.'),
      ],
    };
    const t = BUILT_IN_REPORTS.find((r) => r.id === 'cast')!.build({ ...input, doc, tags: [], characterProfiles: [] });
    const row = (name: string) => t.rows.find((r) => r[0] === name)!;
    // At the start of a sentence a name could be the word: only "for Will" counts.
    expect(row('WILL').slice(4, 7)).toEqual([1, 1, '2']);
    expect(row('HOPE').slice(4, 7)).toEqual([1, 0, '']);
    // A date is no appearance; the scene's details listing her is.
    expect(row('MAY').slice(4, 7)).toEqual([0, 1, '4']);
  });

  it('finds a character the same way however many scenes it looks through', () => {
    const named = characterMatcher('Dev');
    expect(['DEV enters.', 'She calls Dev.', 'Dev waits.', 'They follow Dev’s car.', 'Room 12 for Dev 3.'].map(named))
      .toEqual([true, true, true, true, false]);
  });

  it('counts a name that starts a sentence, unless the name is also an everyday word', () => {
    const maya = characterMatcher('Maya');
    expect([
      'Maya sits at the table.', 'The door opens. Maya enters.', 'He waits... Maya never comes.', '(Maya watches.)',
      'Maya’s bag falls.', 'Mr. Maya waves.',
    ].map(maya)).toEqual([true, true, true, true, true, true]);
    const will = characterMatcher('Will');
    expect(['Will she stay?', 'The door opens. Will it hold?', 'She waits for Will.', 'Dr. Will arrives.'].map(will))
      .toEqual([false, false, true, true]);
  });

  it('counts a plain name at the start of a sentence', () => {
    expect(characterMatcher('Jack')('Jack enters the room.')).toBe(true);
    expect(characterMatcher('Max')('The door opens. Max looks up.')).toBe(true);
    expect(characterMatcher('Will')('Will she come back?')).toBe(false);
  });

  it('finds a name wherever it sits among other characters', () => {
    const dev = characterMatcher('Dev');
    // A match skipped (before a number, or a word starting a sentence) does not hide the next one.
    expect(dev('Room 12 for Dev 3, then Dev leaves.')).toBe(true);
    expect(characterMatcher('Will')('Will Will stay?')).toBe(true);
    expect(dev('DEV, DEV and DEV.')).toBe(true);
    expect(dev('DEVDEV')).toBe(false);
    // Letters outside the Basic Multilingual Plane are letters; an emoji is not.
    expect(dev('𝒜Dev waits.')).toBe(false);
    expect(dev('𝒜 Dev waits.')).toBe(true);
    expect(characterMatcher('Will')('🙂Will stays.')).toBe(true);
  });

  it('breakdown report: each tagged item with its scenes', () => {
    expect(report('breakdown').rows).toEqual([['Props', 'Kitchen knife', 2, '1, 2A', 'Rubber for stunts']]);
  });
});

describe('formatting', () => {
  it('writes page lengths in eighths', () => {
    expect(formatEighths(3)).toBe('3/8');
    expect(formatEighths(8)).toBe('1');
    expect(formatEighths(11)).toBe('1 3/8');
  });

  it('reads cues without their extensions', () => {
    expect(cueName("maya (v.o.) (cont'd)")).toBe('MAYA');
    expect(cueName('DR. SMITH (O.S.)')).toBe('DR. SMITH');
    // A comic script's balloon types.
    expect(cueName('MARA (WHISPER)')).toBe('MARA');
    expect(cueName('ROBOT (ELECTRONIC)')).toBe('ROBOT');
    expect(cueName('KEEPER (OFF) (THOUGHT)')).toBe('KEEPER');
  });

  it('puts the notes after the rows, below an empty line', () => {
    const csv = reportToCsv({ title: 'T', columns: ['Name', 'Words'], rows: [['Zoë', 3]], notes: ['Drafts:', 'Typed in, not checked.'] });
    expect(csv).toBe('\uFEFFName,Words\r\nZoë,3\r\n\r\nDrafts:\r\n"Typed in, not checked."\r\n');
  });

  it('writes CSV a spreadsheet opens safely', () => {
    const csv = reportToCsv({ title: 'T', columns: ['Name', 'Note'], rows: [['=HYPERLINK("x")', 'a, "b"\nc'], ['Zoë', 3]] });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toBe('\uFEFFName,Note\r\n"\'=HYPERLINK(""x"")","a, ""b""\nc"\r\nZoë,3\r\n');
  });
});

describe('notes reports', () => {
  const noted = (id: string) => [{ type: 'scriptNote', attrs: { noteId: id, color: '#f4d35e' } }];
  const notesDoc: JSONContent = {
    type: 'doc',
    content: [
      el('sceneHeading', 'INT. KITCHEN - NIGHT', { sceneNumber: '1' }),
      el('action', 'Maya grips the knife.', undefined, noted('late')),
      el('sceneHeading', 'EXT. ROOF - DAY', { sceneNumber: '2' }),
      {
        type: 'dualDialogue',
        content: [{ type: 'dualDialogueColumn', content: [el('character', 'MAYA'), el('dialogue', 'Now.', undefined, noted('dual'))] }],
      },
    ],
  };
  const base = { elementType: 'action', contextLabel: '', color: 'Yellow' as const, sceneId: null, createdAt: '2026-10-01T09:00:00.000Z' };
  const notes = [
    // Stored newest first; the report lists them in script order.
    { ...base, id: 'dual', content: 'Overlap? @ana_ruiz', anchorText: 'Now.', author: 'Ana', assignee: 'Ben' },
    {
      ...base, id: 'late', content: 'Cut this', anchorText: 'Maya grips', author: 'Ben',
      resolved: true, resolvedBy: 'Ana', resolvedAt: '2026-10-03T00:00:00.000Z',
      replies: [{ id: 'r1', author: 'Ana Ruiz', content: 'Done, @Ben.', createdAt: '2026-10-02T00:00:00.000Z' }],
    },
    { ...base, id: 'gone', content: 'Highlight was deleted', anchorText: 'old text' },
  ];
  const generalNotes = [{ id: 'g', title: 'Tone', content: 'Darker', color: 'Blue' as const, createdAt: '2026-10-04T00:00:00.000Z' }];
  const notesInput: ReportInput = { ...input, doc: notesDoc, notes, generalNotes };
  const build = (id: string) => BUILT_IN_REPORTS.find((r) => r.id === id)!.build(notesInput);

  it('lists notes in script order with their scene, replies under them, then general and stray notes', () => {
    const t = build('notes');
    expect(t.rows.map((r) => [r[0], r[1], r[2], r[3], r[4]])).toEqual([
      ['1', '1', 'Maya grips', 'Ben', 'Cut this'],
      ['1.1', '', '', 'Ana Ruiz', 'Done, @Ben.'],
      ['2', '2', 'Now.', 'Ana', 'Overlap? @Ana Ruiz'],
      ['3', 'General', 'Tone', '', 'Darker'],
      ['4', '', 'old text', '', 'Highlight was deleted'],
    ]);
    expect(t.rows[0][5]).toBe('Resolved by Ana 2026-10-03');
    expect(t.rows[2].slice(5)).toEqual(['Open', 'Ben', '2026-10-01']);
    expect(t.summary).toBe('4 notes · 3 open · 1 resolved · 1 reply');
  });

  it('says which names are only what a reader of a shared copy typed', () => {
    const reader = { ...base, id: 'late', content: '@ben', author: 'Ben', readerFeedbackIds: ['f1', 'f2'],
      replies: [{ id: 'r1', author: '', content: 'Yes', createdAt: '', readerFeedbackId: 'f2' }] };
    const { rows } = BUILT_IN_REPORTS.find((r) => r.id === 'notes')!.build({ ...notesInput, notes: [reader], generalNotes: [] });
    expect(rows.map((r) => [r[3], r[4]])).toEqual([['Ben · Reader', '@ben'], ['Reader', 'Yes']]);
  });

  it('leaves resolved notes and their replies out of Open Notes', () => {
    const t = build('open-notes');
    expect(t.rows.map((r) => r[4])).toEqual(['Overlap? @Ana Ruiz', 'Darker', 'Highlight was deleted']);
    expect(t.rows.map((r) => r[0])).toEqual(['1', '2', '3']);
    expect(t.summary).toBe('3 open notes · 0 replies');
  });

  it('reports nothing for a script without notes', () => {
    expect(BUILT_IN_REPORTS.find((r) => r.id === 'notes')!.build(input).rows).toEqual([]);
  });
});


describe('Script Health production report', () => {
  const findings = [{ check: 'emptyCue' as const, position: 5, scene: 'INT. ROOM - DAY', sceneNumber: '12A', excerpt: '=unsafe' }];
  it('shows skipped dialogue scope in the report summary without inventing CSV findings', () => {
    const report = BUILT_IN_REPORTS.find(report => report.id === 'script-health')!;
    const table = report.build({ ...input, healthFindings: [], healthDialogueChecks: false });
    expect(table.summary).toContain('Dialogue checks are skipped.');
    expect(table.rows).toEqual([]);
    expect(reportToCsv(table)).not.toContain('Dialogue checks are skipped.');
    expect(scriptHealthReport([], true).summary).not.toContain('Dialogue checks are skipped.');
  });
  it('puts context in summary and scene numbers in a dedicated column without fake data rows', () => {
    const table = scriptHealthReport(findings);
    expect(table.rows).toHaveLength(1);
    expect(table.rows[0]).toEqual(['12A', 'INT. ROOM - DAY', 'This character cue is empty.', '=unsafe']);
    expect(table.summary).toContain('Findings to review: 1');
    expect(table.summary).toContain('180 characters');
    const csv = reportToCsv(table);
    expect(csv.split('\r\n')).toHaveLength(3);
    expect(csv).not.toContain('does not grade story quality');
    expect(csv).toContain("'=unsafe");
  });
  it('is available through the built-in reports with schema-aware findings', () => {
    const report = BUILT_IN_REPORTS.find(report => report.id === 'script-health')!;
    expect(report.build({ ...input, healthFindings: findings })).toEqual(scriptHealthReport(findings));
    expect(() => report.build(input)).toThrow('Open a script');
  });
  it('exports all findings, including those beyond the dialog preview cap', () => {
    expect(scriptHealthReport(Array.from({ length: 310 }, () => findings[0])).rows).toHaveLength(310);
  });

});

describe('Day Out of Days', () => {
  const dood = (shootingSchedule: ReportInput['shootingSchedule'], extra: JSONContent[] = []) => BUILT_IN_REPORTS.find((r) => r.id === 'day-out-of-days')!.build({
    doc: {
      type: 'doc',
      content: [
        el('sceneHeading', 'INT. HARBOUR - DAY', { sceneUid: 's1' }), el('character', 'MAYA'), el('dialogue', 'Hi.'),
        el('sceneHeading', 'EXT. QUAY - DAY', { sceneUid: 's2' }), el('character', 'SAM'), el('dialogue', 'Hey.'),
        el('sceneHeading', 'INT. FERRY - NIGHT', { sceneUid: 's3' }), el('character', 'MAYA'), el('dialogue', 'Bye.'), el('action', 'ELLEN watches.'),
        ...extra,
      ],
    },
    characterProfiles: [{ name: 'ELLEN' } as CharacterProfile], tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS,
    shootingSchedule,
  });

  it('heads each day with its number, name and date, numbers the cast by days worked, and refers to days the same way', () => {
    const table = dood([
      { id: 'd1', label: 'Mon', date: '2027-03-01', sceneIds: ['s1'] },
      { id: 'd2', label: '', date: '2027-03-02', sceneIds: ['s2'] },
      { id: 'd3', label: 'Mon', date: '', sceneIds: ['s3'] },
    ]);
    expect(table.columns).toEqual(['#', 'Cast', '1 · Mon · 2027-03-01', '2 · 2027-03-02', '3 · Mon', 'Work', 'Hold', 'Total', 'Start', 'Finish']);
    expect(table.rows).toEqual([
      [1, 'MAYA', 'SW', 'H', 'WF', 2, 1, 3, '1 · Mon · 2027-03-01', '3 · Mon'],
      [2, 'SAM', '', 'SWF', '', 1, 0, 1, '2 · 2027-03-02', '2 · 2027-03-02'],
      [3, 'ELLEN', '', '', 'SWF', 1, 0, 1, '3 · Mon', '3 · Mon'],
    ]);
    expect(table.summary).toMatch(/^3 cast members · 3 shoot days · SW start/);
    expect(table.repeatColumns).toBe(2);
  });

  it('says when a day has no scenes left, and why its column is all holds', () => {
    const table = dood([
      { id: 'd1', label: '', date: '', sceneIds: ['s1'] },
      { id: 'd2', label: '', date: '', sceneIds: ['deleted'] },
      { id: 'd3', label: '', date: '', sceneIds: ['s3'] },
    ]);
    expect(table.rows[0]).toEqual([1, 'MAYA', 'SW', 'H', 'WF', 2, 1, 3, '1', '3']);
    expect(table.summary).toMatch(/· 1 day with no scenes, marked H$/);
  });

  it('points to the Shooting Schedule when there are no shoot days', () => {
    const table = dood([]);
    expect(table.rows).toEqual([]);
    expect(table.summary).toBe('No shoot days yet. Plan them in Tools > Analytics > Shooting Schedule.');
  });
});
