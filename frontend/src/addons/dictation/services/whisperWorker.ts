/// <reference lib="webworker" />
import { pipeline, env, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { configureBundledOnnxWasm } from '../../../services/onnxWasm';
import { transcribe } from './whisperPrompt';
declare const self: DedicatedWorkerGlobalScope;
env.allowLocalModels = false;
configureBundledOnnxWasm(env as unknown as Parameters<typeof configureBundledOnnxWasm>[0], self.location.href);
// No audio leaves the worker. Only model assets are fetched, on explicit start.
let recognizer: Promise<AutomaticSpeechRecognitionPipeline> | null = null;
const createRecognizer = pipeline as (task: 'automatic-speech-recognition', model: string, options: Record<string, unknown>) => Promise<AutomaticSpeechRecognitionPipeline>;
self.onmessage = async (event: MessageEvent<{ id: string; audio: Float32Array | null; language: string; names?: string[] }>) => {
  const id = event.data.id;
  try {
    recognizer ??= createRecognizer('automatic-speech-recognition', 'onnx-community/whisper-tiny', {
      device: 'wasm', dtype: 'q8',
      revision: 'ff4177021cc41f7db950912b73ea4fdf7d01d8e7',
      progress_callback: (p: { progress?: number }) => {
        if ('progress' in p) self.postMessage({ id, kind: 'progress', progress: p.progress });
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
