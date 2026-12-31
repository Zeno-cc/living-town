import { afterEach, describe, expect, it } from 'vitest';
import {
  MIGRATIONS,
  MAX_SAVE_BYTES,
  SaveError,
  canonicalJson,
  computeChecksum,
  createNewSave,
  fnv1a,
  migrateChain,
  parseSave,
  serializeSave,
  stateHash,
  validateSave,
  type ValidationIssue,
} from '../../src/sim/save';
import type { SaveV5 } from '../../src/sim/state';

function validSave(): SaveV5 {
  return createNewSave(12345, 1700000000000);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function issuePaths(issues: ValidationIssue[]): string[] {
  return issues.map((issue) => issue.path);
}

afterEach(() => {
  delete MIGRATIONS[0];
  delete MIGRATIONS[1];
  delete MIGRATIONS[2];
  delete MIGRATIONS[3];
  delete MIGRATIONS[4];
});

describe('fnv1a', () => {
  it('matches known 32-bit FNV-1a vectors', () => {
    expect(fnv1a('')).toBe('811c9dc5');
    expect(fnv1a('hello')).toBe('4f9f2cab');
    expect(fnv1a('a')).toBe('e40c292c');
  });

  it('handles non-ASCII input deterministically', () => {
    expect(fnv1a('春分镇')).toBe(fnv1a('春分镇'));
    expect(fnv1a('春分镇')).toHaveLength(8);
  });
});

describe('canonicalJson', () => {
  it('is independent of object key order', () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
  });

  it('handles nested objects, arrays, null and undefined', () => {
    expect(canonicalJson({ a: [1, null, 'x'], b: { d: true, c: undefined } })).toBe(
      '{"a":[1,null,"x"],"b":{"d":true}}',
    );
    expect(canonicalJson(null)).toBe('null');
    expect(canonicalJson(undefined)).toBe('null');
    expect(canonicalJson([undefined])).toBe('[null]');
    expect(canonicalJson(7)).toBe('7');
  });
});

describe('createNewSave', () => {
  it('creates a day-1 save with a valid checksum', () => {
    const save = validSave();
    expect(save.version).toBe(5);
    expect(save.day).toBe(1);
    expect(save.minutes).toBe(360);
    expect(save.energy).toBe(100);
    expect(save.gold).toBe(500);
    expect(save.tiles).toEqual({});
    expect(save.inventory).toEqual([{ item: 'parsnip_seed', count: 6 }]);
    expect(save.checksum).toBe(computeChecksum(save));
    expect(validateSave(save)).toEqual([]);
  });

  it('is deterministic for the same seed and timestamp', () => {
    expect(stateHash(createNewSave(7, 99))).toBe(stateHash(createNewSave(7, 99)));
    expect(stateHash(createNewSave(7, 99))).not.toBe(stateHash(createNewSave(8, 99)));
  });

  it('stays well under the 256 KB budget', () => {
    expect(serializeSave(validSave()).length).toBeLessThan(MAX_SAVE_BYTES);
  });
});

describe('computeChecksum', () => {
  it('changes when any persisted field changes', () => {
    const base = validSave();
    const mutated = clone(base);
    mutated.gold += 1;
    expect(computeChecksum(mutated)).not.toBe(base.checksum);
  });

  it('ignores the checksum field itself', () => {
    const base = validSave();
    const other = { ...base, checksum: 'ffffffff' };
    expect(computeChecksum(other)).toBe(base.checksum);
  });
});

describe('validateSave', () => {
  it('accepts a full save with tiles, npcs, rumors and quests', () => {
    const save = validSave();
    save.tiles[100] = {
      kind: 'soil',
      tilled: true,
      watered: false,
      decor: 2,
      crop: { crop: 'parsnip', stage: 1, daysGrown: 2 },
    };
    save.npcs.alan = {
      id: 'alan',
      x: 10,
      y: 20,
      facing: 'left',
      hearts: 3,
      lastGiftDay: 2,
      met: true,
    };
    save.rumors = [
      {
        id: 'r1',
        subject: 'player',
        claim: '他把桥卖了',
        detail: { number: 3, degree: '不少' },
        valence: -1,
        confidence: 0.7,
        source: 'alan',
        ttl: 3,
        path: [{ from: 'alan', to: 'player', day: 2 }],
        refs: ['e_2_1'],
      },
    ];
    save.quests = [{ id: 'q1', state: 'offered' }];
    save.flags.shipped = 3;
    expect(validateSave(save)).toEqual([]);
  });

  it('reports non-object input', () => {
    expect(issuePaths(validateSave(null))).toEqual(['']);
    expect(issuePaths(validateSave([]))).toEqual(['']);
  });

  it('reports top-level field failures', () => {
    const save = clone(validSave()) as Record<string, unknown>;
    save.version = 1;
    save.seed = -1;
    save.day = 0;
    save.minutes = 100;
    save.gold = '10';
    save.energy = 200;
    save.player = null;
    save.tiles = [];
    save.inventory = [{ item: '', count: 1 }];
    save.flags = { bad: 'x' };
    save.npcs = { bad: { id: 'bad' } };
    save.rumors = [{}];
    save.quests = [{ id: 'q', state: 'nope' }];
    save.savedAt = Number.NaN;
    save.checksum = 'XYZ';

    const paths = issuePaths(validateSave(save));
    expect(paths).toContain('version');
    expect(paths).toContain('seed');
    expect(paths).toContain('day');
    expect(paths).toContain('minutes');
    expect(paths).toContain('gold');
    expect(paths).toContain('energy');
    expect(paths).toContain('player');
    expect(paths).toContain('tiles');
    expect(paths).toContain('inventory');
    expect(paths).toContain('flags.bad');
    expect(paths).toContain('npcs.bad');
    expect(paths).toContain('rumors');
    expect(paths).toContain('quests.0');
    expect(paths).toContain('savedAt');
    expect(paths).toContain('checksum');
  });

  it('validates player fields', () => {
    const save = clone(validSave());
    save.player = { x: 'a' as unknown as number, y: 'b' as unknown as number, facing: 'north' as never };
    const paths = issuePaths(validateSave(save));
    expect(paths).toContain('player.x');
    expect(paths).toContain('player.y');
    expect(paths).toContain('player.facing');
  });

  it('validates tile keys and tile state', () => {
    const save = clone(validSave()) as unknown as {
      tiles: Record<string, unknown>;
    };
    save.tiles = {
      abc: {},
      '-1': {},
      '40000': {},
      1: { kind: 4 },
      2: { tilled: 'yes' },
      3: { watered: 1 },
      4: { decor: 1.5 },
      5: { crop: { crop: 'parsnip', stage: 9, daysGrown: 1 } },
      6: { crop: 'parsnip' },
    };
    const paths = issuePaths(validateSave(save));
    expect(paths).toContain('tiles.abc');
    expect(paths).toContain('tiles.-1');
    expect(paths).toContain('tiles.40000');
    expect(paths).toContain('tiles.1');
    expect(paths).toContain('tiles.2');
    expect(paths).toContain('tiles.3');
    expect(paths).toContain('tiles.4');
    expect(paths).toContain('tiles.5');
    expect(paths).toContain('tiles.6');
  });

  it('rejects non-array inventory and quest entries with missing ids', () => {
    const save = clone(validSave()) as unknown as Record<string, unknown>;
    save.inventory = 'none';
    save.quests = [{ state: 'done' }];
    const paths = issuePaths(validateSave(save));
    expect(paths).toContain('inventory');
    expect(paths).toContain('quests.0');
  });

  it('accepts every quest status', () => {
    const save = clone(validSave());
    save.quests = [
      { id: 'a', state: 'offered' },
      { id: 'b', state: 'active' },
      { id: 'c', state: 'done' },
    ];
    expect(validateSave(save)).toEqual([]);
  });
});

describe('migrateChain', () => {
  it('passes through the current version untouched', () => {
    const save = validSave();
    expect(migrateChain(save)).toEqual(save);
  });

  it('rejects non-objects and invalid versions', () => {
    expect(() => migrateChain(null)).toThrow(SaveError);
    expect(() => migrateChain({})).toThrow(/no valid version/);
    expect(() => migrateChain({ version: 1.5 })).toThrow(/no valid version/);
    expect(() => migrateChain({ version: -1 })).toThrow(/no valid version/);
  });

  it('rejects saves from future versions', () => {
    expect(() => migrateChain({ version: 6 })).toThrow(/newer than supported/);
  });

  it('throws when no migration exists for an old version', () => {
    expect(() => migrateChain({ version: 0 })).toThrow(/no migration from version 0/);
  });

  it('runs registered migrations in order', () => {
    MIGRATIONS[0] = (raw) => ({ ...raw, version: 1, day: 1, migratedFrom0: true });
    MIGRATIONS[1] = (raw) => ({ ...raw, version: 2, migratedFrom1: true });
    MIGRATIONS[2] = (raw) => ({ ...raw, version: 3, migratedFrom2: true });
    MIGRATIONS[3] = (raw) => ({ ...raw, version: 4, migratedFrom3: true });
    MIGRATIONS[4] = (raw) => ({ ...raw, version: 5, migratedFrom4: true });
    const result = migrateChain({ version: 0, seed: 5 }) as unknown as Record<string, unknown>;
    expect(result.version).toBe(5);
    expect(result.migratedFrom0).toBe(true);
    expect(result.migratedFrom1).toBe(true);
    expect(result.migratedFrom2).toBe(true);
    expect(result.migratedFrom3).toBe(true);
    expect(result.migratedFrom4).toBe(true);
  });

  it('adds v2 default fields when migrating a v1 save', () => {
    MIGRATIONS[1] = (raw) => ({ ...raw, version: 2, lights: {}, fund: { donations: {}, built: [] }, records: [] });
    MIGRATIONS[2] = (raw) => ({ ...raw, version: 3, porch: { resolved: false, choice: null, slip: false, knocked: false } });
    MIGRATIONS[3] = (raw) => ({ ...raw, version: 4, commitments: [], defense: { log: [] } });
    MIGRATIONS[4] = (raw) => ({ ...raw, version: 5, townlog: { seeds: [], spreadLog: {} } });
    const result = migrateChain({ version: 1, seed: 5 }) as unknown as Record<string, unknown>;
    expect(result.version).toBe(5);
    expect(result.lights).toEqual({});
    expect(result.porch).toEqual({ resolved: false, choice: null, slip: false, knocked: false });
  });

  it('rejects migrations that do not advance the version', () => {
    MIGRATIONS[0] = (raw) => ({ ...raw, version: 0 });
    expect(() => migrateChain({ version: 0 })).toThrow(/did not advance/);
    MIGRATIONS[0] = (raw) => ({ ...raw, version: 'one' });
    expect(() => migrateChain({ version: 0 })).toThrow(/did not advance/);
  });
});

describe('serializeSave and parseSave', () => {
  it('round-trips a save and verifies its checksum', () => {
    const save = validSave();
    save.tiles[42] = { tilled: true, watered: true };
    save.checksum = computeChecksum(save);
    const parsed = parseSave(serializeSave(save));
    expect(parsed).toEqual(save);
  });

  it('recomputes a stale checksum on serialize', () => {
    const save = validSave();
    save.checksum = 'deadbeef';
    const parsed = parseSave(serializeSave(save));
    expect(parsed.checksum).toBe(computeChecksum(save));
  });

  it('throws on invalid JSON', () => {
    expect(() => parseSave('{not json')).toThrow(/not valid JSON/);
  });

  it('throws on a tampered field', () => {
    const save = clone(validSave());
    save.gold += 100;
    expect(() => parseSave(JSON.stringify(save))).toThrow(/checksum mismatch/);
  });

  it('throws on an invalid save before checksum verification', () => {
    const save = clone(validSave()) as Record<string, unknown>;
    save.day = 0;
    expect(() => parseSave(JSON.stringify(save))).toThrow(/invalid save: day/);
  });

  it('surfaces the first validation issues', () => {
    const save = clone(validSave()) as Record<string, unknown>;
    save.day = 0;
    save.gold = 'x';
    save.energy = -1;
    save.savedAt = 'now';
    try {
      parseSave(JSON.stringify(save));
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(SaveError);
      expect((error as Error).message).toContain('day:');
    }
  });
});
