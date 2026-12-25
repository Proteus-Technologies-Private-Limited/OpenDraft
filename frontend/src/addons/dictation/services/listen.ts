import { t } from '../../../i18n';
import captureUrl from './captureWorklet.js?url&no-inline';
import { permissionErrorMessage } from './permissionError';
import type { SpeechReply, SpeechRequest } from './speechWorker';

export interface ListenCallbacks {
  /** Someone started to speak. A `phrase` or `dropped` follows. */
  speech(): void;
  phrase(audio: Float32Array): void;
  dropped(): void;
  /** The microphone or the speech detector failed; nothing more is heard. */
  error(message: string): void;
  /** After `stop`, once the last phrase is out. */
  done(): void;
}

export interface Listener {
  /** Pay attention from now on. Until then, and while paused, the audio is thrown away. */
  listen(): void;
  /** Stop paying attention, and finish the phrase under way. */
  pause(): void;
  /** Turn the microphone off and finish the phrase under way. */
  stop(): void;
}

/**
 * Open the microphone and cut what it hears into phrases, on this device. The
 * audio is kept in memory only. Resolves once the speech detector is loaded;
 * aborting `signal` drops everything at any point.
 */
export async function openListener(pauseMs: number, callbacks: ListenCallbacks, signal: AbortSignal): Promise<Listener> {
  const cancelled = () => new DOMException('Cancelled', 'AbortError');
  // Made first, while still inside the click: Safari would start it suspended later.
  let context: AudioContext | null = new AudioContext();
  const audio = context;
  const closeAudio = () => {
    context?.close().catch((error: unknown) => console.warn('[dictation] could not close the audio context', error));
    context = null;
  };
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (error) {
    closeAudio();
    const message = permissionErrorMessage(error);
    if (message) throw new Error(message);
    throw error;
  }
  let worker: Worker | null = null;
  const closeMicrophone = () => {
    stream.getTracks().forEach((track) => { track.onended = null; track.stop(); });
    closeAudio();
  };
  const close = () => {
    signal.removeEventListener('abort', close);
    closeMicrophone();
    worker?.terminate();
    worker = null;
  };
  if (signal.aborted) { close(); throw cancelled(); }
  signal.addEventListener('abort', close, { once: true });
  const fail = (message: string) => {
    if (!worker) return;
    close();
    callbacks.error(message);
  };
  try {
    if (audio.state === 'suspended') await audio.resume();
    await audio.audioWorklet.addModule(captureUrl);
    if (signal.aborted) throw cancelled();
    const speech = worker = new Worker(new URL('./speechWorker.ts', import.meta.url), { type: 'module' });
    const send = (request: SpeechRequest, transfer: Transferable[] = []) => speech.postMessage(request, transfer);
    await new Promise<void>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(cancelled()), { once: true });
      speech.onerror = () => reject(new Error(t('addons:dictation.error.workerFailed')));
      speech.onmessage = ({ data }: MessageEvent<SpeechReply>) => {
        if (data.kind === 'ready') resolve();
        if (data.kind === 'error') reject(new Error(data.message));
      };
      send({ kind: 'start', rate: audio.sampleRate, pauseMs });
    });
    speech.onerror = () => fail(t('addons:dictation.error.workerFailed'));
    speech.onmessage = ({ data }: MessageEvent<SpeechReply>) => {
      if (!worker) return;
      if (data.kind === 'speech') callbacks.speech();
      if (data.kind === 'phrase') callbacks.phrase(data.audio);
      if (data.kind === 'dropped') callbacks.dropped();
      if (data.kind === 'error') fail(data.message);
      if (data.kind === 'done') { close(); callbacks.done(); }
    };
    stream.getTracks().forEach((track) => { track.onended = () => fail(t('addons:dictation.handsFree.microphoneLost')); });
    const capture = new AudioWorkletNode(audio, 'dictation-capture', { numberOfOutputs: 0 });
    capture.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      if (context) send({ kind: 'audio', samples: data }, [data.buffer as ArrayBuffer]);
    };
    const source = audio.createMediaStreamSource(stream);
    let connected = false;
    return {
      listen: () => {
        if (!connected && context) source.connect(capture);
        connected = true;
      },
      pause: () => {
        if (!connected || !context) return;
        connected = false;
        source.disconnect(capture);
        send({ kind: 'cut' });
      },
      stop: () => {
        if (!context) return;
        closeMicrophone();
        send({ kind: 'flush' });
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
