import { describe, expect, it } from 'vitest';
import {
  CLIENT_COOLDOWN_MS,
  LlmClient,
  createLlmClient,
  envApiBase,
  parseFallback,
  sanitizeInput,
  validateClientReply,
  type ClientChatRequest,
} from '../../src/ai/apiClient';

function request(overrides: Partial<ClientChatRequest> = {}): ClientChatRequest {
  return {
    npcId: 'alan',
    saveId: 's1_0',
    day: 1,
    promptVersion: 'v1',
    memoryVersion: 'm2',
    input: '你好',
    compactState: { world: '', persona: '', memory: '', relations: '', rumor: '' },
    ...overrides,
  };
}

const VALID_REPLY = {
  say: '你好。',
  intent: 'greet',
  affect: 'warm',
  remember: ['农场主来了'],
  rumor: null,
  promise: null,
  defense: null,
  fallback: false,
  cacheHit: false,
};

function okJson(value: unknown): Response {
  return { ok: true, status: 200, json: async () => value } as unknown as Response;
}

function errorResponse(status: number): Response {
  return { ok: false, status, json: async () => ({}) } as unknown as Response;
}

describe('客户端输出 schema 校验', () => {
  it('accepts a valid reply with optional promise and defense', () => {
    const result = validateClientReply({
      ...VALID_REPLY,
      promise: { target_day: 3, item: 'potato', to_npc: 'alan' },
      defense: 'deny',
      rumor: { subject: 'alan', claim: '桥要修了', confidence: 0.6 },
    });
    expect(result.ok).toBe(true);
    expect(result.reply?.promise?.target_day).toBe(3);
    expect(result.reply?.defense).toBe('deny');
    expect(result.reply?.rumor?.confidence).toBe(0.6);
  });

  it('rejects oversized or out-of-enum output', () => {
    expect(validateClientReply(null).ok).toBe(false);
    expect(validateClientReply({ ...VALID_REPLY, say: 'x'.repeat(161) }).ok).toBe(false);
    expect(validateClientReply({ ...VALID_REPLY, intent: 'dance' }).ok).toBe(false);
    expect(validateClientReply({ ...VALID_REPLY, affect: 'happy' }).ok).toBe(false);
    expect(validateClientReply({ ...VALID_REPLY, remember: ['a', 'b', 'c'] }).ok).toBe(false);
    expect(validateClientReply({ ...VALID_REPLY, remember: ['x'.repeat(41)] }).ok).toBe(false);
    expect(validateClientReply({ ...VALID_REPLY, rumor: { subject: 'a', claim: 'b', confidence: 0.1 } }).ok).toBe(false);
    expect(validateClientReply({ ...VALID_REPLY, promise: { target_day: 0, item: 'x', to_npc: 'alan' } }).ok).toBe(false);
    expect(validateClientReply({ ...VALID_REPLY, promise: { target_day: 2, item: '', to_npc: 'alan' } }).ok).toBe(false);
    expect(validateClientReply({ ...VALID_REPLY, defense: 'shout' }).ok).toBe(false);
  });

  it('detects server fallback envelopes and sanitizes input', () => {
    expect(parseFallback({ fallback: true, reason: 'budget' })).toEqual({ fallback: true, reason: 'budget' });
    expect(parseFallback({ fallback: true })).toEqual({ fallback: true, reason: 'llm' });
    expect(parseFallback({ say: 'x' })).toBeNull();
    expect(sanitizeInput('  你\u200b好\u0000  世界  ', 4)).toBe('你好 世');
    expect(sanitizeInput('a\u202eb')).toBe('ab');
  });
});

describe('LlmClient 会话与请求', () => {
  it('stays unconfigured without a base url', async () => {
    const client = new LlmClient();
    expect(client.configured).toBe(false);
    expect(envApiBase()).toBe('');
    expect(createLlmClient().configured).toBe(false);
    expect(await client.chat(request())).toEqual({ ok: false, reason: 'unconfigured' });
  });

  it('gets a session token once and sends it to /chat', async () => {
    let now = 1_700_000_000_000;
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith('/session')) return okJson({ token: 'tok-1', exp: Math.floor(now / 1000) + 900 });
      return okJson(VALID_REPLY);
    }) as unknown as typeof fetch;
    const client = new LlmClient({ baseUrl: 'https://example.test/api/', fetchImpl, now: () => now });
    const first = await client.chat(request());
    const second = await client.chat(request({ input: '第二句' }));
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(calls.filter((call) => call.url.endsWith('/session'))).toHaveLength(1);
    expect(calls[1].url).toBe('https://example.test/api/chat');
    expect((calls[1].init?.headers as Record<string, string>).Authorization).toBe('Bearer tok-1');
    expect(JSON.parse(calls[1].init?.body as string).input).toBe('你好');
    now += 900 * 1000;
    await client.chat(request({ input: '第三句' }));
    expect(calls.filter((call) => call.url.endsWith('/session'))).toHaveLength(2);
  });

  it('returns the server fallback reason without throwing', async () => {
    const fetchImpl = (async (url: string) => {
      if (url.endsWith('/session')) return okJson({ token: 't', exp: 2_000_000_000 });
      return okJson({ fallback: true, reason: 'budget' });
    }) as unknown as typeof fetch;
    const client = new LlmClient({ baseUrl: 'https://example.test', fetchImpl });
    expect(await client.chat(request())).toEqual({ ok: false, reason: 'budget' });
  });

  it('marks cache hits from the server', async () => {
    const fetchImpl = (async (url: string) => {
      if (url.endsWith('/session')) return okJson({ token: 't', exp: 2_000_000_000 });
      return okJson({ ...VALID_REPLY, cacheHit: true });
    }) as unknown as typeof fetch;
    const client = new LlmClient({ baseUrl: 'https://example.test', fetchImpl });
    const result = await client.chat(request());
    expect(result.ok && result.cacheHit).toBe(true);
  });

  it('fails over on HTTP errors', async () => {
    const fetchImpl = (async () => errorResponse(500)) as unknown as typeof fetch;
    const client = new LlmClient({ baseUrl: 'https://example.test', fetchImpl });
    expect(await client.chat(request())).toEqual({ ok: false, reason: 'llm' });
  });

  it('aborts after the 3 second timeout', async () => {
    const fetchImpl = ((_url: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      })) as unknown as typeof fetch;
    const client = new LlmClient({ baseUrl: 'https://example.test', fetchImpl, timeoutMs: 10 });
    expect(await client.chat(request())).toEqual({ ok: false, reason: 'timeout' });
  });

  it('enters a 10 minute template-only cooldown after two schema failures', async () => {
    let now = 1_700_000_000_000;
    let chatCalls = 0;
    const fetchImpl = (async (url: string) => {
      if (url.endsWith('/session')) return okJson({ token: 't', exp: 2_000_000_000 });
      chatCalls += 1;
      return okJson({ say: '' });
    }) as unknown as typeof fetch;
    const client = new LlmClient({
      baseUrl: 'https://example.test',
      fetchImpl,
      now: () => now,
    });
    expect(await client.chat(request())).toEqual({ ok: false, reason: 'schema' });
    expect(client.inCooldown()).toBe(false);
    expect(await client.chat(request())).toEqual({ ok: false, reason: 'schema' });
    expect(client.inCooldown()).toBe(true);
    expect(await client.chat(request())).toEqual({ ok: false, reason: 'cooldown' });
    expect(chatCalls).toBe(2);
    now += CLIENT_COOLDOWN_MS;
    expect(client.inCooldown()).toBe(false);
  });
});
