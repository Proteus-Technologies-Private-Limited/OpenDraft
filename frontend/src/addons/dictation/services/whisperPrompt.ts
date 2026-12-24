import type { AutomaticSpeechRecognitionPipeline, Tensor } from '@huggingface/transformers';

/**
 * Whisper reads up to half its context as "what was said before", and spells
 * names the way it saw them there. The script's names go in as that text.
 */
const MAX_PROMPT_TOKENS = 160;

interface WhisperTokens {
  decoder_start_token_id: number;
  no_timestamps_token_id: number;
  lang_to_id: Record<string, number>;
  task_to_id: Record<string, number>;
}

/** Tokens of a list of names, cut at a whole name; empty when there are none. */
export function namePrompt(names: readonly string[], encode: (text: string) => number[]): number[] {
  let tokens: number[] = [];
  let list = '';
  for (const name of names) {
    list += list ? `, ${name}` : ` ${name}`;
    const next = encode(`${list}.`);
    if (next.length > MAX_PROMPT_TOKENS) break;
    tokens = next;
  }
  return tokens;
}

/** Recognise a clip, with the script's names as context when there are any. */
export async function transcribe(
  model: AutomaticSpeechRecognitionPipeline, audio: Float32Array, language: string, names: readonly string[],
): Promise<string> {
  const options = { language, task: 'transcribe' };
  const { generation_config: config } = model.model as unknown as { generation_config: WhisperTokens };
  const tokenizer = model.tokenizer;
  const [previous] = tokenizer.model.convert_tokens_to_ids(['<|startofprev|>']);
  const prompt = names.length && previous != null && config.lang_to_id[`<|${language}|>`] != null
    ? namePrompt(names, (text) => tokenizer.encode(text, { add_special_tokens: false })) : [];
  if (prompt.length) {
    const context = [
      previous, ...prompt,
      config.decoder_start_token_id, config.lang_to_id[`<|${language}|>`], config.task_to_id.transcribe, config.no_timestamps_token_id,
    ];
    // The pipeline returns the context along with what was said, so generate here and cut it off.
    const { input_features } = await model.processor(audio);
    const output = await model.model.generate({ inputs: input_features, ...options, decoder_input_ids: context } as never);
    const tokens = (output as Tensor).tolist()[0].slice(context.length) as bigint[];
    const text = tokenizer.decode(tokens, { skip_special_tokens: true });
    if (text.trim()) return text;
  }
  const result = await model(audio, options);
  return (Array.isArray(result) ? result[0] : result).text;
}
