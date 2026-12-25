/// <reference lib="webworker" />
import { AutoModel, Tensor, env, type PreTrainedModel } from '@huggingface/transformers';
import { configureBundledOnnxWasm } from '../../../services/onnxWasm';
import { FRAME, SAMPLE_RATE, createFramer, createPhraseCutter, type PhraseEvent } from '../utils/phrases';
declare const self: DedicatedWorkerGlobalScope;
env.allowLocalModels = false;
configureBundledOnnxWasm(env as unknown as Parameters<typeof configureBundledOnnxWasm>[0], self.location.href);

/** Page to worker. Audio is heard only after `ready` and up to `flush`; `cut` ends the phrase under way. */
export type SpeechRequest =
  | { kind: 'start'; rate: number; pauseMs: number }
  | { kind: 'audio'; samples: Float32Array }
  | { kind: 'cut' }
  | { kind: 'flush' };
export type SpeechReply = PhraseEvent | { kind: 'ready' } | { kind: 'done' } | { kind: 'error'; message: string };

/** Samples of the last frame that Silero reads again before each new one. */
const CONTEXT = 64;

const reply = (message: SpeechReply | null) => {
  if (message) self.postMessage(message, message.kind === 'phrase' ? [message.audio.buffer as ArrayBuffer] : []);
};

/** Silero VAD (MIT): how likely each frame is to be speech, given the ones before it. */
function detector(model: PreTrainedModel): (frame: Float32Array) => Promise<number> {
  const sr = new Tensor('int64', BigInt64Array.from([BigInt(SAMPLE_RATE)]), []);
  let state = new Tensor('float32', new Float32Array(2 * 128), [2, 1, 128]);
  let context = new Float32Array(CONTEXT);
  return async (frame) => {
    const input = new Float32Array(CONTEXT + FRAME);
    input.set(context);
    input.set(frame, CONTEXT);
    context = frame.slice(-CONTEXT);
    const { output, stateN } = await model({ input: new Tensor('float32', input, [1, input.length]), sr, state }) as Record<'output' | 'stateN', Tensor>;
    state = stateN;
    return output.data[0] as number;
  };
}

let hear: ((samples: Float32Array) => Promise<void>) | null = null;
let flush = () => {};

async function handle(request: SpeechRequest): Promise<void> {
  if (request.kind === 'start') {
    const model = await AutoModel.from_pretrained('onnx-community/silero-vad', {
      // The repository has no config.json; "custom" runs the graph as it is.
      config: { model_type: 'custom' } as never,
      device: 'wasm', dtype: 'fp32',
      revision: 'e71cae966052b992a7eca6b17738916ce0eca4ec',
    });
    const framer = createFramer(request.rate);
    const cutter = createPhraseCutter(request.pauseMs);
    const probability = detector(model);
    hear = async (samples) => { for (const frame of framer(samples)) reply(cutter.push(frame, await probability(frame))); };
    flush = () => reply(cutter.flush());
    reply({ kind: 'ready' });
  } else if (request.kind === 'audio') {
    await hear?.(request.samples);
  } else {
    flush();
    if (request.kind === 'flush') reply({ kind: 'done' });
  }
}

// One at a time: each frame's score depends on the ones before it.
let queue = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<SpeechRequest>) => {
  queue = queue.then(() => handle(data)).catch((error: unknown) => {
    reply({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
  });
};
