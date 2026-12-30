import { getOS } from '../../../services/platform';

/** Whisper, from the smallest to the most accurate. All of them know every dictation language. */
export type SpeechModel = 'tiny' | 'base' | 'small';

/** `bytes` is the size of the two quantized weight files at the pinned revision. */
export const SPEECH_MODELS: Record<SpeechModel, { repository: string; revision: string; bytes: number }> = {
  tiny: { repository: 'onnx-community/whisper-tiny', revision: 'ff4177021cc41f7db950912b73ea4fdf7d01d8e7', bytes: 40_844_231 },
  base: { repository: 'onnx-community/whisper-base', revision: '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c', bytes: 76_894_629 },
  small: { repository: 'onnx-community/whisper-small', revision: '36050c46d777d46dc4b5f43f6d90574fc38f8732', bytes: 249_077_005 },
};

export const modelMiB = (model: SpeechModel): number => Math.round(SPEECH_MODELS[model].bytes / 2 ** 20);

/** A phone or tablet may close a web page that needs as much memory as the largest model does. */
export function availableModels(): SpeechModel[] {
  return ['ios', 'android'].includes(getOS()) ? ['tiny', 'base'] : ['tiny', 'base', 'small'];
}

/** Turns the progress of each file into one percentage of the whole download. */
export function downloadProgress(model: SpeechModel): (file: string, loaded: number) => number {
  const files = new Map<string, number>();
  return (file, loaded) => {
    // The tokenizer and settings are small, and not counted in `bytes`.
    if (file.endsWith('.onnx')) files.set(file, loaded);
    const sum = [...files.values()].reduce((a, b) => a + b, 0);
    return Math.min(100, (100 * sum) / SPEECH_MODELS[model].bytes);
  };
}
