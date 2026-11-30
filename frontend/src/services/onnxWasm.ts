/**
 * The ONNX Runtime engine transformers.js runs models on, bundled with the app.
 *
 * Vite emits the WASM binary as a hashed asset next to the app. Workers point
 * transformers.js at it (`env.backends.onnx.wasm.wasmPaths`) so the runtime
 * never falls back to fetching the engine from a CDN — downloading code at
 * run time is not allowed in the store builds (App Store guideline 2.5.2), and
 * it would not work offline.
 *
 * Used by Table Read's Kokoro worker and Dictation's Whisper worker, and by
 * build-time plugins as `@core/services/onnxWasm`: the package's `exports`
 * map hides `dist/`, so a plugin cannot name the file itself.
 */
import ortWasmUrl from '../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm?url';

/** The bundled engine's URL, as Vite emitted it (relative to the app). */
export const ONNX_WASM_URL: string = ortWasmUrl;

interface OnnxWasmEnv {
  backends: { onnx: { wasm?: { wasmPaths?: unknown; numThreads?: number } } };
}

/**
 * Point transformers.js at the bundled engine, single-threaded (threads need a
 * cross-origin-isolated page, which OpenDraft is not). `base` is where the
 * relative URL resolves from: `self.location.href` in a worker.
 */
export function configureBundledOnnxWasm(env: OnnxWasmEnv, base: string): void {
  const wasm = env.backends.onnx.wasm;
  if (!wasm) return;
  wasm.wasmPaths = { wasm: new URL(ONNX_WASM_URL, base).href };
  wasm.numThreads = 1;
}
