import { t } from '../../../i18n';
import { availableEngines } from '../capabilities';
import type { DictationSettings } from '../settings';
import { startLocalRecognition } from './local';
import { startNativeRecognition } from './native';
import { startBrowserRecognition, type RecognitionCallbacks, type RecognitionSession } from './recognition';

let active: { handsFree: boolean } | null = null;

/** Whether dictation is under way: a phrase from the panel or push-to-talk, or hands-free. */
export function isDictating(): boolean { return active !== null; }

/** Why dictation cannot start now. */
export function busyMessage(): string {
  return active?.handsFree ? t('addons:dictation.handsFree.busy') : t('addons:dictation.pushToTalk.busy');
}

/** Take the microphone and the local model for one use at a time, until the returned function runs or `signal` aborts. */
export function claimDictation(signal: AbortSignal, handsFree = false): () => void {
  if (active) throw new Error(busyMessage());
  const claim = { handsFree };
  active = claim;
  const release = () => {
    if (active === claim) active = null;
    signal.removeEventListener('abort', release);
  };
  signal.addEventListener('abort', release, { once: true });
  return release;
}

/**
 * Start the writer's chosen engine. One phrase at a time: the panel and
 * push-to-talk share the microphone and the local model's worker. The phrase
 * is over once `callbacks.end` runs or `signal` aborts.
 */
export async function startRecognition(
  settings: DictationSettings,
  callbacks: RecognitionCallbacks,
  signal: AbortSignal,
  { continuous = false, names = [] }: {
    /** Keep listening through pauses until `stop()`, where the engine would otherwise end at the first one. */
    continuous?: boolean;
    /** Names to expect. Never given to the browser's service, which may send them off the device. */
    names?: readonly string[];
  } = {},
): Promise<RecognitionSession> {
  const { engine, language } = settings;
  if (!availableEngines().includes(engine)) throw new Error(t('addons:dictation.error.engineUnavailable'));
  const release = claimDictation(signal);
  const own: RecognitionCallbacks = { ...callbacks, end: () => { release(); callbacks.end(); } };
  try {
    if (engine === 'device') return await startNativeRecognition(language, own, signal, names);
    if (engine === 'browser') return startBrowserRecognition(language, own, { continuous });
    return await startLocalRecognition(settings, own, signal, names);
  } catch (error) {
    release();
    throw error;
  }
}
