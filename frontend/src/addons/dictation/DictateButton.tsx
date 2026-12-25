import { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { useTranslation } from 'react-i18next';
import { FaMicrophone, FaStop } from 'react-icons/fa';
import { getOS } from '../../services/platform';
import { onDeactivate } from './lifecycle';
import { scriptNames, type DictationNames } from './names';
import { NOT_SPEECH } from './pushToTalk';
import { disposeLocalRecognition } from './services/local';
import type { RecognitionSession } from './services/recognition';
import { isDictating, startRecognition } from './services/start';
import { loadSettings } from './settings';
import { tidiedText, tidyTranscript } from './transcript';

/** With no script open there are no names to listen for. */
const NO_NAMES: DictationNames = { hints: [], correct: (text) => ({ text, changes: [] }) };

/** Speak into a plain text box: press to start, press again to stop, and the words are added to it. */
export default function DictateButton({ insertText, editor }: { insertText: (text: string) => void; editor: Editor | null }) {
  const { t } = useTranslation('addons');
  const [listening, setListening] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const run = useRef<{ abort: AbortController; session: RecognitionSession | null } | null>(null);
  // Android's own dialog takes over the screen, and ends the phrase itself.
  const systemDialog = () => loadSettings().engine === 'device' && getOS() === 'android';

  useEffect(() => {
    const cancel = () => { run.current?.abort.abort(); run.current?.session?.cancel(); run.current = null; setListening(false); };
    // The microphone goes off when the app is left; what was said until then is kept.
    const away = () => { if (document.hidden && !systemDialog()) { if (run.current?.session) run.current.session.stop(); else cancel(); } };
    const unsubscribe = onDeactivate(cancel);
    document.addEventListener('visibilitychange', away);
    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', away);
      cancel();
      if (!isDictating()) disposeLocalRecognition();
    };
  }, []);

  const start = async () => {
    const settings = loadSettings();
    const names = editor && !editor.isDestroyed ? scriptNames(editor, settings.language) : NO_NAMES;
    const abort = new AbortController();
    const mine = { abort, session: null as RecognitionSession | null };
    const heard: string[] = [];
    let failure = '';
    run.current = mine;
    setListening(true);
    setError('');
    setStatus(t('dictation.pushToTalk.starting'));
    const live = () => run.current === mine;
    const show = (text: string) => { if (live()) setStatus(text); };
    try {
      const session = await startRecognition(settings, {
        result: (text) => { if (text.trim() && !NOT_SPEECH.test(text.trim())) heard.push(text.trim()); },
        interim: show,
        notice: show,
        error: (message) => { failure = message; },
        end: () => {
          if (!live()) return;
          run.current = null;
          setListening(false);
          // Voice commands are for the script; here every word is text.
          const tidied = tidyTranscript(heard.join(' '), { ...settings, commands: false }, names);
          if (tidied.text) insertText(tidied.text);
          setStatus(tidiedText(tidied) || (tidied.text || failure ? '' : t('dictation.pushToTalk.nothingHeard')));
          setError(failure);
        },
      }, abort.signal, { continuous: true, names: names.hints });
      if (abort.signal.aborted) { session.cancel(); return; }
      mine.session = session;
      if (live()) setStatus(t('dictation.status.listening'));
    } catch (err) {
      if (!live()) return;
      run.current = null;
      setListening(false);
      setStatus('');
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const stop = () => {
    if (!run.current?.session) { run.current?.abort.abort(); run.current = null; setListening(false); setStatus(''); return; }
    setStatus(t('dictation.status.finishing'));
    run.current.session.stop();
  };

  return (
    <span className="dictate-button">
      <button type="button" className="sp-btn" disabled={listening && systemDialog()} onClick={() => { if (listening) stop(); else void start(); }}>
        {listening ? <FaStop aria-hidden="true" /> : <FaMicrophone aria-hidden="true" />} {listening ? t('dictation.stop') : t('dictation.field.speak')}
      </button>
      <span role="status" aria-live="polite">{status}</span>
      {error && <span role="alert">{error}</span>}
    </span>
  );
}
