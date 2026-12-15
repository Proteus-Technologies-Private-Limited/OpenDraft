import { describe, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/react';
import { applyScriptFormat } from './applyScriptFormat';
import { DEFAULT_PAGE_LAYOUT, useEditorStore } from '../stores/editorStore';
import { SHORT_STORY_ID } from '../stores/templates/manuscriptTemplate';

describe('applyScriptFormat', () => {
  it("starts a Short Story on the format's running head", () => {
    useEditorStore.getState().setPageLayout({ ...DEFAULT_PAGE_LAYOUT });
    const editor = { isDestroyed: false, commands: { setContent: vi.fn() } } as unknown as Editor;
    applyScriptFormat(editor, SHORT_STORY_ID);
    expect(useEditorStore.getState().pageLayout.headerContent?.right).toBe('Surname / {title} / {page}');
  });
});
