import { t } from '../../../i18n';
import { availableEngines } from '../capabilities';
import type { DictationSettings } from '../settings';
import { startLocalRecognition } from './local';
import { startNativeRecognition } from './native';
import { startBrowserRecognition, type RecognitionCallbacks, type RecognitionSession } from './recognition';

let active: symbol | null = null;

/** Whether a phrase is being recorded or recognised, by the panel or by push-to-talk. */
export function isDictating(): boolean { return active !== null; }

/**
 * Start the writer's chosen engine. One phrase at a time: the panel and
 * push-to-talk share the microphone and the local model's worker. The phrase
 * is over once `callbacks.end` runs or `signal` aborts.
 */
export async function startRecognition(
  { engine, language }: DictationSettings,
  callbacks: RecognitionCallbacks,
  signal: AbortSignal,
  /** Keep listening through pauses until `stop()`, where the engine would otherwise end at the first one. */
  { continuous = false }: { continuous?: boolean } = {},
): Promise<RecognitionSession> {
  if (!availableEngines().includes(engine)) throw new Error(t('addons:dictation.error.engineUnavailable'));
  if (active) throw new Error(t('addons:dictation.pushToTalk.busy'));
  const phrase = Symbol('phrase');
  active = phrase;
  const release = () => {
    if (active === phrase) active = null;
    signal.removeEventListener('abort', release);
  };
  signal.addEventListener('abort', release, { once: true });
  const own: RecognitionCallbacks = { ...callbacks, end: () => { release(); callbacks.end(); } };
  try {
    if (engine === 'device') return await startNativeRecognition(language, own, signal);
    if (engine === 'browser') return startBrowserRecognition(language, own, { continuous });
    return await startLocalRecognition(language, own, signal);
  } catch (error) {
    release();
    throw error;
  }
}
