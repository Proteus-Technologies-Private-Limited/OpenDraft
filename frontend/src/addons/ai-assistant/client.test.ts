import { beforeEach, describe, it, expect, vi } from 'vitest';
import {
  callModel,
  listModels,
  normalizeBaseUrl,
  ollamaToolCalls,
  openaiToolCalls,
  parseJsonActions,
  toolResultMessage,
  type AiSettings,
} from './client';

const platform = vi.hoisted(() => ({ isTauri: vi.fn(() => true), platformFetch: vi.fn() }));
vi.mock('../../services/platform', () => platform);

describe('normalizeBaseUrl', () => {
  it('drops trailing slashes', () => {
    expect(normalizeBaseUrl('http://localhost:11434/')).toBe('http://localhost:11434');
    expect(normalizeBaseUrl('  http://localhost:8080/v1//  ')).toBe('http://localhost:8080/v1');
  });
});

describe('ollamaToolCalls', () => {
  it('reads object arguments', () => {
    expect(ollamaToolCalls([
      { function: { name: 'script_insertDialogue', arguments: { character: 'BEN', text: 'Ciao' } } },
    ])).toEqual([
      { name: 'script_insertDialogue', args: { character: 'BEN', text: 'Ciao' } },
    ]);
  });

  it('reads stringified arguments and skips nameless calls', () => {
    expect(ollamaToolCalls([
      { function: { name: 'editor_setElement', arguments: '{"type":"action"}' } },
      { function: { arguments: {} } },
      null,
    ])).toEqual([
      { name: 'editor_setElement', args: { type: 'action' } },
    ]);
  });

  it('returns nothing for a reply without calls', () => {
    expect(ollamaToolCalls(undefined)).toEqual([]);
    expect(ollamaToolCalls({})).toEqual([]);
  });
});

describe('openaiToolCalls', () => {
  it('reads the OpenAI tool_calls shape, string arguments included', () => {
    expect(openaiToolCalls([
      { id: 'call_1', function: { name: 'script_insertDialogue', arguments: '{"character":"BEN","text":"Ciao"}' } },
    ])).toEqual([
      { name: 'script_insertDialogue', args: { character: 'BEN', text: 'Ciao' } },
    ]);
  });
});

describe('parseJsonActions', () => {
  it('reads tool + args, with or without code fences', () => {
    expect(parseJsonActions('{"tool":"script.insertDialogue","args":{"character":"BEN","text":"Ciao"}}'))
      .toEqual([{ name: 'script.insertDialogue', args: { character: 'BEN', text: 'Ciao' } }]);
    expect(parseJsonActions('```json\n{"tool":"editor.undo"}\n```'))
      .toEqual([{ name: 'editor.undo', args: {} }]);
  });

  it('reads name + arguments', () => {
    expect(parseJsonActions('{"name":"editor_setElement","arguments":{"type":"dialogue"}}'))
      .toEqual([{ name: 'editor_setElement', args: { type: 'dialogue' } }]);
  });

  it('reads a list of actions', () => {
    expect(parseJsonActions(JSON.stringify({
      actions: [
        { tool: 'script.insertDialogue', args: { character: 'BEN', text: 'Ciao' } },
        { tool: 'editor.setElement', args: { type: 'action' } },
      ],
    }))).toHaveLength(2);
  });

  it('ignores prose and malformed JSON', () => {
    expect(parseJsonActions('Certo, lo faccio subito.')).toEqual([]);
    expect(parseJsonActions('{"tool":')).toEqual([]);
    expect(parseJsonActions('{"args":{"x":1}}')).toEqual([]);
  });
});

describe('toolResultMessage', () => {
  it('carries the tool name and the JSON result', () => {
    const message = toolResultMessage('script_insertDialogue', { ok: true, message: 'Fatto.' });
    expect(message.role).toBe('tool');
    expect(message.tool_name).toBe('script_insertDialogue');
    expect(JSON.parse(message.content)).toMatchObject({ ok: true });
  });
});

describe('reaching the server', () => {
  const settings: AiSettings = { provider: 'openai', baseUrl: 'http://192.168.1.20:1234/v1/', model: 'mock-model', apiKey: 'k' };
  const messages = [{ role: 'user' as const, content: 'Hi' }];

  beforeEach(() => {
    platform.isTauri.mockReturnValue(true);
    platform.platformFetch.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('lists the models and asks for text through platformFetch, never the web view', async () => {
    const webView = vi.spyOn(globalThis, 'fetch');
    platform.platformFetch.mockResolvedValueOnce(Response.json({ data: [{ id: 'mock-model' }] }));
    await expect(listModels(settings)).resolves.toEqual(['mock-model']);
    expect(platform.platformFetch).toHaveBeenLastCalledWith('http://192.168.1.20:1234/v1/models',
      expect.objectContaining({ headers: { Authorization: 'Bearer k' }, timeoutSecs: 30 }));

    platform.platformFetch.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'Hello' } }] }));
    await expect(callModel(settings, messages)).resolves.toMatchObject({ content: 'Hello' });
    expect(platform.platformFetch).toHaveBeenLastCalledWith('http://192.168.1.20:1234/v1/chat/completions',
      expect.objectContaining({ method: 'POST', timeoutSecs: 600 }));
    expect(webView).not.toHaveBeenCalled();
  });

  it('says why the app could not connect, for Test connection and for a request', async () => {
    // Tauri rejects with the command's error string, not an Error.
    platform.platformFetch.mockRejectedValue('error sending request: connection refused');
    for (const attempt of [listModels(settings), callModel(settings, messages)]) {
      await expect(attempt).rejects.toThrow(
        /^Could not reach http:\/\/192\.168\.1\.20:1234\/v1\. .*\(error sending request: connection refused\)$/);
    }
  });

  it('points at the CORS settings in a browser, where they are what blocks it', async () => {
    platform.isTauri.mockReturnValue(false);
    platform.platformFetch.mockRejectedValue(new TypeError('Failed to fetch'));
    const failure = listModels(settings);
    await expect(failure).rejects.toThrow(/OLLAMA_ORIGINS/);
    await expect(failure).rejects.toThrow(/LM Studio: turn on Enable CORS/);
  });
});
