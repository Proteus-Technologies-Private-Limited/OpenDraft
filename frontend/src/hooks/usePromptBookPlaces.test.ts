import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Editor, JSONContent } from '@tiptap/react';
import { useEditorStore } from '../stores/editorStore';
import { EMPTY_BOOK, placeAt, promptScript } from '../utils/promptBook';
import { followPromptBookPlaces } from './usePromptBookPlaces';

const block = (text: string): JSONContent => ({ type: 'action', content: [{ type: 'text', text }] });
let content: JSONContent[];
let listeners: Array<() => void>;
const editor = {
  isDestroyed: false,
  getJSON: () => ({ type: 'doc', content }),
  on: (_: string, fn: () => void) => { listeners.push(fn); },
  off: (_: string, fn: () => void) => { listeners = listeners.filter((l) => l !== fn); },
} as unknown as Editor;

beforeEach(() => {
  vi.useFakeTimers();
  listeners = [];
  content = [block('One.'), block('Two.'), block('Three.')];
  useEditorStore.getState().setPromptBook({ ...EMPTY_BOOK, moves: [{ id: 'm', text: 'X', at: placeAt(promptScript({ type: 'doc', content }), 1, 0) }] });
});
afterEach(() => { vi.useRealTimers(); useEditorStore.getState().setPromptBook(null); });

const typed = () => { listeners.forEach((l) => l()); vi.runAllTimers(); };
const index = () => useEditorStore.getState().promptBook!.moves[0].at.line.index;

it('keeps places as the script reads once typing pauses', () => {
  const stop = followPromptBookPlaces(editor, { current: false });
  content = [block('New.'), ...content];
  typed();
  expect(index()).toBe(2);
  stop();
  expect(listeners).toHaveLength(0);
});

it('leaves them alone while another script is opening', () => {
  content = [block('New.'), ...content];
  followPromptBookPlaces(editor, { current: true });
  typed();
  expect(index()).toBe(1);
});
