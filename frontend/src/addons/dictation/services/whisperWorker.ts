/// <reference lib="webworker" />
import { pipeline, env, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { configureBundledOnnxWasm } from '../../../services/onnxWasm';
import { SPEECH_MODELS, downloadProgress, type SpeechModel } from './models';
import { transcribe } from './whisperPrompt';
declare const self: DedicatedWorkerGlobalScope;
env.allowLocalModels = false;
configureBundledOnnxWasm(env as unknown as Parameters<typeof configureBundledOnnxWasm>[0], self.location.href);
// No audio leaves the worker. Only model assets are fetched, on explicit start.
// One worker has one model; the page starts another worker for another model.
let recognizer: Promise<AutomaticSpeechRecognitionPipeline> | null = null;
const createRecognizer = pipeline as (task: 'automatic-speech-recognition', model: string, options: Record<string, unknown>) => Promise<AutomaticSpeechRecognitionPipeline>;
self.onmessage = async (event: MessageEvent<{ id: string; audio: Float32Array | null; language: string; model: SpeechModel; names?: string[] }>) => {
  const { id, model: name } = event.data;
  try {
    const { repository, revision } = SPEECH_MODELS[name];
    const percent = downloadProgress(name);
    recognizer ??= createRecognizer('automatic-speech-recognition', repository, {
      device: 'wasm', dtype: 'q8',
      revision,
      progress_callback: (p: { status: string; file?: string; loaded?: number }) => {
        if (p.status === 'progress') self.postMessage({ id, kind: 'progress', progress: percent(p.file ?? '', p.loaded ?? 0) });
      },
    });
    const model = await recognizer;
    // No clip: the writer is about to speak, so have the model ready.
    const text = event.data.audio === null ? '' : await transcribe(model, event.data.audio, event.data.language, event.data.names ?? []);
    self.postMessage({ id, kind: 'result', text });
  } catch (error) {
    recognizer = null;
    self.postMessage({ id, kind: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
