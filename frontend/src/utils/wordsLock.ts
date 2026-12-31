/**
 * The lock on a script's words while it is studied (Tools → Study & Practice →
 * Script Study…): who may set it, and what is said about it.
 *
 * It is kept in the script's document data under a key of its own, so saving
 * the study never writes over it. StudyLock (editor/extensions) refuses the
 * edits; a command that also changes something outside the script, or says it
 * worked, asks `refusedByWordsLock()` first.
 *
 * In a live session it holds for everyone, and only the host sets it.
 */
import { create } from 'zustand';
import { showToast } from '../components/Toast';
import { t } from '../i18n';
import { pluginRegistry } from '../plugins/registry';
import { currentNoteAuthor } from '../stores/editorStore';
import { usePluginDataStore, type PluginDocumentData } from '../stores/pluginDataStore';
import { WORDS_LOCK_KEY } from './pluginData';

/** Whether this window is a guest in someone else's live session. */
export const useWordsLockStore = create<{ guest: boolean }>(() => ({ guest: false }));

export const hasWordsLock = (data: PluginDocumentData): boolean => !!data[WORDS_LOCK_KEY];

/** Whether the open script's words can't be changed. */
export const wordsLocked = (): boolean => hasWordsLock(usePluginDataStore.getState().data);

export function useWordsLocked(): boolean {
  return usePluginDataStore((s) => hasWordsLock(s.data));
}

export function setWordsLocked(on: boolean): void {
  if (useWordsLockStore.getState().guest) return;
  const by = currentNoteAuthor();
  pluginRegistry.setDocumentData(WORDS_LOCK_KEY, on ? (by ? { by } : {}) : undefined);
}

function say(): void {
  // The button is on the message itself: Focus Mode hides the status bar.
  if (useWordsLockStore.getState().guest) showToast(t('editor:wordsLock.byHost'), 'info');
  else showToast(t('editor:wordsLock.locked'), 'info', { label: t('editor:wordsLock.unlock'), run: () => setWordsLocked(false) });
}

let saidAt = 0;
/** Said once in a while, not on every keystroke. */
export function sayWordsLocked(): void {
  const now = Date.now();
  if (now - saidAt < 8000) return;
  saidAt = now;
  say();
}

/** For a command, before it changes anything: true, having said why, when the words are locked. */
export function refusedByWordsLock(): boolean {
  if (!wordsLocked()) return false;
  saidAt = Date.now();
  say();
  return true;
}

/** Tell a guest that the host has locked or unlocked the words. */
export function announceWordsLock(data: PluginDocumentData): void {
  if (!hasWordsLock(data)) {
    showToast(t('editor:wordsLock.unlocked'), 'info');
    return;
  }
  const by = (data[WORDS_LOCK_KEY] as { by?: unknown }).by;
  const name = typeof by === 'string' ? by.trim() : '';
  showToast(name ? t('editor:wordsLock.lockedBy', { name }) : t('editor:wordsLock.byHost'), 'info');
}
