import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invoke(...args) }));
vi.mock('./kokoroClient', () => ({ kokoroGenerate: vi.fn(async () => new ArrayBuffer(4)), kokoroVoices: vi.fn() }));

const realtime = vi.hoisted(() => vi.fn());
vi.mock('./openaiRealtime', async (original) => ({ ...await original<object>(), realtimeSpeech: realtime }));

import { AiEngine } from './aiEngine';
import { adjustmentFor } from './delivery';
import { NativeEngine } from './nativeEngine';
import { WebSpeechEngine } from './webSpeechEngine';

const config = {
  apiKeys: { gemini: 'k', openai: 'k', elevenlabs: 'k', azure: 'k' },
  openaiModel: 'gpt-realtime-2.1-mini', elevenlabsModel: 'eleven_v3', geminiModel: 'g', azureRegion: 'eastus',
  compatibleBaseUrl: 'http://127.0.0.1:1/v1', compatibleModel: 'm', compatibleVoices: '',
};
type Provider = 'kokoro' | 'openai' | 'elevenlabs' | 'azure' | 'openai-compatible';

/** An audio element that finishes as soon as it is played. */
class FakeAudio {
  src = ''; preload = ''; playbackRate = 1; volume = 1; currentTime = 0; duration = 1; paused = true;
  onended: (() => void) | null = null;
  play() { played(this); queueMicrotask(() => this.onended?.()); return Promise.resolve(); }
  pause() { /* nothing playing */ }
}
let audio: FakeAudio;
const played = (a: FakeAudio) => { audio = a; };
let bodies: string[];
let timings: { characters: string[]; character_start_times_seconds: number[] } | undefined;

beforeEach(() => {
  bodies = []; timings = undefined;
  vi.stubGlobal('Audio', FakeAudio);
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  vi.stubGlobal('URL', Object.assign(globalThis.URL, { createObjectURL: () => 'blob:clip', revokeObjectURL: () => undefined }));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/voices/list')) {
      return Response.json([
        { ShortName: 'Aria', Locale: 'en-US', StyleList: ['whispering', 'angry'] },
        { ShortName: 'Plain', Locale: 'en-US' },
      ]);
    }
    bodies.push(String(init?.body));
    if (url.includes('elevenlabs')) return Response.json({ audio_base64: 'AAAA', alignment: timings });
    return new Response(new Uint8Array([1]), { headers: { 'Content-Type': 'audio/mpeg' } });
  }));
});
afterEach(() => vi.unstubAllGlobals());

/** Says one line; `adjusting` is the writer's option for voices that cannot act. */
async function say(provider: Provider, voice: string, direction?: string, over: Partial<typeof config> = {}, adjusting = true) {
  const engine = new AiEngine({ ...config, ...over, aiProvider: provider });
  await engine.speak('Go away.', {
    voiceId: `${provider}:${voice}`, rate: 1, pitch: 1, direction, style: direction,
    adjust: adjusting ? adjustmentFor(direction) : undefined, signal: new AbortController().signal,
  });
  return bodies.at(-1);
}

describe('AI voices act on a parenthetical', () => {
  it('Azure: with the style the voice has, inside its SSML', async () => {
    expect(await say('azure', 'Aria', 'whispering')).toContain('<mstts:express-as style="whispering">Go away.</mstts:express-as>');
    expect(audio).toMatchObject({ volume: 1, playbackRate: 1 });
  });

  it('Azure: by how the audio is played when the voice has no such style', async () => {
    expect(await say('azure', 'Plain', 'whispering')).not.toContain('express-as');
    expect(audio.volume).toBeLessThan(0.6);
    await say('azure', 'Plain');
    expect(audio).toMatchObject({ volume: 1, playbackRate: 1 });
  });

  it('ElevenLabs v3: with an audio tag, which older models never see', async () => {
    expect(JSON.parse((await say('elevenlabs', 'x', 'whispering'))!).text).toBe('[whispers] Go away.');
    expect(JSON.parse((await say('elevenlabs', 'x', 'to John'))!).text).toBe('Go away.');
    expect(JSON.parse((await say('elevenlabs', 'x', 'whispering', { elevenlabsModel: 'eleven_multilingual_v2' }))!).text).toBe('Go away.');
    expect(audio.volume).toBeLessThan(0.6);
  });

  it('OpenAI: in words, with playback left alone', async () => {
    realtime.mockResolvedValue({ wav: new ArrayBuffer(100), transcript: 'Go away.' });
    await say('openai', 'marin', 'angry');
    expect(realtime).toHaveBeenCalledWith(expect.objectContaining({ text: 'Go away.', style: 'angry' }));
    expect(audio).toMatchObject({ volume: 1, playbackRate: 1 });
  });

  it('a speech server is asked for the plain line', async () => {
    expect(JSON.parse((await say('openai-compatible', 'alloy', 'angry'))!)).toEqual({ model: 'm', voice: 'alloy', input: 'Go away.', response_format: 'mp3' });
    expect(audio.playbackRate).toBeGreaterThan(1);
  });

  it('voices that cannot act read the line as ever unless the writer asked for more', async () => {
    for (const [provider, voice] of [['kokoro', 'af'], ['azure', 'Plain'], ['openai-compatible', 'alloy']] as const) {
      await say(provider, voice, 'whispering', {}, false);
      expect(audio).toMatchObject({ volume: 1, playbackRate: 1 });
    }
  });

  it('a recording is told about the parenthetical too', async () => {
    const engine = new AiEngine({ ...config, aiProvider: 'elevenlabs' });
    await engine.render('Go away.', { voiceId: 'elevenlabs:x', direction: 'whispering' });
    expect(JSON.parse(bodies[0]).text).toBe('[whispers] Go away.');
  });

  it('Kokoro: by speed and loudness, and only for that line', async () => {
    await say('kokoro', 'af', 'whispering');
    expect(audio.volume).toBeLessThan(0.6);
    expect(audio.playbackRate).toBeLessThan(1);
    await say('kokoro', 'af');
    expect(audio).toMatchObject({ volume: 1, playbackRate: 1 });
  });

  it('keeps the same words said two ways apart in the cache', async () => {
    const engine = new AiEngine({ ...config, aiProvider: 'elevenlabs' });
    const opts = { voiceId: 'elevenlabs:x', rate: 1, pitch: 1, signal: new AbortController().signal };
    await engine.speak('Go.', { ...opts, direction: 'angry' });
    await engine.speak('Go.', { ...opts, direction: 'sadly' });
    await engine.speak('Go.', { ...opts, direction: 'angry' });
    expect(bodies.map((b) => JSON.parse(b).text)).toEqual(['[angry] Go.', '[sad] Go.']);
  });

  it.each([['counted', '[whispers] Go away.'], ['left out', 'Go away.']])(
    'lines the word highlight up with the text when the tag is %s in the timings', async (_name, timed) => {
      timings = { characters: [...timed], character_start_times_seconds: [...timed].map((_c, i) => i) };
      let frame: (() => void) | undefined;
      vi.stubGlobal('requestAnimationFrame', (cb: () => void) => { frame = cb; return 0; });
      const words: string[] = [];
      vi.stubGlobal('Audio', class extends FakeAudio {
        play() { played(this); return Promise.resolve(); }
      });
      vi.resetModules();
      const { AiEngine: Fresh } = await import('./aiEngine');
      const done = new Fresh({ ...config, aiProvider: 'elevenlabs' }).speak('Go away.', {
        voiceId: 'elevenlabs:x', rate: 1, pitch: 1, direction: 'whispering', signal: new AbortController().signal,
        onWord: (s, e) => words.push('Go away.'.slice(s, e)),
      });
      await vi.waitFor(() => expect(frame).toBeDefined());
      audio.currentTime = timed.indexOf('away');
      frame!();
      audio.onended!();
      await done;
      expect(words.at(-1)).toMatch(/^away/);
    });
});

describe('system voices act on a parenthetical', () => {
  const opts = { voiceId: null, rate: 1, pitch: 1, signal: new AbortController().signal };

  it('native engines get another speed and pitch', async () => {
    let id = 0;
    invoke.mockImplementation(async (cmd: string, args?: { id: number }) => {
      if (cmd === 'tts_native_speak') id = args!.id;
      return cmd === 'tts_native_poll' ? [{ id, kind: 'done' }] : undefined;
    });
    await new NativeEngine().speak('Stop!', { ...opts, adjust: adjustmentFor('shouting') });
    const sent = invoke.mock.calls.find(([cmd]) => cmd === 'tts_native_speak')![1];
    expect(sent.pitch).toBeGreaterThan(1);
    expect(sent.rate).toBeGreaterThan(1);
  });

  it('web speech gets loudness as well', async () => {
    const said: { volume: number; rate: number }[] = [];
    class Utterance { volume = 1; rate = 1; pitch = 1; onend?: () => void; }
    vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
    const speechSynthesis = {
      getVoices: () => [{ name: 'A', voiceURI: 'a', lang: 'en' }], cancel() {}, paused: false,
      speak(u: Utterance) { said.push(u); queueMicrotask(() => u.onend?.()); },
    };
    vi.stubGlobal('window', { speechSynthesis, SpeechSynthesisUtterance: Utterance });
    const engine = new WebSpeechEngine();
    await engine.speak('Hush.', { ...opts, adjust: adjustmentFor('whispering') });
    await engine.speak('Hush.', opts);
    expect(said[0].volume).toBeLessThan(0.6);
    expect(said[1]).toMatchObject({ volume: 1, rate: 1 });
  });
});
