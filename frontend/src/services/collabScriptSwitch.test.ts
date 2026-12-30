/**
 * A host moving a live session to another script (ScreenplayEditor's
 * switchCollabDocument): each room keeps its own script's notes and beats.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { startCollabSync, stopCollabSync } from './collabSync';
import { useEditorStore } from '../stores/editorStore';
import { hydrateEditorStoresFromContent } from '../utils/hydrateStores';

const note = (id: string) => ({ id, title: id, content: `about ${id}`, color: 'Yellow', createdAt: '2026-12-01T08:00:00.000Z' });
const shared = (room: Y.Doc, key: string) => JSON.parse(room.getMap<string>('metadata').get(key) ?? 'null');

afterEach(() => {
  stopCollabSync();
  hydrateEditorStoresFromContent({ _notes: [] });
});

/** What the switch does to the stores, in its order. */
function moveTo(room: Y.Doc, content: Record<string, unknown>) {
  stopCollabSync();
  hydrateEditorStoresFromContent({ _notes: [], ...content });
  startCollabSync(room, true);
}

describe('switching scripts in a live session', () => {
  it('starts the new room from the new script and leaves the old room alone', () => {
    hydrateEditorStoresFromContent({ _notes: [], _generalNotes: [note('first')] });
    const first = new Y.Doc();
    startCollabSync(first, true);

    const second = new Y.Doc();
    moveTo(second, { _generalNotes: [note('second')] });

    expect(shared(second, 'generalNotes').map((n: { id: string }) => n.id)).toEqual(['second']);
    expect(shared(first, 'generalNotes').map((n: { id: string }) => n.id)).toEqual(['first']);
  });

  it('carries nothing into a script saved without notes', () => {
    hydrateEditorStoresFromContent({ _notes: [], _generalNotes: [note('first')] });
    startCollabSync(new Y.Doc(), true);

    const second = new Y.Doc();
    moveTo(second, {});

    expect(shared(second, 'generalNotes')).toEqual([]);
    expect(useEditorStore.getState().generalNotes).toEqual([]);
  });

  it('loads the new script between the two rooms', () => {
    const source = readFileSync(new URL('../components/ScreenplayEditor.tsx', import.meta.url), 'utf8');
    const setup = source.slice(source.indexOf('const setupCollab = useCallback'), source.indexOf('// Called when host broadcasts document-switch'));
    const left = setup.indexOf('destroyCollab();\n');
    const swapped = setup.indexOf('betweenRooms?.();');
    expect(left).toBeGreaterThan(-1);
    expect(swapped).toBeGreaterThan(left);
    expect(setup.indexOf('startCollabSync(ydoc, isHost')).toBeGreaterThan(swapped);
    const change = source.slice(source.indexOf('const switchCollabDocument = useCallback'), source.indexOf('const handleJoinCollab'));
    expect(change).toContain("setupCollab(docName, hostToken, collabUserName, true, undefined, 'editor', loadNewScript)");
  });
});
