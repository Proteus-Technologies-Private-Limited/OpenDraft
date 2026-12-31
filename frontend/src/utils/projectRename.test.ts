/**
 * Renaming a character or a location in a project's saved scripts: what is
 * found, what is changed, and that everything else is left as it was.
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import {
  applyRenameChanges, characterDetailChanges, findRenameChanges, locationRenamePatch, namesInScript, renamesCharacterData, rewriteInline, remainingAfterRename, renameVersionId,
} from './projectRename';
import type { LocationEntry } from '../services/api';
import { savedReportInput } from './savedReportInput';
import { sceneSnapshots } from './sceneSnapshots';

const text = (value: string, marks?: JSONContent['marks']): JSONContent => ({ type: 'text', text: value, ...(marks ? { marks } : {}) });
const block = (type: string, ...children: Array<string | JSONContent>): JSONContent => ({
  type, content: children.map((c) => (typeof c === 'string' ? text(c) : c)),
});

const SCRIPT = (): Record<string, unknown> => ({
  type: 'doc',
  content: [
    { ...block('sceneHeading', 'INT. HARBOUR OFFICE - DAY'), attrs: { sceneDetails: { present: ['SARAH'], costumes: { SARAH: [{ costumeId: 'c1', when: '' }] } } } },
    block('action', 'Sarah', text(' waits', [{ type: 'bold' }]), '. She will not hope.'),
    block('character', 'SARAH (V.O.)'),
    block('dialogue', 'Hope is gone.'),
    block('character', 'SAM'),
    block('dialogue', 'Ask Sarah.'),
    { type: 'dualDialogue', content: [{ type: 'dualDialogueColumn', content: [block('character', "Sarah (CONT'D)"), block('dialogue', 'Fine.')] }] },
    block('sceneHeading', 'EXT. HARBOUR OFFICE - NIGHT'),
    block('action', 'The harbour office is dark. ', { type: 'unknownWidget', attrs: { keep: true } }, 'HARBOUR OFFICE stays.'),
  ],
  _characterProfiles: [{ name: 'SARAH', role: 'Lead', images: [], costumes: [] }],
  _characterRelationships: JSON.stringify([{ characterA: 'SARAH', characterB: 'SAM', label: 'sister' }]),
  _tags: [{ id: 't1', name: 'Sarah', categoryId: 'cast' }],
  _pluginData: { keep: 'me' },
});

describe('finding', () => {
  it('renames every cue of the character, keeping extensions, and offers the mentions', () => {
    const changes = findRenameChanges(SCRIPT() as JSONContent, 'character', 'sarah', 'Sam Reed');
    expect(changes.filter((c) => c.kind === 'cue').map((c) => [c.text, c.replacement])).toEqual([
      ['SARAH', 'SAM REED'], ['Sarah', 'Sam Reed'],
    ]);
    expect(changes.filter((c) => c.kind === 'mention').map((c) => [c.blockType, c.text])).toEqual([
      ['action', 'Sarah'], ['dialogue', 'Sarah'],
    ]);
  });

  it('leaves a word that is only the name in lower case', () => {
    const hope = findRenameChanges(SCRIPT() as JSONContent, 'character', 'HOPE', 'FAITH');
    expect(hope.map((c) => c.text)).toEqual(['Hope']);
  });

  it('renames the headings of a location and offers its other mentions', () => {
    const changes = findRenameChanges(SCRIPT() as JSONContent, 'location', 'Harbour Office', 'Dock Office');
    expect(changes.map((c) => [c.kind, c.blockType, c.replacement])).toEqual([
      ['heading', 'sceneHeading', 'DOCK OFFICE'],
      ['heading', 'sceneHeading', 'DOCK OFFICE'],
      ['mention', 'action', 'DOCK OFFICE'],
    ]);
  });

  it('lists the characters and locations a script names', () => {
    expect(namesInScript(SCRIPT() as JSONContent)).toEqual({ characters: ['SARAH', 'SAM'], locations: ['HARBOUR OFFICE'] });
  });
});

describe('changing', () => {
  it('changes only what was chosen, keeping marks and every node it does not know', () => {
    const before = SCRIPT();
    const snapshot = JSON.stringify(before);
    const changes = findRenameChanges(before as JSONContent, 'location', 'HARBOUR OFFICE', 'DOCK OFFICE');
    const chosen = new Set(changes.filter((c) => c.kind === 'heading').map((c) => c.id));
    const { content, changed } = applyRenameChanges(before, 'location', 'HARBOUR OFFICE', 'DOCK OFFICE', chosen);
    expect(changed).toBe(2);
    const blocks = (content as JSONContent).content!;
    expect(blocks[0].content).toEqual([text('INT. DOCK OFFICE - DAY')]);
    expect(blocks[0].attrs).toEqual((before as JSONContent).content![0].attrs);
    expect(blocks[7].content).toEqual([text('EXT. DOCK OFFICE - NIGHT')]);
    // The mention was not chosen; the unknown node rides along untouched.
    expect(blocks[8]).toEqual((before as JSONContent).content![8]);
    expect(content._pluginData).toEqual({ keep: 'me' });
    // The script passed in is never changed.
    expect(JSON.stringify(before)).toBe(snapshot);
  });

  it('renames a character’s cues, details, costumes, profile, relationships and cast tag', () => {
    const before = SCRIPT();
    const changes = findRenameChanges(before as JSONContent, 'character', 'SARAH', 'SAM REED');
    const cues = new Set(changes.filter((c) => c.kind === 'cue').map((c) => c.id));
    const { content } = applyRenameChanges(before, 'character', 'SARAH', 'SAM REED', cues);
    const blocks = (content as JSONContent).content!;
    expect(blocks[2].content).toEqual([text('SAM REED (V.O.)')]);
    expect(blocks[6].content![0].content![0].content).toEqual([text("Sam Reed (CONT'D)")]);
    expect(blocks[1]).toEqual((before as JSONContent).content![1]);
    expect(blocks[0].attrs?.sceneDetails).toEqual({ present: ['SAM REED'], costumes: { 'SAM REED': [{ costumeId: 'c1', when: '' }] }, lookId: null, setting: '' });
    expect(content._characterProfiles).toEqual([{ name: 'SAM REED', role: 'Lead', images: [], costumes: [] }]);
    expect(content._characterRelationships).toEqual([{ characterA: 'SAM REED', characterB: 'SAM', label: 'sister' }]);
    expect(content._tags).toEqual([{ id: 't1', name: 'SAM REED', categoryId: 'cast' }]);
  });

  it('leaves the character’s details under the old name where some cues are not renamed', () => {
    const before = SCRIPT();
    const changes = findRenameChanges(before as JSONContent, 'character', 'SARAH', 'SAM REED');
    const firstCue = new Set([changes.find((c) => c.kind === 'cue')!.id]);
    expect(renamesCharacterData(changes, firstCue)).toBe(false);
    const { content } = applyRenameChanges(before, 'character', 'SARAH', 'SAM REED', firstCue);
    const blocks = (content as JSONContent).content!;
    expect(blocks[2].content).toEqual([text('SAM REED (V.O.)')]);
    expect(blocks[0].attrs).toEqual((before as JSONContent).content![0].attrs);
    expect(content._characterProfiles).toEqual(before._characterProfiles);
    expect(content._tags).toEqual(before._tags);
  });

  it('carries the Story Bible’s links to the character over to the new name, keeping other plugins’ data', () => {
    const entry = { id: 'e1', name: 'The harbour', kind: 'place', description: '', links: [], characters: ['SARAH', 'SAM'] };
    const withBible = { type: 'doc', content: [block('action', 'Empty harbour.')], _pluginData: JSON.stringify({ keep: 'me', 'opendraft.storyBible': { entries: [entry] } }) };
    expect(characterDetailChanges(withBible, 'SARAH', 'SAM REED')).toBe(1);
    const { content } = applyRenameChanges(withBible, 'character', 'SARAH', 'SAM REED', new Set());
    expect(content._pluginData).toEqual({ keep: 'me', 'opendraft.storyBible': { entries: [{ ...entry, characters: ['SAM REED', 'SAM'] }] } });
    expect(characterDetailChanges(withBible, 'NOBODY', 'SOMEBODY')).toBe(0);
  });

  it('finds a script whose only trace of the character is its details, and renames them there', () => {
    const detailsOnly = { type: 'doc', content: [block('action', 'Empty harbour.')], _characterProfiles: [{ name: 'SARAH', role: '', images: [], costumes: [] }] };
    expect(findRenameChanges(detailsOnly as JSONContent, 'character', 'SARAH', 'SAM REED')).toEqual([]);
    expect(characterDetailChanges(detailsOnly, 'SARAH', 'SAM REED')).toBe(1);
    expect(applyRenameChanges(detailsOnly, 'character', 'SARAH', 'SAM REED', new Set()).content._characterProfiles)
      .toEqual([{ name: 'SAM REED', role: '', images: [], costumes: [] }]);
  });

  it('marks the new text in the revision colour when Revision Mode is on', () => {
    const before = { ...SCRIPT(), _revisionMode: true, _revisionColor: 'Blue' };
    const changes = findRenameChanges(before as JSONContent, 'location', 'HARBOUR OFFICE', 'DOCK OFFICE');
    const chosen = new Set(changes.filter((c) => c.kind === 'heading').map((c) => c.id));
    const blocks = (applyRenameChanges(before, 'location', 'HARBOUR OFFICE', 'DOCK OFFICE', chosen).content as JSONContent).content!;
    expect(blocks[0].content).toEqual([
      text('INT. '), text('DOCK OFFICE', [{ type: 'textStyle', attrs: { revision: 'Blue' } }]), text(' - DAY'),
    ]);
  });

  it('gives back the same script when nothing changes', () => {
    const before = SCRIPT();
    expect(applyRenameChanges(before, 'location', 'NOWHERE', 'SOMEWHERE', new Set()).content).toBe(before);
  });
});

describe('rewriting a block', () => {
  const nodes = [text('Hello '), text('Sar', [{ type: 'bold' }]), text('ah and '), { type: 'hardBreak' }, text('Sarah.')];

  it('keeps the marks of the text a name starts in, across a split name and a line break', () => {
    // "Hello Sar|ah and \n Sarah." — offsets count the break as one character.
    expect(rewriteInline(nodes, [{ at: 6, end: 11, replacement: 'Sam' }, { at: 17, end: 22, replacement: 'Sam' }])).toEqual([
      text('Hello '), text('Sam', [{ type: 'bold' }]), text(' and '), { type: 'hardBreak' }, text('Sam.'),
    ]);
  });

  it('drops a text node a name covers entirely, without writing the name twice', () => {
    const split = [text('Sa'), text('rah', [{ type: 'italic' }]), text(' left')];
    expect(rewriteInline(split, [{ at: 0, end: 5, replacement: 'Sam' }])).toEqual([text('Sam left')]);
  });
});

describe('the Location Database', () => {
  const entry = (id: string, name: string, aliases: string[] = []) => ({ id, name, aliases } as unknown as LocationEntry);

  it('renames the record and keeps the old name as an alias', () => {
    expect(locationRenamePatch([entry('l1', 'HARBOUR OFFICE', ['THE OFFICE'])], 'Harbour Office', 'dock office'))
      .toEqual({ id: 'l1', patch: { name: 'DOCK OFFICE', aliases: ['THE OFFICE', 'HARBOUR OFFICE'] } });
  });

  it('adds the new name to a record the old name was an alias of', () => {
    expect(locationRenamePatch([entry('l1', 'HARBOUR OFFICE', ['HARBOR OFFICE'])], 'HARBOR OFFICE', 'DOCK OFFICE'))
      .toEqual({ id: 'l1', patch: { name: 'HARBOUR OFFICE', aliases: ['HARBOR OFFICE', 'DOCK OFFICE'] } });
  });

  it('changes nothing when no record has the old name, or one already has the new', () => {
    expect(locationRenamePatch([entry('l1', 'FERRY')], 'HARBOUR OFFICE', 'DOCK OFFICE')).toBeNull();
    expect(locationRenamePatch([entry('l1', 'HARBOUR OFFICE'), entry('l2', 'DOCK OFFICE')], 'HARBOUR OFFICE', 'DOCK OFFICE')).toBeNull();
  });
});

describe('after a rename that left some scripts alone', () => {
  const script = (id: string, text: string) => ({ meta: { id }, content: { type: 'doc', content: [{ type: 'action', content: [{ type: 'text', text }] }] } as Record<string, unknown> });

  it('drops the renamed scripts and shows a changed one as it is now, its choices afresh', () => {
    const scripts = [script('a', 'SARAH'), script('b', 'SARAH waits.'), script('c', 'SARAH runs.')];
    const ticks = new Map([['a|0:0', false], ['b|0:0', true], ['c|0:0', true]]);
    const now = script('b', 'Later, SARAH waits.').content;
    const left = remainingAfterRename(scripts, ticks, new Set(['a']), new Map([['b', now]]));
    expect(left.scripts.map((s) => s.meta.id)).toEqual(['b', 'c']);
    expect(left.scripts[0].content).toBe(now);
    // The open script, left alone, keeps the writer's choices.
    expect(left.scripts[1]).toBe(scripts[2]);
    expect([...left.ticks]).toEqual([['c|0:0', true]]);
  });
});

describe('renameVersionId', () => {
  it('names the same rename the same way however it is typed, and a different rename differently', () => {
    expect(renameVersionId('character', 'Sarah', 'Sam Reed')).toBe(renameVersionId('character', 'SARAH', 'SAM REED'));
    expect(renameVersionId('location', 'harbour office', 'Dock Office')).toBe(renameVersionId('location', 'HARBOUR OFFICE', 'DOCK OFFICE'));
    expect(renameVersionId('character', 'SARAH', 'SAM')).not.toBe(renameVersionId('character', 'SARAH', 'SAM REED'));
    expect(renameVersionId('character', 'TOM', 'SAM REED')).not.toBe(renameVersionId('character', 'SARAH', 'SAM REED'));
    expect(renameVersionId('character', 'DOCKS', 'PIER')).not.toBe(renameVersionId('location', 'DOCKS', 'PIER'));
  });
});

describe('the schedule\'s record of a renamed script', () => {
  it('shows no change for the rename itself', () => {
    const scenes = (content: Record<string, unknown>) => sceneSnapshots(savedReportInput(content));
    const content = { ...SCRIPT(), _scheduleBaseline: { takenAt: 'T0', scenes: scenes(SCRIPT()) } };
    const all = new Set(findRenameChanges(content as JSONContent, 'character', 'SARAH', 'Nadia').map((c) => c.id));
    const { content: renamed } = applyRenameChanges(content, 'character', 'SARAH', 'Nadia', all);
    expect(scenes(renamed)).not.toEqual(scenes(content));
    expect(renamed._scheduleBaseline).toEqual({ takenAt: 'T0', scenes: scenes(renamed) });
  });
});
