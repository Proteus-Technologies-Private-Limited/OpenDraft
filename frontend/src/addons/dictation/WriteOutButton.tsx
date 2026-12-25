import { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { useTranslation } from 'react-i18next';
import { availableEngines } from './capabilities';
import { onDeactivate } from './lifecycle';
import { scriptNames } from './names';
import { NOT_SPEECH } from './pushToTalk';
import { decodeSpeech, disposeLocalRecognition, transcribeClip } from './services/local';
import { claimDictation } from './services/start';
import { loadSettings } from './settings';
import { tidyTranscript } from './transcript';
import { speechParts } from './utils/speechParts';

interface Props { readClip: () => Promise<Blob>; insertText: (text: string) => void; editor: Editor }

/** Write down what a recording says, with the local model: the only engine that takes a file, and nothing leaves the device. */
export default function WriteOutButton({ readClip, insertText, editor }: Props) {
  const { t } = useTranslation('addons');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const shown = useRef(true);
  // It goes on when the writer moves to another scene; the text still finds its recording.
  useEffect(() => { shown.current = true; return () => { shown.current = false; }; }, []);
  if (!availableEngines().includes('local')) return null;

  const write = async () => {
    const abort = new AbortController();
    const { signal } = abort;
    let release = () => {};
    let drop = () => {};
    const cancel = () => { abort.abort(); drop(); };
    const unsubscribe = onDeactivate(cancel);
    editor.on('destroy', cancel);
    setWorking(true);
    setError('');
    setStatus(t('dictation.status.preparing'));
    try {
      release = claimDictation(signal);
      const settings = loadSettings();
      const names = scriptNames(editor, settings.language);
      const clip = await readClip();
      const audio = await decodeSpeech(clip).catch((err) => {
        console.warn('[dictation] could not decode the recording', err);
        throw new Error(t('dictation.clip.unreadable'));
      });
      const parts = speechParts(audio);
      const heard: string[] = [];
      for (const [i, part] of parts.entries()) {
        if (signal.aborted) return;
        setStatus(t('dictation.clip.writing', { part: i + 1, total: parts.length }));
        const text = await new Promise<string>((resolve, reject) => {
          let said = '';
          let failure = '';
          signal.addEventListener('abort', () => resolve(''), { once: true });
          drop = transcribeClip(part, settings.language, names.hints, {
            result: (value) => { said = value.trim(); },
            interim: setStatus,
            error: (message) => { failure = message; },
            end: () => { if (failure) reject(new Error(failure)); else resolve(said); },
          });
        });
        if (text && !NOT_SPEECH.test(text)) heard.push(text);
      }
      if (signal.aborted) return;
      // Voice commands are for the script; here every word is text.
      const { text } = tidyTranscript(heard.join(' '), { ...settings, commands: false }, names);
      if (text) insertText(text);
      setStatus(text ? '' : t('dictation.pushToTalk.nothingHeard'));
    } catch (err) {
      setStatus('');
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      release();
      unsubscribe();
      editor.off('destroy', cancel);
      setWorking(false);
      if (!shown.current) disposeLocalRecognition();
    }
  };

  return (
    <span className="dictate-button">
      <button type="button" className="sp-btn" disabled={working} title={t('dictation.clip.help')} onClick={() => { void write(); }}>
        {t('dictation.clip.write')}
      </button>
      <span role="status" aria-live="polite">{status}</span>
      {error && <span role="alert">{error}</span>}
    </span>
  );
}
