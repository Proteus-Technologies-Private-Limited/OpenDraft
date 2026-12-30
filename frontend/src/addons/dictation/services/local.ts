import type { RecognitionCallbacks, RecognitionSession } from './recognition';
import { localCaptureProblem } from '../capabilities';
import { permissionErrorMessage } from './permissionError';
import { t } from '../../../i18n';
import type { DictationSettings } from '../settings';
import type { SpeechModel } from './models';

/** What to recognise, and with which model. */
export type LocalSettings = Pick<DictationSettings, 'language' | 'model'>;

/** Longest wait without a sign of life from the worker: a download that stands still, or one clip. */
const STALLED_MS = 180_000;

let cachedWorker: Worker | null = null;
let cachedModel: SpeechModel | null = null;
export function disposeLocalRecognition(): void {
  cachedWorker?.terminate();
  cachedWorker = null;
  cachedModel = null;
}

/**
 * Recognise 16 kHz mono audio with the local model, or only load the model when
 * `audio` is null. `callbacks.end` runs once, after a result or an error. The
 * returned function drops the clip; it stops the worker, which cannot be interrupted.
 */
export function transcribeClip(
  audio: Float32Array | null,
  { language, model }: LocalSettings,
  names: readonly string[],
  callbacks: RecognitionCallbacks,
): () => void {
  const id = crypto.randomUUID();
  let live = true;
  if (cachedModel !== model) disposeLocalRecognition();
  cachedModel = model;
  const worker = cachedWorker ??= new Worker(new URL('./whisperWorker.ts', import.meta.url), { type: 'module' });
  const finish = () => {
    live = false;
    clearTimeout(timeout);
    worker.onmessage = null;
    worker.onerror = null;
  };
  const cancel = () => {
    if (!live) return;
    finish();
    if (worker === cachedWorker) disposeLocalRecognition();
  };
  const fail = (message: string) => {
    if (!live) return;
    cancel();
    callbacks.error(message);
    callbacks.end();
  };
  let timeout: ReturnType<typeof setTimeout>;
  const wait = () => {
    clearTimeout(timeout);
    timeout = setTimeout(() => fail(t('addons:dictation.error.localTimeout')), STALLED_MS);
  };
  wait();
  worker.onmessage = ({ data }) => {
    if (!live || data.id !== id) return;
    if (data.kind === 'progress') {
      wait();
      callbacks.interim(t('addons:dictation.status.downloading', { percent: Math.round(data.progress) }));
    }
    if (data.kind === 'result') {
      finish();
      if (audio) callbacks.result(data.text);
      callbacks.end();
    }
    if (data.kind === 'error') fail(data.message);
  };
  worker.onerror = () => fail(t('addons:dictation.error.workerFailed'));
  worker.postMessage({ id, audio, language, model, names }, audio ? [audio.buffer as ArrayBuffer] : []);
  return cancel;
}

/** A recording as Whisper reads it: 16 kHz, one channel. */
export async function decodeSpeech(recording: Blob): Promise<Float32Array> {
  const context = new AudioContext({ sampleRate: 16000 });
  try {
    const buffer = await context.decodeAudioData(await recording.arrayBuffer());
    const audio = new Float32Array(buffer.length);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const channel = buffer.getChannelData(c);
      for (let i = 0; i < audio.length; i++) audio[i] += channel[i] / buffer.numberOfChannels;
    }
    return audio;
  } finally {
    try {
      await context.close();
    } catch (error) {
      console.warn('[dictation] could not close the audio context', error);
    }
  }
}

/** A bounded push-to-talk clip. Cancel also cancels a pending permission prompt. */
export async function startLocalRecognition(
  settings: LocalSettings,
  callbacks: RecognitionCallbacks,
  signal: AbortSignal,
  names: readonly string[] = [],
): Promise<RecognitionSession> {
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
  const problem = localCaptureProblem();
  if (problem) throw new Error(problem);
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    const message = permissionErrorMessage(error);
    if (message) throw new Error(message);
    throw error;
  }
  if (signal.aborted) {
    stream.getTracks().forEach((t) => t.stop());
    throw new DOMException('Cancelled', 'AbortError');
  }
  let cancelled = false;
  let completed = false;
  let stopInference: (() => void) | null = null;
  const timer: { value?: ReturnType<typeof setTimeout> } = {};
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream);
  } catch (error) {
    stream.getTracks().forEach((t) => t.stop());
    throw error;
  }
  const chunks: Blob[] = [];
  const release = () => {
    clearTimeout(timer.value);
    stream.getTracks().forEach((t) => t.stop());
  };
  const finish = () => {
    completed = true;
    signal.removeEventListener('abort', cancel);
  };
  const cancel = () => {
    if (completed) return;
    cancelled = true;
    stopInference?.();
    if (recorder.state !== 'inactive') recorder.stop();
    release();
    finish();
  };
  signal.addEventListener('abort', cancel, { once: true });
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  recorder.onerror = () => {
    cancel();
    callbacks.error(t('addons:dictation.error.recordingFailed'));
    callbacks.end();
  };
  recorder.onstop = async () => {
    release();
    if (cancelled) return;
    callbacks.interim(t('addons:dictation.status.preparing'));
    try {
      const audio = await decodeSpeech(new Blob(chunks, { type: recorder.mimeType }));
      if (cancelled) return;
      stopInference = transcribeClip(audio, settings, names, {
        ...callbacks,
        end: () => { finish(); callbacks.end(); },
      });
    } catch (error) {
      if (!cancelled) {
        finish();
        callbacks.error(error instanceof Error ? error.message : String(error));
        callbacks.end();
      }
    }
  };
  try {
    recorder.start();
  } catch (error) {
    cancel();
    throw error;
  }
  timer.value = setTimeout(() => {
    if (recorder.state !== 'inactive') recorder.stop();
  }, 30_000);
  return {
    stop: () => {
      if (recorder.state !== 'inactive') recorder.stop();
    },
    cancel,
  };
}
