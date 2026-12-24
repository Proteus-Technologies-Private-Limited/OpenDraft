import { describe, expect, it, vi } from 'vitest';
import type { AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { namePrompt, transcribe } from './whisperPrompt';

const encode = (text: string) => [...text].map((letter) => letter.charCodeAt(0));
const read = (tokens: number[]) => String.fromCharCode(...tokens);

describe('namePrompt', () => {
  it('lists the names as text', () => expect(read(namePrompt(['Siobhan', 'Kaelen'], encode))).toBe(' Siobhan, Kaelen.'));
  it('is empty without names', () => expect(namePrompt([], encode)).toEqual([]));
  it('stops at a whole name when the list is long', () => {
    const text = read(namePrompt(Array.from({ length: 80 }, (_, i) => `Name${i}`), encode));
    expect(text.length).toBeLessThanOrEqual(160);
    expect(text).toMatch(/, Name\d+\.$/);
  });
});

describe('transcribe', () => {
  /** A model that answers with its context followed by `said`. */
  const model = (said: string, previous: number | null = 1, silent = false) => {
    const generate = vi.fn(async ({ decoder_input_ids: ids }: { decoder_input_ids: number[] }) =>
      ({ tolist: () => [[...ids, ...encode(said)].map(BigInt)] }));
    const plain = vi.fn(async () => ({ text: 'plain' }));
    return Object.assign(plain, {
      generate,
      processor: async () => ({ input_features: 'features' }),
      tokenizer: {
        encode, decode: (tokens: bigint[]) => read(tokens.map(Number)),
        model: { convert_tokens_to_ids: ([token]: string[]) => [token === '<|nocaptions|>' ? 0 : previous] },
      },
      model: Object.assign(async () => ({ logits: { data: Float32Array.from(silent ? [9, 0] : [0, 9]) } }), {
        generate,
        generation_config: { decoder_start_token_id: 2, no_timestamps_token_id: 5, lang_to_id: { '<|en|>': 3 }, task_to_id: { transcribe: 4 } },
      }),
    });
  };
  const run = (fake: ReturnType<typeof model>, names: string[], language = 'en') =>
    transcribe(fake as unknown as AutomaticSpeechRecognitionPipeline, new Float32Array(1), language, names);

  it('gives the names as context and returns only what was said', async () => {
    const fake = model('Kaelen waits.');
    expect(await run(fake, ['Kaelen'])).toBe('Kaelen waits.');
    expect(fake.generate.mock.lastCall![0].decoder_input_ids).toEqual([1, ...encode(' Kaelen.'), 2, 3, 4, 5]);
    expect(fake).not.toHaveBeenCalled();
  });
  it('does not trust a name heard in a clip without speech', async () => {
    expect(await run(model(' Theodora is a very good man.', 1, true), ['Theodora'])).toBe('plain');
    expect(await run(model(' Thank you.', 1, true), ['Theodora'])).toBe(' Thank you.');
    expect(await run(model(' Theodora waits.'), ['Theodora'])).toBe(' Theodora waits.');
  });
  it('recognises without context when there are no names, no answer or no such language', async () => {
    expect(await run(model('x'), [])).toBe('plain');
    expect(await run(model(' '), ['Kaelen'])).toBe('plain');
    expect(await run(model('x'), ['Kaelen'], 'xx')).toBe('plain');
    expect(await run(model('x', null), ['Kaelen'])).toBe('plain');
  });
});
