import { Hono } from 'hono';
import { createHash, randomUUID } from 'node:crypto';
import type { Config } from './config';
import type { Store } from './store';
import { dayKey } from './store';
import type { LlmClient } from './llm';
import type { Logger } from './logger';
import { signToken, verifyToken } from './auth';
import { createRateLimiter, type RateLimiter } from './ratelimit';
import { createLruCache, type LruCache } from './cache';
import {
  INTENTS,
  validateChatRequest,
  validateChatOutput,
  type ChatOutput,
  type ChatRequest,
} from './schema';
import { buildMessages } from './prompt';

export const API_VERSION = '0.1.0';

export interface ChatSuccess extends ChatOutput {
  fallback: false;
  cacheHit: boolean;
}

export interface FallbackReply {
  fallback: true;
  reason: 'ip' | 'save' | 'budget' | 'llm' | 'timeout' | 'rate' | 'unconfigured';
}

export interface AppDeps {
  config: Config;
  store: Store;
  llm: LlmClient;
  logger: Logger;
  now?: () => number;
  cache?: LruCache<ChatOutput>;
  limiter?: RateLimiter;
  sessionLimiter?: RateLimiter;
  version?: string;
}

export function cacheKeyFor(req: ChatRequest): string {
  const hash = createHash('sha256').update(req.input).digest('hex');
  return `v1|npc:${req.npcId}|day:${req.day}|pv:${req.promptVersion}|mv:${req.memoryVersion}|k:${req.kind ?? 'chat'}|h:${hash}`;
}

function bearer(header: string | undefined): string | undefined {
  if (!header) return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || undefined;
}

function clientIp(headers: Headers): string {
  const real = headers.get('x-real-ip');
  if (real && real.trim() !== '') return real.trim();
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return 'unknown';
}

export function createApp(deps: AppDeps): Hono {
  const { config, store, llm, logger } = deps;
  const now = deps.now ?? (() => Date.now());
  const cache = deps.cache ?? createLruCache<ChatOutput>(config.cacheMaxEntries, 24 * 60 * 60 * 1000, now);
  const limiter = deps.limiter ?? createRateLimiter(config.ipWindowMs, config.ipWindowMax, now);
  const sessionLimiter =
    deps.sessionLimiter ?? createRateLimiter(config.ipWindowMs, config.ipWindowMax * 2, now);
  const version = deps.version ?? API_VERSION;

  const app = new Hono();

  const corsHeaders = (origin: string | null): Record<string, string> => {
    const headers: Record<string, string> = {
      vary: 'Origin',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    };
    if (origin !== null && origin === config.allowedOrigin) {
      headers['access-control-allow-origin'] = config.allowedOrigin;
      headers['access-control-allow-methods'] = 'GET, POST, OPTIONS';
      headers['access-control-allow-headers'] = 'content-type, authorization';
      headers['access-control-max-age'] = '600';
    }
    return headers;
  };

  const originAllowed = (origin: string | null): boolean =>
    origin === null || origin === config.allowedOrigin;

  app.options('*', (c) => {
    return new Response(null, { status: 204, headers: corsHeaders(c.req.header('origin') ?? null) });
  });

  app.use('*', async (c, next) => {
    await next();
    const headers = corsHeaders(c.req.header('origin') ?? null);
    for (const [key, value] of Object.entries(headers)) c.res.headers.set(key, value);
  });

  app.get('/healthz', (c) => {
    const usage = store.budgetUsage(dayKey(new Date(now())));
    return c.json({
      ok: true,
      version,
      day: dayKey(new Date(now())),
      budgetUsed: usage.req,
    });
  });

  app.post('/session', async (c) => {
    const origin = c.req.header('origin') ?? null;
    if (!originAllowed(origin)) return c.json({ error: 'origin' }, 403);
    const ip = clientIp(c.req.raw.headers);
    if (!sessionLimiter.hit(ip)) return c.json({ error: 'rate' }, 429);
    const issued = signToken({
      secret: config.sessionSecret,
      ip,
      nowSeconds: Math.floor(now() / 1000),
      ttlSeconds: config.tokenTtlSeconds,
    });
    return c.json({ token: issued.token, exp: issued.exp });
  });

  app.post('/chat', async (c) => {
    const started = now();
    const reqId = randomUUID().slice(0, 8);
    const origin = c.req.header('origin') ?? null;
    if (!originAllowed(origin)) return c.json({ error: 'origin' }, 403);

    const auth = verifyToken(bearer(c.req.header('authorization')), {
      secret: config.sessionSecret,
      nowSeconds: Math.floor(started / 1000),
    });
    if (!auth.ok || !auth.payload) {
      logger.write({ level: 'warn', event: 'chat.unauthorized', reqId, status: 401, reason: auth.reason });
      return c.json({ error: 'unauthorized' }, 401);
    }
    const sub = auth.payload.sub;

    const contentLength = Number(c.req.header('content-length') ?? '0');
    if (Number.isFinite(contentLength) && contentLength > 16384) {
      return c.json({ fallback: true, reason: 'invalid', error: 'too_large' }, 413);
    }

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ fallback: true, reason: 'invalid', error: 'json' }, 400);
    }
    const parsed = validateChatRequest(body);
    if (!parsed.ok) {
      logger.write({ level: 'warn', event: 'chat.invalid', reqId, status: 400, reason: parsed.error });
      return c.json({ fallback: true, reason: 'invalid', error: parsed.error }, 400);
    }
    const chatReq = parsed.value;
    const day = dayKey(new Date(started));

    if (!limiter.hit(sub)) {
      store.recordFallback(day);
      logger.write({ level: 'info', event: 'chat.fallback', reqId, npcId: chatReq.npcId, ms: now() - started, fallback: true, reason: 'rate' });
      return c.json({ fallback: true, reason: 'rate' } satisfies FallbackReply, 429);
    }

    const key = cacheKeyFor(chatReq);
    const cached = cache.get(key);
    if (cached) {
      const reply: ChatSuccess = { ...cached, fallback: false, cacheHit: true };
      logger.write({ level: 'info', event: 'chat.cached', reqId, npcId: chatReq.npcId, ms: now() - started, fallback: false, reason: 'cache' });
      return c.json(reply);
    }

    const finishFallback = (reason: FallbackReply['reason'], status: 200 | 429 = 200) => {
      store.recordFallback(day);
      logger.write({ level: 'info', event: 'chat.fallback', reqId, npcId: chatReq.npcId, ms: now() - started, fallback: true, reason });
      return c.json({ fallback: true, reason } satisfies FallbackReply, status);
    };

    if (!store.claimIp(day, sub, config.perIpDailyLimit)) return finishFallback('ip');
    if (!store.claimSave(day, chatReq.saveId, config.perSaveDailyLimit)) return finishFallback('save');
    const claim = store.claimGlobal(day, config.dailyGlobalLimit, config.tokenEstimate, config.tokenHardLimit);
    if (!claim.ok) return finishFallback('budget');

    const result = await llm.complete(buildMessages(chatReq));
    if (!result.ok) {
      if (result.reason === 'unconfigured') return finishFallback('unconfigured');
      return finishFallback(result.reason === 'timeout' ? 'timeout' : 'llm');
    }

    const checked = validateChatOutput(result.output);
    if (!checked.ok) return finishFallback('llm');

    const reply: ChatSuccess = { ...checked.value, fallback: false, cacheHit: false };
    cache.set(key, checked.value);
    logger.write({ level: 'info', event: 'chat.ok', reqId, npcId: chatReq.npcId, ms: now() - started, fallback: false });
    return c.json(reply);
  });

  app.onError((err, c) => {
    logger.write({ level: 'error', event: 'server.error', reason: err.name });
    return c.json({ fallback: true, reason: 'error' }, 500);
  });

  return app;
}

export { INTENTS };
