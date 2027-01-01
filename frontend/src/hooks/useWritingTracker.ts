/**
 * Feeds the writing-goals tracker (stores/writingGoalsStore) from the editor,
 * runs the sprint clock, and enforces a sprint's no-backspace rule.
 */
import { useEffect, useRef } from 'react';
import type { Editor } from '@tiptap/react';
import type { Transaction } from '@tiptap/pm/state';
import { useEditorStore } from '../stores/editorStore';
import { useWritingGoalsStore } from '../stores/writingGoalsStore';
import { countWords } from '../utils/writingGoals';
import { playChime } from '../utils/uiSound';
import { announce, showToast } from '../components/Toast';
import { t as translate } from '../i18n';

/** How long after the last edit the script is counted. */
const IDLE_MS = 3000;

/** Epoch ms of the first and the last edit. */
interface Typed { from: number; to: number }

/** A change that arrived from a collaborator (y-prosemirror marks those). */
function isRemote(tr: Transaction): boolean {
  const meta = tr.getMeta('y-sync$') as { isChangeOrigin?: boolean; isUndoRedoOperation?: boolean } | undefined;
  return !!meta?.isChangeOrigin && !meta.isUndoRedoOperation;
}

export function useWritingTracker(editor: Editor | null, scriptKey: string, enabled: boolean): void {
  // Set when a collaborator changed the script since the last count.
  const remoteSeen = useRef(false);
  // When the writer's first and last edits since the last count were made. The
  // count itself can come much later: its timer waits while the computer sleeps.
  const typed = useRef<Typed | null>(null);

  // Count what was written: a while after typing stops, compare the script's
  // totals with the last ones seen.
  useEffect(() => {
    if (!editor || !enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const count = () => countScript(editor, scriptKey, remoteSeen, typed);
    const onUpdate = ({ transaction }: { transaction: Transaction }) => {
      if (isRemote(transaction)) remoteSeen.current = true;
      else typed.current = { from: typed.current?.from ?? Date.now(), to: Date.now() };
      clearTimeout(timer);
      timer = setTimeout(count, IDLE_MS);
    };
    typed.current = null;
    // The baseline for this script, once it has loaded.
    timer = setTimeout(count, IDLE_MS);
    editor.on('update', onUpdate);
    return () => {
      clearTimeout(timer);
      editor.off('update', onUpdate);
    };
  }, [editor, scriptKey, enabled]);

  // End a sprint, or the break after it, when its time is up, wherever the writer is.
  const sprint = useWritingGoalsStore((s) => s.sprint);
  useEffect(() => {
    if (!sprint) return;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      // Count the last few seconds before closing the sprint.
      if (editor) countScript(editor, scriptKey, remoteSeen, typed);
      const store = useWritingGoalsStore.getState();
      const done = store.sprint;
      if (!done) return;
      const next = store.advanceSprint();
      if (store.sprintSettings.sound) playChime();
      if (!next) showToast(translate('messages:sprint.finished', { count: done.words }), 'success');
      else if (next.rounds?.onBreak) showToast(translate('messages:sprint.breakTime', { round: done.rounds?.round, rounds: next.rounds.of }), 'success');
      else showToast(translate('messages:sprint.nextRound', { round: next.rounds?.round, rounds: next.rounds?.of }), 'info');
    };
    // A paused sprint keeps its time; Resume re-arms the clock.
    if (sprint.pausedAt !== undefined) return;
    const left = sprint.endsAt - Date.now();
    const t = setTimeout(finish, Math.max(0, left));
    // A minute's warning, said to a screen reader too, so there is time to extend it.
    const warn = left > 90_000 && !sprint.rounds?.onBreak
      ? setTimeout(() => announce(translate('a11y:timing.sprintMinuteLeft')), left - 60_000)
      : undefined;
    // A timer doesn't run while the computer sleeps, so check the clock again
    // on waking. A window that stayed visible through sleep only gets focus.
    const onWake = () => {
      if (document.visibilityState === 'visible' && Date.now() >= sprint.endsAt) finish();
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    return () => {
      clearTimeout(t);
      if (warn) clearTimeout(warn);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    };
    // Re-armed only when a sprint starts, pauses, resumes or is extended, not as its word count grows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sprint?.endsAt, sprint?.pausedAt, editor, scriptKey]);

  // No-backspace sprints: deleting does nothing until the sprint ends, except on a break.
  const noBackspace = !!sprint?.noBackspace && !sprint.rounds?.onBreak;
  useEffect(() => {
    if (!editor || !noBackspace) return;
    const dom = editor.view.dom;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    // Touch keyboards delete through beforeinput rather than a key event.
    const onBeforeInput = (e: InputEvent) => {
      if (e.inputType.startsWith('delete')) e.preventDefault();
    };
    dom.addEventListener('keydown', onKey, true);
    dom.addEventListener('beforeinput', onBeforeInput, true);
    return () => {
      dom.removeEventListener('keydown', onKey, true);
      dom.removeEventListener('beforeinput', onBeforeInput, true);
    };
  }, [editor, noBackspace]);
}

/**
 * Record what the writer wrote since the last count. When a collaborator also
 * wrote in that time, their words are not the writer's: start again from here
 * instead of counting them.
 */
function countScript(editor: Editor, scriptKey: string, remoteSeen: { current: boolean }, typed: { current: Typed | null }): void {
  if (editor.isDestroyed) return;
  const when = typed.current ?? undefined;
  typed.current = null;
  const doc = editor.state.doc;
  const words = countWords(doc.textBetween(0, doc.content.size, ' ', ' '));
  const pages = useEditorStore.getState().pageCount;
  if (remoteSeen.current) {
    remoteSeen.current = false;
    useWritingGoalsStore.setState({ baseline: { scriptKey, words, pages } });
    return;
  }
  useWritingGoalsStore.getState().recordCount(scriptKey, words, pages, new Date(), when);
}
