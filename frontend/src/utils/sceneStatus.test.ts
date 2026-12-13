import { describe, it, expect, beforeEach } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import { block, doc } from '../test/screenplaySchema';
import {
  DEFAULT_SCENE_FIELD_SETUP, activeSceneFieldSetup, cleanOptions, moveItem, newSceneStatus, normalizeSceneFieldSetup,
  sceneFieldName, sceneStatusName, statusById, characterFieldIds, copyOfDefaults, sceneFieldsInUse,
} from './sceneStatus';
import {
  EMPTY_SCENE_DETAILS, readSceneDetails, sceneDetailsAttr, sceneStatusFields, withSceneField, withSceneStatus,
  renameCharacterInDetails, renamedCharacterAttr, sceneFieldValue,
} from './sceneDetails';
import { sceneStatusReport } from './sceneStatusReport';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { useEditorStore } from '../stores/editorStore';
import { hydrateEditorStoresFromContent } from './hydrateStores';
import { SAVE_METADATA_KEYS, buildSaveContent } from './saveContent';
import { PLOTLINE_COLORS } from './plotlines';

const heading = (text: string, attrs: Record<string, unknown> = {}): JSONContent => ({ ...block('sceneHeading', text), attrs });

describe('scene status setup', () => {
  it('reads as the defaults until the script has its own', () => {
    expect(activeSceneFieldSetup(null)).toBe(DEFAULT_SCENE_FIELD_SETUP);
    expect(DEFAULT_SCENE_FIELD_SETUP.statuses.map((s) => sceneStatusName(s))).toEqual(['Outline', 'First Draft', 'Revised', 'Locked']);
    expect(sceneFieldName(DEFAULT_SCENE_FIELD_SETUP.fields[0])).toBe('POV');
  });

  it('keeps a renamed default under its own name, and gives a new status no name of a default', () => {
    expect(sceneStatusName({ id: 'outline', name: 'Beat sheet', color: '#000000' })).toBe('Beat sheet');
    expect(sceneStatusName({ id: 'x', name: '', color: '#000000' })).toBe('');
  });

  it('reads a setup from a file, dropping anything malformed or repeated', () => {
    expect(normalizeSceneFieldSetup(JSON.stringify({
      statuses: [
        { id: 'a', name: '  Draft  2 ', color: '#ff0000' },
        { id: 'a', name: 'dupe', color: '#00ff00' },
        { id: '', name: 'no id' },
        { id: 'b', name: 3, color: 'red' },
      ],
      fields: [
        { id: 'a', name: 'Mood', type: 'choice', options: ['Tense', ' tense', 'Tense', '', 4, 'Calm'] },
        { id: 'pov', name: '', type: 'nonsense' },
      ],
    }))).toEqual({
      statuses: [
        { id: 'a', name: 'Draft 2', color: '#ff0000' },
        { id: 'b', name: '', color: PLOTLINE_COLORS[1] },
      ],
      fields: [
        { id: 'a', name: 'Mood', type: 'choice', options: ['Tense', 'tense', 'Calm'] },
        { id: 'pov', name: '', type: 'text', options: [] },
      ],
    });
    expect(normalizeSceneFieldSetup('nope')).toBeNull();
    expect(normalizeSceneFieldSetup(null)).toBeNull();
    expect(normalizeSceneFieldSetup({})).toEqual({ statuses: [], fields: [] });
  });

  it('finds a status by id, and none for one deleted since', () => {
    expect(statusById(DEFAULT_SCENE_FIELD_SETUP, 'revised')?.id).toBe('revised');
    expect(statusById(DEFAULT_SCENE_FIELD_SETUP, 'gone')).toBeNull();
    expect(statusById(DEFAULT_SCENE_FIELD_SETUP, undefined)).toBeNull();
  });

  it('gives a new status a colour no other uses, and moves items within bounds', () => {
    const s = newSceneStatus([{ id: 'a', name: '', color: PLOTLINE_COLORS[0] }], 'Polish');
    expect(s.color).toBe(PLOTLINE_COLORS[1]);
    expect(s.name).toBe('Polish');
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    const list = [1, 2];
    expect(moveItem(list, 0, -1)).toBe(list);
    expect(cleanOptions(['a ', 'a', ''])).toEqual(['a']);
  });
});

describe('a scene\'s status and fields', () => {
  it('are kept in the scene details, and cleared to nothing', () => {
    let d = withSceneStatus(EMPTY_SCENE_DETAILS, 'revised');
    d = withSceneField(d, 'pov', ' MAYA\n');
    expect(d.status).toBe('revised');
    expect(d.fields).toEqual({ pov: 'MAYA' });
    expect(withSceneStatus(d, 'revised')).toBe(d);
    expect(sceneStatusFields({ sceneDetails: d })).toEqual({ status: 'revised', fields: { pov: 'MAYA' } });

    d = withSceneField(withSceneStatus(d, ''), 'pov', '');
    expect(sceneDetailsAttr(d)).toBeNull();
    expect(sceneStatusFields({ sceneDetails: null })).toEqual({});
  });

  it('survive a file or a paste, without unsafe keys or empty values', () => {
    const read = readSceneDetails('{"status":"locked","fields":{"pov":"ANNA","mood":"","__proto__":"x","n":4}}');
    expect(read.status).toBe('locked');
    expect(read.fields).toEqual({ pov: 'ANNA' });
    expect(withSceneField(read, '__proto__', 'x')).toBe(read);
  });
});

describe('the Scene Status report', () => {
  it('lists every scene with its status and fields, and counts each status', () => {
    const table = sceneStatusReport({
      doc: doc(
        heading('INT. KITCHEN - NIGHT', { sceneNumber: '1', sceneDetails: { status: 'revised', fields: { pov: 'MAYA' } } }),
        block('action', 'Maya waits.'),
        heading('EXT. ROOF - DAY', { sceneNumber: '2', sceneDetails: { status: 'gone' } }),
        block('action', 'Wind.'),
        heading('INT. HALL - DAY', { sceneNumber: '3', sceneDetails: { status: 'revised' } }),
      ),
      characterProfiles: [],
      tags: [],
      tagCategories: [],
      timing: DEFAULT_TIMING_OPTIONS,
      sceneFieldSetup: null,
    });
    expect(table.columns).toEqual(['Scene', 'Heading', 'Status', 'POV', 'Length']);
    expect(table.rows.map((r) => r.slice(0, 4))).toEqual([
      ['1', 'INT. KITCHEN - NIGHT', 'Revised', 'MAYA'],
      ['2', 'EXT. ROOF - DAY', '', ''],
      ['3', 'INT. HALL - DAY', 'Revised', ''],
    ]);
    expect(table.summary).toBe('3 scenes · Revised: 2 · No status: 1');
  });
});

describe('saving the setup', () => {
  beforeEach(() => useEditorStore.getState().setSceneFieldSetup(null));

  it('is left out of a script that never changed it, and restored from one that did', () => {
    expect(SAVE_METADATA_KEYS).toContain('_sceneFields');
    const editor = { isDestroyed: false, getJSON: () => doc(block('action', 'x')) } as unknown as Parameters<typeof buildSaveContent>[0];
    expect(buildSaveContent(editor)).not.toHaveProperty('_sceneFields');

    const saved = { statuses: [{ id: 'a', name: 'Idea', color: '#123456' }], fields: [] };
    hydrateEditorStoresFromContent({ _sceneFields: JSON.stringify(saved) });
    expect(useEditorStore.getState().sceneFieldSetup).toEqual(saved);
    expect(buildSaveContent(editor)?._sceneFields).toEqual(saved);

    hydrateEditorStoresFromContent({ _notes: [] });
    expect(useEditorStore.getState().sceneFieldSetup).toBeNull();
  });
});

describe('review fixes', () => {
  it('refuses field and status ids that mean the prototype', () => {
    const setup = normalizeSceneFieldSetup({
      statuses: [{ id: '__proto__', name: 'x' }, { id: 'ok', name: 'Fine' }],
      fields: [{ id: 'constructor', name: 'c' }, { id: '__proto__', name: 'p' }, { id: 'mood', name: 'Mood' }],
    });
    expect(setup?.statuses.map((s) => s.id)).toEqual(['ok']);
    expect(setup?.fields.map((f) => f.id)).toEqual(['mood']);
  });

  it('never reads a value off Object.prototype', () => {
    expect(sceneFieldValue({}, '__proto__')).toBe('');
    expect(sceneFieldValue({}, 'constructor')).toBe('');
    expect(sceneFieldValue({ mood: 'Tense' }, 'mood')).toBe('Tense');
  });

  it('renames a character in character fields only', () => {
    const d = withSceneField(withSceneField(EMPTY_SCENE_DETAILS, 'pov', 'JOHN'), 'note', 'JOHN');
    const next = renameCharacterInDetails(d, 'JOHN', 'JACK', characterFieldIds(null));
    expect(next.fields).toEqual({ pov: 'JACK', note: 'JOHN' });
  });

  it('renames character fields across a project', () => {
    const heading = { type: 'sceneHeading', attrs: { sceneDetails: sceneDetailsAttr(withSceneField(EMPTY_SCENE_DETAILS, 'pov', 'JOHN')) } };
    const update = renamedCharacterAttr('sceneHeading', heading.attrs, 'JOHN', 'JACK', characterFieldIds(normalizeSceneFieldSetup(null)));
    expect(readSceneDetails(update?.value).fields).toEqual({ pov: 'JACK' });
  });

  it('shows statuses only once a script uses them', () => {
    expect(sceneFieldsInUse(null, [{}, {}])).toBe(false);
    expect(sceneFieldsInUse(null, [{}, { status: 'outline' }])).toBe(true);
    expect(sceneFieldsInUse(null, [{ fields: { pov: 'A' } }])).toBe(true);
    expect(sceneFieldsInUse(copyOfDefaults(), [])).toBe(true);
  });
});
