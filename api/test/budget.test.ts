import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dayKey, openStore } from '../src/store';

describe('sqlite day counters', () => {
  it('enforces the per-IP daily limit atomically', () => {
    const store = openStore(':memory:');
    const day = '2026-01-01';
    expect(store.claimIp(day, 'hash-a', 3)).toBe(true);
    expect(store.claimIp(day, 'hash-a', 3)).toBe(true);
    expect(store.claimIp(day, 'hash-a', 3)).toBe(true);
    expect(store.claimIp(day, 'hash-a', 3)).toBe(false);
    expect(store.claimIp(day, 'hash-b', 3)).toBe(true);
    expect(store.claimIp('2026-01-02', 'hash-a', 3)).toBe(true);
    store.close();
  });

  it('enforces the per-save daily limit', () => {
    const store = openStore(':memory:');
    const day = '2026-01-01';
    for (let i = 0; i < 8; i += 1) expect(store.claimSave(day, 'save-1', 8)).toBe(true);
    expect(store.claimSave(day, 'save-1', 8)).toBe(false);
    expect(store.claimSave(day, 'save-2', 8)).toBe(true);
    store.close();
  });

  it('enforces the global request and token budget', () => {
    const store = openStore(':memory:');
    const day = '2026-01-01';
    for (let i = 0; i < 1200; i += 1) {
      expect(store.claimGlobal(day, 1200, 0, 10000).ok).toBe(true);
    }
    expect(store.claimGlobal(day, 1200, 0, 10000).ok).toBe(false);
    expect(store.budgetUsage(day).req).toBe(1200);

    const tokenStore = openStore(':memory:');
    expect(tokenStore.claimGlobal(day, 1200, 8, 10000).ok).toBe(true);
    tokenStore.close();
    store.close();
  });

  it('trips the token budget when usage is 9999 and the next call needs 1000', () => {
    const store = openStore(':memory:');
    const day = '2026-01-01';
    const first = store.claimGlobal(day, 1200, 9999, 10000);
    expect(first.ok).toBe(true);
    const second = store.claimGlobal(day, 1200, 8, 10000);
    expect(second.ok).toBe(false);
    store.close();
  });

  it('keeps counters across reopen and records fallbacks', () => {
    const dir = mkdtempSync(join(tmpdir(), 'living-town-api-'));
    const path = join(dir, 'api.sqlite');
    const day = '2026-01-01';
    const first = openStore(path);
    expect(first.claimIp(day, 'hash-a', 30)).toBe(true);
    first.recordFallback(day);
    first.close();

    const second = openStore(path);
    expect(second.budgetUsage(day).fallback).toBe(1);
    const reopened = openStore(path);
    reopened.close();
    second.close();
  });

  it('formats the day key as a UTC date', () => {
    expect(dayKey(new Date('2026-03-04T23:59:59Z'))).toBe('2026-03-04');
  });
});
