import { describe, expect, it } from 'vitest';
import { createRateLimiter } from '../src/ratelimit';
import { createLruCache } from '../src/cache';
import { createLogger, redact } from '../src/logger';

describe('in-memory rate limiter', () => {
  it('allows up to the limit inside the window and blocks the next hit', () => {
    let t = 0;
    const limiter = createRateLimiter(60_000, 3, () => t);
    expect(limiter.hit('ip-a')).toBe(true);
    expect(limiter.hit('ip-a')).toBe(true);
    expect(limiter.hit('ip-a')).toBe(true);
    expect(limiter.hit('ip-a')).toBe(false);
    expect(limiter.hit('ip-b')).toBe(true);
  });

  it('opens a fresh window after the window elapses', () => {
    let t = 0;
    const limiter = createRateLimiter(60_000, 1, () => t);
    expect(limiter.hit('ip-a')).toBe(true);
    expect(limiter.hit('ip-a')).toBe(false);
    t = 60_000;
    expect(limiter.hit('ip-a')).toBe(true);
  });
});

describe('lru cache', () => {
  it('returns cached values, evicts oldest, and expires', () => {
    let t = 0;
    const cache = createLruCache<string>(2, 1000, () => t);
    cache.set('a', '1');
    cache.set('b', '2');
    expect(cache.get('a')).toBe('1');
    cache.set('c', '3');
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe('1');
    expect(cache.size()).toBe(2);
    expect(cache.stats().hits).toBe(2);
    t = 1001;
    expect(cache.get('a')).toBeUndefined();
  });
});

describe('logger', () => {
  it('logs structured JSON and redacts secret-looking fields', () => {
    const lines: string[] = [];
    const logger = createLogger((line) => lines.push(line));
    logger.write({ level: 'info', event: 'chat.ok', reqId: 'abc', ms: 12, fallback: false });
    const entry = JSON.parse(lines[0] ?? '{}');
    expect(entry.event).toBe('chat.ok');
    expect(entry.reqId).toBe('abc');
    expect(entry.level).toBe('info');

    const redacted = redact({ apiKey: 'secret-value', nested: { session_secret: 'x', ok: 1 } }) as Record<string, unknown>;
    expect(redacted.apiKey).toBe('[redacted]');
    expect((redacted.nested as Record<string, unknown>).session_secret).toBe('[redacted]');
    expect((redacted.nested as Record<string, unknown>).ok).toBe(1);
  });
});
