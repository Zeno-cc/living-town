import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS, migrateChain, parseSave, SaveError } from '../../src/sim/save';
import { registerMigrations } from '../../src/save/migrations';
import { loadGame, saveGame, type StorageLike } from '../../src/save/storage';
import type { SaveV2, SaveV1, SaveV4 } from '../../src/sim/state';

function readFixture(name: string): string {
  return readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');
}

class MemoryStorage implements StorageLike {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.has(key) ? (this.data.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

beforeEach(() => {
  registerMigrations();
});

describe('migration chain', () => {
  it('registers the v0 to v1 migration', () => {
    expect(typeof MIGRATIONS[0]).toBe('function');
  });

  it('migrates the frozen v0 fixture into a valid v4 save', () => {
    const raw = readFixture('save-v0.json');
    const migrated = parseSave(raw);
    const fixtureV3 = JSON.parse(readFixture('save-v4.json')) as SaveV4;
    expect(migrated).toEqual(fixtureV3);
  });

  it('migrates the frozen v1 fixture into a valid v4 save', () => {
    const raw = readFixture('save-v1.json');
    const migrated = parseSave(raw);
    const fixtureV3 = JSON.parse(readFixture('save-v4.json')) as SaveV4;
    expect(migrated).toEqual(fixtureV3);
  });

  it('migrates the frozen v2 fixture into a valid v4 save with empty M2 defaults', () => {
    const raw = readFixture('save-v2.json');
    const migrated = parseSave(raw);
    const fixtureV3 = JSON.parse(readFixture('save-v4.json')) as SaveV4;
    expect(migrated).toEqual(fixtureV3);
    expect(migrated.board).toEqual({ cards: [], questions: [] });
    expect(migrated.memories).toEqual({});
    expect(migrated.porch.resolved).toBe(false);
  });

  it('registers the v2 to v3 migration', () => {
    expect(typeof MIGRATIONS[2]).toBe('function');
  });

  it('registers the v1 to v2 migration', () => {
    expect(typeof MIGRATIONS[1]).toBe('function');
  });

  it('clamps v0 hour values into the day window', () => {
    const base = JSON.parse(readFixture('save-v0.json')) as Record<string, unknown>;
    const early = parseSave(JSON.stringify({ ...base, hour: 2 }));
    expect(early.minutes).toBe(360);
    const late = parseSave(JSON.stringify({ ...base, hour: 30 }));
    expect(late.minutes).toBe(1440);
    const nan = migrateChain({ ...base, hour: Number.NaN }) as SaveV2;
    expect(nan.minutes).toBe(360);
  });

  it('rejects v0 saves without an hour or bag', () => {
    const base = JSON.parse(readFixture('save-v0.json')) as Record<string, unknown>;
    expect(() => migrateChain({ ...base, hour: 'noon' })).toThrow(SaveError);
    expect(() => migrateChain({ ...base, hour: null })).toThrow(SaveError);
    expect(() => migrateChain({ ...base, bag: 'none' })).toThrow(SaveError);
  });

  it('round-trips the frozen v1 fixture through storage', () => {
    const storage = new MemoryStorage();
    const v1 = parseSave(readFixture('save-v1.json'));
    saveGame(storage, v1);
    const loaded = loadGame(storage);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.state).toEqual(v1);
      expect(loaded.state.tiles[100].crop?.crop).toBe('parsnip');
    }
  });

  it('re-seeding registrations is idempotent', () => {
    const first = MIGRATIONS[0];
    registerMigrations();
    expect(MIGRATIONS[0]).toBe(first);
  });
});
