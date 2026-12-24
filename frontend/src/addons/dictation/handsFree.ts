import type { Editor } from '@tiptap/core';
import type { SelectionBookmark, Transaction } from '@tiptap/pm/state';
import { create } from 'zustand';
import { showToast } from '../../components/Toast';
import { t } from '../../i18n';
import { useTableReadStore } from '../../stores/tableReadStore';
import { dictationTransaction, insertDictation } from './editor/dictation';
import { nameChangesText, scriptNames } from './names';
import { NOT_SPEECH } from './pushToTalk';
import { transcribeClip } from './services/local';
import { openListener, type Listener } from './services/listen';
import { claimDictation } from './services/start';
import { PAUSE_MS, loadSettings } from './settings';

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
}
const OFF: HandsFreeState = { status: null, stop: () => {}, cancel: () => {} };
export const useHandsFree = create<HandsFreeState>(() => OFF);

interface Phrase { place: SelectionBookmark; audio: Float32Array | null }

/** Table Read's voices, and lines said aloud in Run Lines, are not dictation. */
const tableReadSpeaking = () => useTableReadStore.getState().status === 'playing';

/**
 * Listen until stopped, and write each phrase where the cursor was when the
 * writer began to say it. Local Whisper only: the microphone stays on between
 * phrases, so what it hears must not leave the device.
 */
export async function startHandsFree(editor: Editor): Promise<void> {
  if (!editor.isEditable || !dictationTransaction(editor.state, 'x', false)) {
    showToast(t('addons:dictation.error.placeCursor'));
    return;
  }
  const { language, commands, pause } = loadSettings();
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
  let hearing = false;
  let stopping = false;
  let heardAll = false;
  let dropInference: (() => void) | null = null;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const { signal } = abort;

  const show = (status: string) => { if (!signal.aborted) useHandsFree.setState({ status }); };
  const update = () => show(
    stopping ? t('addons:dictation.status.finishing')
      : hearing ? t('addons:dictation.handsFree.hearing')
        : phrases.length ? t('addons:dictation.handsFree.writing')
          : t('addons:dictation.handsFree.waiting'),
  );
  // The writer or a collaborator can type before the words arrive.
  const follow = ({ transaction }: { transaction: Transaction }) => {
    for (const phrase of phrases) phrase.place = phrase.place.map(transaction.mapping);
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
    if (commands && STOP_COMMAND.test(heard)) { stop(); return; }
    const { text, changes } = names.correct(heard);
    if (!insertDictation(editor, text, commands, place)) {
      showToast(t('addons:dictation.pushToTalk.notInserted', { text }), 'error');
      return;
    }
    if (changes.length) showToast(nameChangesText(changes));
  };

  let writing = false;
  const writeNext = async () => {
    if (writing) return;
    writing = true;
    try {
      while (phrases[0]?.audio) {
        const phrase = phrases[0];
        const names = scriptNames(editor, language);
        const heard = await recognise(phrase.audio, names.hints);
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

  useHandsFree.setState({ status: t('addons:dictation.pushToTalk.starting'), stop, cancel });
  editor.on('transaction', follow);
  /** Table Read was speaking when this phrase began. */
  let ignored = false;
  try {
    const opened = await openListener(PAUSE_MS[pause], {
      speech: () => {
        clearTimeout(idle);
        ignored = tableReadSpeaking();
        if (ignored) return;
        hearing = true;
        phrases.push({ place: editor.state.selection.getBookmark(), audio: null });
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
    opened.listen();
    waitForSpeech();
    update();
  } catch (error) {
    fail(error);
  }
}
