import type { Editor } from '@tiptap/core';
import type { SelectionBookmark, Transaction } from '@tiptap/pm/state';
import { t } from '../../i18n';
import { WHERE_AM_I_SHORTCUT } from '../../hooks/useCaretAnnouncements';
import { useSettingsStore } from '../../stores/settingsStore';
import { getOS, isTauri } from '../../services/platform';
import { RESERVED_SHORTCUTS, canonicalSpec, resolvedShortcuts } from '../../utils/keyboardShortcuts';
import { dictationTransaction, insertDictation } from './editor/dictation';
import { moves } from './editor/place';
import { scriptNames } from './names';
import { loadSettings } from './settings';
import type { RecognitionSession } from './services/recognition';
import { busyMessage, isDictating, startRecognition } from './services/start';
import { tidiedText, tidyTranscript } from './transcript';

/** A press shorter than this is a slip, not a phrase. */
export const MIN_HOLD_MS = 300;

/** Android's system speech dialog takes the keyboard, so letting go of a key never reaches the app. */
export function pushToTalkAvailable(): boolean {
  return !(isTauri() && getOS() === 'android');
}

/** The editor's own keys that are not in the remappable list. */
const EDITOR_KEYS = [WHERE_AM_I_SHORTCUT, 'Mod-Shift-a'];

/** Whether a command, macro or fixed shortcut has these keys. It keeps them: push-to-talk gives way. */
export function shortcutTaken(spec: string): boolean {
  const wanted = canonicalSpec(spec);
  if (!wanted) return false;
  const { shortcutOverrides, elementMenuShortcut, macros } = useSettingsStore.getState();
  return [
    ...RESERVED_SHORTCUTS.map((r) => r.spec),
    ...Object.values(resolvedShortcuts(shortcutOverrides)),
    ...EDITOR_KEYS,
    elementMenuShortcut,
    ...macros.map((m) => m.shortcut),
  ].some((other) => !!other && canonicalSpec(other) === wanted);
}

/** Whisper writes silence and noise as a bracketed note, such as [BLANK_AUDIO]. */
export const NOT_SPEECH = /^(?:\[[^\]]*\]|\([^)]*\))$/;

export interface PushToTalkFeedback {
  /** What is happening now, or null once the phrase is over. */
  status(text: string | null): void;
  /** Nothing went wrong; the writer needs to do something differently. */
  hint(text: string): void;
  problem(text: string): void;
}

export interface PushToTalk {
  /** The key went down. */
  press(): void;
  /** The key came up, or the app stopped seeing the keyboard. */
  release(): void;
  /** Drop the phrase, whatever stage it is at. */
  cancel(): void;
  isHeld(): boolean;
}

/** One hold of the key: record, recognise, and insert where the cursor was when it went down. */
export function createPushToTalk(editor: Editor, feedback: PushToTalkFeedback): PushToTalk {
  let held = false;
  let abandon: (() => void) | null = null;
  let letGo: (() => void) | null = null;

  const press = () => {
    if (held) return;
    if (isDictating()) { feedback.hint(busyMessage()); return; }
    if (!editor.isEditable || !dictationTransaction(editor.state, 'x', false)) {
      feedback.hint(t('addons:dictation.error.placeCursor'));
      return;
    }
    const settings = loadSettings();
    const abort = new AbortController();
    const pressedAt = Date.now();
    const names = scriptNames(editor, settings.language);
    const heard: string[] = [];
    let failure = '';
    let session: RecognitionSession | null = null;
    let over = false;
    // The writer can keep typing, or a collaborator can, before the words arrive.
    let place: SelectionBookmark = editor.state.selection.getBookmark();
    const follow = ({ transaction }: { transaction: Transaction }) => { place = place.map(moves(transaction)); };
    editor.on('transaction', follow);

    const finish = () => {
      over = true;
      held = false;
      abandon = letGo = null;
      editor.off('transaction', follow);
      feedback.status(null);
    };
    abandon = () => { finish(); abort.abort(); session?.cancel(); };
    letGo = () => {
      const slip = Date.now() - pressedAt < MIN_HOLD_MS;
      if (slip || !session) {
        abandon?.();
        feedback.hint(slip ? t('addons:dictation.pushToTalk.tooShort') : t('addons:dictation.pushToTalk.notReady'));
        return;
      }
      feedback.status(t('addons:dictation.status.finishing'));
      session.stop();
    };
    const status = (text: string) => { if (!over) feedback.status(text); };

    held = true;
    feedback.status(t('addons:dictation.pushToTalk.starting'));
    startRecognition(settings, {
      result: (text) => { if (text.trim() && !NOT_SPEECH.test(text.trim())) heard.push(text.trim()); },
      interim: status,
      notice: status,
      error: (message) => { failure = message; },
      end: () => {
        if (over) return;
        finish();
        // There is no transcript to review, so say which words were changed or left out.
        const tidied = tidyTranscript(heard.join(' '), settings, names);
        const phrase = tidied.text;
        if (phrase && !insertDictation(editor, phrase, settings.commands, place)) {
          feedback.problem(t('addons:dictation.pushToTalk.notInserted', { text: phrase }));
          return;
        }
        const changed = tidiedText(tidied);
        if (changed) feedback.hint(changed);
        if (failure) feedback.problem(failure);
        else if (!phrase) feedback.hint(t('addons:dictation.pushToTalk.nothingHeard'));
      },
    }, abort.signal, { continuous: true, names: names.hints }).then((started) => {
      if (over) { started.cancel(); return; }
      session = started;
      feedback.status(t('addons:dictation.pushToTalk.listening'));
    }, (error: unknown) => {
      if (over) return;
      finish();
      feedback.problem(error instanceof Error ? error.message : String(error));
    });
  };

  return {
    press,
    release: () => { if (held) { held = false; letGo?.(); } },
    cancel: () => abandon?.(),
    isHeld: () => held,
  };
}
