import { describe, expect, it } from 'vitest';
import { createLlmClient } from '../src/llm';
import type { LlmMessage } from '../src/prompt';

const messages: LlmMessage[] = [
  { role: 'system', content: 'sys' },
  { role: 'user', content: '<player_input>hi</player_input>' },
];

const output = {
  say: '你好。',
  intent: 'greet',
  affect: 'warm',
  remember: [],
  rumor: null,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const config = { baseUrl: 'https://llm.test/v1', model: 'test-model', apiKey: 'test-key', timeoutMs: 50 };

describe('OpenAI-compatible client', () => {
  it('returns a parsed reply on success', async () => {
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      const sent = JSON.parse(String(init?.body));
      expect(sent.model).toBe('test-model');
      expect(sent.max_tokens).toBe(160);
      return jsonResponse({
        choices: [{ message: { content: JSON.stringify(output) } }],
        usage: { total_tokens: 123 },
      });
    }) as unknown as typeof fetch;

    const client = createLlmClient(config, fetchImpl);
    const result = await client.complete(messages);
    expect(result).toEqual({ ok: true, output, tokens: 123 });
  });

  it('returns timeout when the endpoint does not answer within the deadline', async () => {
    const fetchImpl = ((_url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      })) as unknown as typeof fetch;

    const client = createLlmClient(config, fetchImpl);
    const result = await client.complete(messages);
    expect(result).toEqual({ ok: false, reason: 'timeout' });
  });

  it('maps HTTP errors, network errors and bad payloads to failures', async () => {
    const httpError = (async () => jsonResponse({ error: 'rate limited' }, 429)) as unknown as typeof fetch;
    const networkError = (async () => {
      throw new Error('socket hang up');
    }) as unknown as typeof fetch;
    const badPayload = (async () =>
      jsonResponse({ choices: [{ message: { content: 'not json' } }] })) as unknown as typeof fetch;

    expect(await createLlmClient(config, httpError).complete(messages)).toEqual({ ok: false, reason: 'http' });
    expect(await createLlmClient(config, networkError).complete(messages)).toEqual({ ok: false, reason: 'network' });
    expect(await createLlmClient(config, badPayload).complete(messages)).toEqual({ ok: false, reason: 'parse' });
  });

  it('is unconfigured without credentials and does not call fetch', async () => {
    let called = 0;
    const fetchImpl = (async () => {
      called += 1;
      return jsonResponse({});
    }) as unknown as typeof fetch;
    const client = createLlmClient({ ...config, apiKey: '' }, fetchImpl);
    expect(await client.complete(messages)).toEqual({ ok: false, reason: 'unconfigured' });
    expect(called).toBe(0);
  });
});
