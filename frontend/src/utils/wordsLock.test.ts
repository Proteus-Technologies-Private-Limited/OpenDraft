import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { EditorState } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import { insertAtCursor } from '../components/insertAtCursor';
import { insertMacro } from '../components/macroActions';
import { showToast } from '../components/Toast';
import { startCollabSync, stopCollabSync } from '../services/collabSync';
import { useEditorStore } from '../stores/editorStore';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { block, doc, testSchema } from '../test/screenplaySchema';
import { exportedContent } from './exportPrivacy';
import { insertFountainText } from './pasteFountain';
import { pluginDataFdxLines, pluginDataFountainBlock, WORDS_LOCK_KEY } from './pluginData';
import { refusedByWordsLock, sayWordsLocked, setWordsLocked, useWordsLockStore, wordsLocked } from './wordsLock';

vi.mock('../components/Toast', async (original) => ({ ...await original<object>(), showToast: vi.fn() }));
const said = vi.mocked(showToast);

beforeEach(() => {
  usePluginDataStore.getState().setAll({});
  useWordsLockStore.setState({ guest: false });
  useEditorStore.setState({ collabSelfName: 'Ana' });
  said.mockClear();
});

describe('locking the words', () => {
  it('stops a command before it starts, and offers to unlock', () => {
    expect(refusedByWordsLock()).toBe(false);
    expect(said).not.toHaveBeenCalled();
    setWordsLocked(true);
    expect(refusedByWordsLock()).toBe(true);
    expect(refusedByWordsLock()).toBe(true);
    expect(said).toHaveBeenCalledTimes(2);
    expect(said.mock.calls[0][0]).toContain('locked for study');
    // Typing on doesn't repeat it.
    sayWordsLocked();
    expect(said).toHaveBeenCalledTimes(2);
    said.mock.calls[0][2]!.run();
    expect(wordsLocked()).toBe(false);
  });

  it('is only the host’s to change in a live session, and says so to a guest', () => {
    setWordsLocked(true);
    useWordsLockStore.setState({ guest: true });
    setWordsLocked(false);
    expect(wordsLocked()).toBe(true);
    refusedByWordsLock();
    expect(said).toHaveBeenLastCalledWith('The host has locked the words.', 'info');
  });

  it('stops text, macros and Fountain from going in', () => {
    const editor = {
      isDestroyed: false, isEditable: true,
      state: EditorState.create({ doc: testSchema.nodeFromJSON(doc(block('action', 'Marble.'))) }),
      view: { dispatch: vi.fn() }, chain: vi.fn(),
    };
    setWordsLocked(true);
    expect(insertAtCursor(editor as unknown as Editor, 'x')).toBe(false);
    expect(insertMacro(editor as unknown as Editor, { id: 'm', name: 'M', text: 'x' } as never)).toBe(false);
    expect(insertFountainText(editor as unknown as Editor, 'INT. BANK - DAY\n\nMarble.')).toBe('refused');
    expect(editor.view.dispatch).not.toHaveBeenCalled();
    expect(editor.chain).not.toHaveBeenCalled();
  });

  it('stays out of exported files, which keep the rest', () => {
    const data = { [WORDS_LOCK_KEY]: { by: 'Ana' }, 'opendraft.scriptStudy': { themes: 'Greed' } };
    expect(pluginDataFdxLines(data).join('')).not.toContain(WORDS_LOCK_KEY);
    expect(pluginDataFdxLines(data).join('')).toContain('Greed');
    expect(pluginDataFdxLines({ [WORDS_LOCK_KEY]: {} })).toEqual([]);
    expect(pluginDataFountainBlock(data)).not.toContain(WORDS_LOCK_KEY);
    expect(pluginDataFountainBlock({ [WORDS_LOCK_KEY]: {} })).toBe('');
    for (const saved of [data, JSON.stringify(data)]) {
      expect(exportedContent({ type: 'doc', _pluginData: saved })).toEqual({ type: 'doc', _pluginData: { 'opendraft.scriptStudy': { themes: 'Greed' } } });
    }
    expect(exportedContent({ type: 'doc', _pluginData: { [WORDS_LOCK_KEY]: {} } })).toEqual({ type: 'doc' });
  });
});

describe('the lock in a live session', () => {
  const send = (from: Y.Doc, to: Y.Doc) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)), 'remote');

  it('reaches a guest, who is told when it changes and when joining', () => {
    const host = new Y.Doc();
    const guest = new Y.Doc();
    host.getMap('pluginData').set('other', '{}');
    send(host, guest);
    startCollabSync(guest, false);
    expect(said).not.toHaveBeenCalled();

    host.getMap('pluginData').set(WORDS_LOCK_KEY, JSON.stringify({ by: 'Ana' }));
    send(host, guest);
    expect(wordsLocked()).toBe(true);
    expect(said).toHaveBeenLastCalledWith('Ana locked the words.', 'info');

    host.getMap('pluginData').set('other', '{"a":1}');
    send(host, guest);
    expect(said).toHaveBeenCalledTimes(1);
    // The connection coming back is not news.
    startCollabSync(guest, false);
    expect(said).toHaveBeenCalledTimes(1);

    host.getMap('pluginData').delete(WORDS_LOCK_KEY);
    send(host, guest);
    expect(wordsLocked()).toBe(false);
    expect(said).toHaveBeenLastCalledWith('The host unlocked the words.', 'info');

    stopCollabSync();
    host.getMap('pluginData').set(WORDS_LOCK_KEY, '{}');
    send(host, guest);
    startCollabSync(guest, false);
    expect(said).toHaveBeenLastCalledWith('The host has locked the words.', 'info');
    stopCollabSync();
  });
});
