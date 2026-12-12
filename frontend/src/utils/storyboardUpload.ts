/**
 * Adding a picture to a scene heading's or shot's storyboard frames, for the
 * Storyboard dialog and the Scene Details panel alike.
 */
import type { Editor } from '@tiptap/react';
import { useSuggestModeStore } from '../stores/suggestModeStore';
import { api } from '../services/api';
import { pickImageFile } from './avFrame';
import { buildImageAttrs } from './insertImage';
import { followPosition, writeStoryboard, type StoryboardFrame } from './storyboard';
import { uuid } from './uuid';
import { t } from '../i18n';

/** Whether the script takes an edit now: open, not read-only, not suggesting changes. */
export function canEditScript(editor: Editor | null | undefined): editor is Editor {
  return !!editor && !editor.isDestroyed && editor.isEditable && !useSuggestModeStore.getState().suggesting;
}

/**
 * Pick a picture and add it as the last frame of the scene heading or shot at
 * `pos`. The writer can keep editing while it is stored: the frame follows its
 * element. `stillWanted` is asked again before anything is stored and before
 * the frame is written. A picture stored but never framed is deleted again.
 * Resolves true when a frame was added; throws with a message fit to show.
 */
export async function addStoryboardFrame(editor: Editor, pos: number, stillWanted: () => boolean): Promise<boolean> {
  const target = followPosition(editor, pos);
  let unused: { projectId: string; assetId: string } | null = null;
  const wanted = () => stillWanted() && canEditScript(editor);
  try {
    const file = await pickImageFile();
    if (!file) return false;
    if (!file.type.startsWith('image/')) throw new Error(t('messages:avFrame.notImage'));
    if (!wanted()) return false;
    if (target.current() === null) throw new Error(t('tools:storyboard.targetGone'));
    const image = await buildImageAttrs(file, ['storyboard']);
    if (!image.assetId || !image.projectId) throw new Error(t('tools:storyboard.notStored'));
    unused = { projectId: image.projectId, assetId: image.assetId };
    const at = target.current();
    if (!wanted()) return false;
    if (at === null) throw new Error(t('tools:storyboard.targetGone'));
    const frame: StoryboardFrame = { id: uuid(), assetId: image.assetId, projectId: image.projectId, filename: image.filename, caption: '' };
    writeStoryboard(editor, at, (frames) => [...frames, frame]);
    unused = null;
    return true;
  } finally {
    target.stop();
    if (unused) {
      const { projectId, assetId } = unused;
      api.deleteAsset(projectId, assetId).catch((err) => console.warn('[storyboard] could not remove the unused picture', err));
    }
  }
}
