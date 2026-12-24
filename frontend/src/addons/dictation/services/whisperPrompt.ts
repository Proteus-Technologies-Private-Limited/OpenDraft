import { Tensor, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

/**
 * Whisper reads up to half its context as "what was said before", and spells
 * names the way it saw them there. The script's names go in as that text.
 */
const MAX_PROMPT_TOKENS = 160;
/** Speech scored at most 0.33 and noise or silence at least 0.62 on test clips. */
const NO_SPEECH = 0.5;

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
    // On a clip with nobody speaking, the model can answer with a name from its context.
    if (text.trim() && !(mentions(text, names) && await isSilent(model, input_features, config.decoder_start_token_id))) return text;
  }
  const result = await model(audio, options);
  return (Array.isArray(result) ? result[0] : result).text;
}

function mentions(text: string, names: readonly string[]): boolean {
  const heard = new Set(text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu));
  return names.some((name) => (name.toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu) ?? []).some((word) => heard.has(word)));
}

/** Whether Whisper itself, asked without any context, hears no speech in the clip. */
async function isSilent(model: AutomaticSpeechRecognitionPipeline, features: unknown, start: number): Promise<boolean> {
  const [token] = model.tokenizer.model.convert_tokens_to_ids(['<|nocaptions|>']);
  if (token == null) return false;
  const output = await model.model({
    input_features: features, decoder_input_ids: new Tensor('int64', BigInt64Array.from([BigInt(start)]), [1, 1]),
  }) as { logits: Tensor };
  const logits = output.logits.data as Float32Array;
  const top = logits.reduce((a, b) => Math.max(a, b), -Infinity);
  const total = logits.reduce((sum, value) => sum + Math.exp(value - top), 0);
  return Math.exp(logits[token] - top) / total > NO_SPEECH;
}
