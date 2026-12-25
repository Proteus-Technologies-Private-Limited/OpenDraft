/** Notes from readers of a shared copy, as the Script Notes panel and the printed pages show them. */
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NoteContentDisplay } from './ScriptNotes';
import NoteThread from './NoteThread';
import { noteBlocks } from '../utils/noteContent';
import type { NoteReply } from '../utils/noteThreads';

const LINKS = 'https://example.com/pixel.png\nhttps://youtu.be/abc123\nhttps://example.com/a.mp4\nSee https://example.com';
const asset = { id: 'a1', filename: 'a1.png', original_name: 'map.png', mime_type: 'image/png', size_bytes: 1, tags: [], created_at: '' };
const content = (plain: boolean) => renderToStaticMarkup(createElement(NoteContentDisplay, {
  content: `${LINKS}\n@map.png @Jane_Doe`, assets: [asset], projectId: 'p1', people: ['Jane Doe'], plain,
}));
const thread = (reply: Partial<NoteReply>) => renderToStaticMarkup(createElement(NoteThread, {
  note: { replies: [{ id: 'r1', author: 'Jane Doe', content: LINKS, createdAt: '', ...reply }] },
  me: 'Jane Doe', people: [], assets: [], onUpdate: () => {}, formatDate: (d: string) => d,
  renderContent: (text: string, plain: boolean) => createElement(NoteContentDisplay, { content: text, assets: [], projectId: null, plain }),
}));

describe("a reader's note", () => {
  it('loads and links nothing, where the same text from the writer does', () => {
    expect(content(false)).toMatch(/<img|<iframe|<video/);
    expect(content(true)).not.toMatch(/<(?!\/?div)/);
    expect(content(true)).toContain('https://example.com/pixel.png');
  });

  it("is marked in a reply, and is not the writer's to edit under their own name", () => {
    const mine = thread({});
    expect(mine).toContain('<img');
    expect(mine).not.toContain('note-reader-badge');
    expect(mine).toContain('Edit');
    const readers = thread({ readerFeedbackId: 'f1' });
    expect(readers).toContain('>Reader</span>');
    expect(readers).not.toMatch(/<img|<iframe|<video|<a /);
    expect(readers).not.toContain('Edit');
    expect(readers).toContain('Delete');
  });

  it('prints as text', () => {
    const ctx = { assets: [asset], assetUrl: () => 'u' };
    expect(noteBlocks({ content: LINKS }, ctx).map((b) => b.kind)).toEqual(['image', 'video', 'video', 'line']);
    expect(noteBlocks({ content: LINKS, readerFeedbackIds: ['f1'] }, ctx).map((b) => b.kind)).toEqual(['line', 'line', 'line', 'line']);
  });
});
