import type { Editor } from '@tiptap/core';
import { Selection, type SelectionBookmark, type Transaction } from '@tiptap/pm/state';
import { create } from 'zustand';
import { showToast } from '../../components/Toast';
import { t } from '../../i18n';
import { useTableReadStore } from '../../stores/tableReadStore';
import { useVoiceNoteStore } from '../../services/voiceNotes';
import { dictationTransaction, insertDictation } from './editor/dictation';
import { moves, replacesScript } from './editor/place';
import { scriptNames } from './names';
import { NOT_SPEECH } from './pushToTalk';
import { transcribeClip } from './services/local';
import { openListener, type Listener } from './services/listen';
import { claimDictation } from './services/start';
import { PAUSE_MS, loadSettings } from './settings';
import { tidiedText, tidyTranscript } from './transcript';

/** A microphone nobody is speaking to is turned off after this long. */
export const IDLE_MINUTES = 5;
const STOP_COMMAND = /^stop (?:listening|dictation)[.!]?$/i;

interface HandsFreeState {
  /** What is happening, or null while hands-free is off. */
  status: string | null;
  /** Turn the microphone off; what was already said is still written. */
  stop(): void;
  /** Turn the microphone off and drop what is not written yet. */
  cancel(): void;
  /** Cancel, and say that the script on screen is not the one being dictated any more. */
  scriptReplaced(): void;
  /** Whether the writer is somewhere else than the script: in another window or a dialog. */
  setAway(away: boolean): void;
}
const OFF: HandsFreeState = { status: null, stop: () => {}, cancel: () => {}, scriptReplaced: () => {}, setAway: () => {} };
export const useHandsFree = create<HandsFreeState>(() => OFF);

/** The cursor. After selected text, not in its place: nobody reviews the words that would replace it. */
const cursor = ({ state }: Editor) => Selection.near(state.selection.$to, -1);

interface Phrase { place: SelectionBookmark; audio: Float32Array | null }

/** Table Read's voices, lines said aloud in Run Lines, and a voice note being recorded are not dictation. */
const notForScript = () => useTableReadStore.getState().status === 'playing' || useVoiceNoteStore.getState().status === 'recording';

/**
 * Listen until stopped, and write each phrase where the cursor was when the
 * writer began to say it. Local Whisper only: the microphone stays on between
 * phrases, so what it hears must not leave the device.
 */
export async function startHandsFree(editor: Editor): Promise<void> {
  if (!editor.isEditable || !dictationTransaction(editor.state, 'x', false, cursor(editor))) {
    showToast(t('addons:dictation.error.placeCursor'));
    return;
  }
  const settings = loadSettings();
  const { language, commands, pause } = settings;
  const abort = new AbortController();
  let release: () => void;
  try {
    release = claimDictation(abort.signal, true);
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error));
    return;
  }

  /** Phrases in the order they were said; the last may still be under way. */
  let phrases: Phrase[] = [];
  let listener: Listener | null = null;
  let away = false;
  let hearing = false;
  let stopping = false;
  let failures = 0;
  let heardAll = false;
  let dropInference: (() => void) | null = null;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const { signal } = abort;

  const show = (status: string) => { if (!signal.aborted) useHandsFree.setState({ status }); };
  const update = () => show(
    stopping ? t('addons:dictation.status.finishing')
      : away ? t('addons:dictation.handsFree.paused')
      : hearing ? t('addons:dictation.handsFree.hearing')
        : phrases.length ? t('addons:dictation.handsFree.writing')
          : t('addons:dictation.handsFree.waiting'),
  );
  // The writer or a collaborator can type before the words arrive.
  const follow = ({ transaction }: { transaction: Transaction }) => {
    if (!transaction.docChanged) return;
    if (replacesScript(transaction)) { scriptReplaced(); return; }
    const moved = moves(transaction);
    for (const phrase of phrases) phrase.place = phrase.place.map(moved);
  };
  const cancel = () => {
    if (signal.aborted) return;
    clearTimeout(idle);
    editor.off('transaction', follow);
    dropInference?.();
    release();
    useHandsFree.setState(OFF);
    abort.abort();
  };
  const scriptReplaced = () => {
    if (signal.aborted) return;
    cancel();
    showToast(t('addons:dictation.handsFree.scriptReplaced'));
  };
  const fail = (error: unknown) => {
    if (signal.aborted) return;
    cancel();
    showToast(error instanceof Error ? error.message : String(error), 'error');
  };
  const stop = () => {
    if (stopping) return;
    if (!listener) { cancel(); return; }
    stopping = true;
    clearTimeout(idle);
    listener.stop();
    update();
  };
  const waitForSpeech = () => {
    clearTimeout(idle);
    idle = setTimeout(() => {
      showToast(t('addons:dictation.handsFree.idle', { minutes: IDLE_MINUTES }));
      stop();
    }, IDLE_MINUTES * 60_000);
  };

  const setAway = (value: boolean) => {
    if (value === away || stopping || signal.aborted) return;
    away = value;
    if (!listener) return;
    if (away) listener.pause(); else listener.listen();
    waitForSpeech();
    update();
  };

  const recognise = (audio: Float32Array | null, names: readonly string[]) => new Promise<string>((resolve, reject) => {
    let text = '';
    let failure = '';
    dropInference = transcribeClip(audio, language, names, {
      result: (value) => { text = value.trim(); },
      interim: (value) => { if (!listener) show(value); },
      error: (message) => { failure = message; },
      end: () => {
        dropInference = null;
        if (failure) reject(new Error(failure)); else resolve(text);
      },
    });
  });

  const write = (heard: string, place: SelectionBookmark, names: ReturnType<typeof scriptNames>) => {
    if (!heard || NOT_SPEECH.test(heard)) return;
    const tidied = tidyTranscript(heard, settings, names);
    const { text } = tidied;
    if (commands && STOP_COMMAND.test(text)) { stop(); return; }
    if (!insertDictation(editor, text, commands, place)) {
      showToast(t('addons:dictation.pushToTalk.notInserted', { text }), 'error');
      return;
    }
    const changed = tidiedText(tidied);
    if (changed) showToast(changed);
  };

  let writing = false;
  const writeNext = async () => {
    if (writing) return;
    writing = true;
    try {
      while (phrases[0]?.audio) {
        const phrase = phrases[0];
        const names = scriptNames(editor, language);
        let heard = '';
        try {
          heard = await recognise(phrase.audio, names.hints);
          failures = 0;
        } catch (error) {
          // One phrase can go wrong; twice in a row, the engine has.
          if (++failures > 1) throw error;
          showToast(error instanceof Error ? error.message : String(error), 'error');
        }
        if (signal.aborted) return;
        phrases.shift();
        write(heard, phrase.place, names);
        update();
      }
      if (heardAll) cancel();
    } catch (error) {
      fail(error);
    } finally {
      writing = false;
    }
  };

  useHandsFree.setState({ status: t('addons:dictation.pushToTalk.starting'), stop, cancel, scriptReplaced, setAway });
  editor.on('transaction', follow);
  /** Table Read or a voice note had the writer's voice when this phrase began. */
  let ignored = false;
  try {
    const opened = await openListener(PAUSE_MS[pause], {
      speech: () => {
        clearTimeout(idle);
        ignored = notForScript();
        if (ignored) return;
        hearing = true;
        phrases.push({ place: cursor(editor).getBookmark(), audio: null });
        update();
      },
      phrase: (audio) => {
        hearing = false;
        if (!stopping) waitForSpeech();
        if (ignored) return;
        phrases[phrases.length - 1].audio = audio;
        update();
        void writeNext();
      },
      dropped: () => {
        hearing = false;
        if (!stopping) waitForSpeech();
        if (ignored) return;
        phrases = phrases.slice(0, -1);
        update();
      },
      error: fail,
      done: () => { heardAll = true; void writeNext(); },
    }, signal);
    // The first use downloads the model: better now than after the first phrase.
    await recognise(null, []);
    if (signal.aborted) return;
    listener = opened;
    if (!away) opened.listen();
    waitForSpeech();
    update();
  } catch (error) {
    fail(error);
  }
}
