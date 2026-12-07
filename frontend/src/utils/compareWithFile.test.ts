/**
 * Compare with File: a draft from someone else, in any format Import reads,
 * set against the open script without touching it.
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { compareWithFile } from './compareWithFile';
import { computeScriptDiff } from './scriptDiff';
import { exportFountain } from './fountainExporter';
import { useEditorStore } from '../stores/editorStore';
import { SUGGEST_INSERT } from '../editor/suggestions';
import { usePluginDataStore } from '../stores/pluginDataStore';

const T = (type: string, text: string, marks?: JSONContent['marks']): JSONContent => ({
  type, content: [{ type: 'text', text, ...(marks ? { marks } : {}) }],
});
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });

const MINE = doc(
  T('sceneHeading', 'INT. HARBOUR OFFICE - DAY'),
  T('action', 'Maya waits by the window.'),
  T('character', 'MAYA'),
  T('dialogue', 'Where is he?'),
);

describe('comparing with a file', () => {
  it('shows what the file adds, cuts and rewrites against the open script', async () => {
    const theirs = exportFountain(doc(
      T('sceneHeading', 'INT. HARBOUR OFFICE - DAY'),
      T('action', 'Maya paces by the window.'),
      T('character', 'MAYA'),
      T('dialogue', 'Where is he?'),
      T('character', 'SAM'),
      T('dialogue', 'Gone.'),
    ));
    const comparison = await compareWithFile('Pilot - notes.fountain', theirs, MINE);
    expect(comparison.name).toBe('Pilot - notes.fountain');
    const { blocks } = computeScriptDiff(comparison.mine, comparison.theirs);
    const changed = blocks.filter((b) => b.type !== 'unchanged').map((b) => [b.type, b.oldText, b.newText]);
    expect(changed).toEqual([
      ['modified', 'Maya waits by the window.', 'Maya paces by the window.'],
      ['added', null, 'SAM'],
      ['added', null, 'Gone.'],
    ]);
  });

  it('leaves the title pages out, so one the script lacks is not shown as added', async () => {
    const { mine, theirs } = await compareWithFile('Pilot.fountain', 'Title: Pilot\nAuthor: Sam Reed\n\nINT. HARBOUR OFFICE - DAY\n\nMaya waits by the window.\n', MINE);
    expect(theirs.content!.some((n) => n.type === 'titlePage')).toBe(false);
    expect(computeScriptDiff(mine, theirs).blocks.filter((b) => b.type === 'added')).toEqual([]);
  });

  it('leaves the open script and its settings alone', async () => {
    // What an import resets (resetStoresForImport): a comparison must leave it all as it was.
    const note = { id: 'n1', content: 'Keep me', createdAt: '' };
    const beat = { id: 'b1', title: 'Act one turn' };
    useEditorStore.setState({ documentTitle: 'Pilot', notes: [note] as never, beats: [beat] as never, shootingSchedule: [{ id: 'd1', label: 'Mon', date: '', sceneIds: [] }] });
    usePluginDataStore.getState().setAll({ keep: { a: 1 } });
    const before = JSON.stringify(useEditorStore.getState().pageLayout);
    await compareWithFile('Other.fountain', 'Title: Other\n\nEXT. FERRY - NIGHT\n\nFog.\n', MINE);
    const after = useEditorStore.getState();
    expect(after.documentTitle).toBe('Pilot');
    expect(after.notes).toEqual([note]);
    expect(after.beats).toEqual([beat]);
    expect(after.shootingSchedule).toHaveLength(1);
    expect(usePluginDataStore.getState().data).toEqual({ keep: { a: 1 } });
    expect(JSON.stringify(after.pageLayout)).toBe(before);
  });


  it('compares the script as it prints, without pending suggestions', async () => {
    const suggested = doc(
      T('sceneHeading', 'INT. HARBOUR OFFICE - DAY'),
      { type: 'action', content: [{ type: 'text', text: 'Maya waits.' }, { type: 'text', text: ' Suggested.', marks: [{ type: SUGGEST_INSERT, attrs: { author: 'x' } }] }] },
    );
    const { mine } = await compareWithFile('Same.fountain', exportFountain(doc(T('sceneHeading', 'INT. HARBOUR OFFICE - DAY'), T('action', 'Maya waits.'))), suggested);
    expect(JSON.stringify(mine)).not.toContain('Suggested');
  });
});
