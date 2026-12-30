import { describe, expect, it } from 'vitest';
import { createNewSave } from '../../src/sim/save';
import type { GameState } from '../../src/sim/state';
import {
  BACKUP_KEY,
  SAVE_KEY,
  StorageError,
  TMP_KEY,
  clearSave,
  exportSave,
  loadGame,
  saveGame,
  type StorageLike,
} from '../../src/save/storage';

class FakeStorage implements StorageLike {
  readonly data = new Map<string, string>();
  failOnSet: string | null = null;
  failOnGet: string | null = null;
  failOnRemove: string | null = null;
  corruptSet: string | null = null;

  getItem(key: string): string | null {
    if (this.failOnGet === key) throw new Error('read exploded');
    return this.data.has(key) ? (this.data.get(key) as string) : null;
  }

  setItem(key: string, value: string): void {
    if (this.failOnSet === key) throw new Error('quota exceeded');
    this.data.set(key, this.corruptSet === key ? `${value.slice(0, -1)}X` : value);
    if (this.corruptSet === key) this.corruptSet = null;
  }

  removeItem(key: string): void {
    if (this.failOnRemove === key) throw new Error('remove exploded');
    this.data.delete(key);
  }
}

function fresh(gold = 500): GameState {
  const state = createNewSave(5, 1000);
  state.gold = gold;
  return state;
}

describe('saveGame', () => {
  it('writes the main slot, verifies tmp and clears tmp afterwards', () => {
    const storage = new FakeStorage();
    saveGame(storage, fresh());
    expect(storage.data.has(SAVE_KEY)).toBe(true);
    expect(storage.data.has(TMP_KEY)).toBe(false);
    expect(storage.data.has(BACKUP_KEY)).toBe(false);
    const loaded = loadGame(storage);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) expect(loaded.state.gold).toBe(500);
  });

  it('keeps the previous save in :bak on overwrite', () => {
    const storage = new FakeStorage();
    saveGame(storage, fresh(500));
    saveGame(storage, fresh(777));
    expect(storage.data.has(BACKUP_KEY)).toBe(true);
    const main = loadGame(storage);
    const backup = loadGame(storage, { backup: true });
    expect(main.ok && main.state.gold).toBe(777);
    expect(backup.ok && backup.state.gold).toBe(500);
  });

  it('throws StorageError when the tmp write fails', () => {
    const storage = new FakeStorage();
    storage.failOnSet = TMP_KEY;
    expect(() => saveGame(storage, fresh())).toThrow(StorageError);
    expect(storage.data.has(SAVE_KEY)).toBe(false);
  });

  it('throws StorageError when tmp verification fails', () => {
    const storage = new FakeStorage();
    storage.corruptSet = TMP_KEY;
    expect(() => saveGame(storage, fresh())).toThrow(/tmp save verify failed/);
    expect(storage.data.has(SAVE_KEY)).toBe(false);
  });

  it('throws StorageError when the backup write fails', () => {
    const storage = new FakeStorage();
    saveGame(storage, fresh(500));
    storage.failOnSet = BACKUP_KEY;
    expect(() => saveGame(storage, fresh(999))).toThrow(StorageError);
    const loaded = loadGame(storage);
    expect(loaded.ok && loaded.state.gold).toBe(500);
  });

  it('restores the previous save when the main write fails', () => {
    const storage = new FakeStorage();
    saveGame(storage, fresh(500));
    storage.failOnSet = SAVE_KEY;
    expect(() => saveGame(storage, fresh(999))).toThrow(StorageError);
    storage.failOnSet = null;
    const loaded = loadGame(storage);
    expect(loaded.ok && loaded.state.gold).toBe(500);
  });

  it('restores the previous save when main read-back fails verification', () => {
    const storage = new FakeStorage();
    saveGame(storage, fresh(500));
    storage.corruptSet = SAVE_KEY;
    expect(() => saveGame(storage, fresh(999))).toThrow(StorageError);
    const loaded = loadGame(storage);
    expect(loaded.ok && loaded.state.gold).toBe(500);
  });

  it('throws when clearing tmp fails after a successful write', () => {
    const storage = new FakeStorage();
    storage.failOnRemove = TMP_KEY;
    expect(() => saveGame(storage, fresh())).toThrow(/failed to clear tmp save/);
    expect(storage.data.has(SAVE_KEY)).toBe(true);
  });

  it('throws when reading the main slot fails', () => {
    const storage = new FakeStorage();
    storage.failOnGet = SAVE_KEY;
    expect(() => saveGame(storage, fresh())).toThrow(/failed to read main save/);
  });
});

describe('loadGame', () => {
  it('reports an empty slot without touching storage', () => {
    const storage = new FakeStorage();
    const result = loadGame(storage);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('no save');
      expect(result.raw).toBeNull();
      expect(result.backup).toBeNull();
    }
    expect(storage.data.size).toBe(0);
  });

  it('keeps the corrupted save intact and exposes it for export', () => {
    const storage = new FakeStorage();
    saveGame(storage, fresh(500));
    saveGame(storage, fresh(700));
    storage.data.set(SAVE_KEY, '{"version":1,"broken":true}');
    const result = loadGame(storage);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toMatch(/invalid save/);
      expect(result.raw).toBe('{"version":1,"broken":true}');
      expect(result.backup).not.toBeNull();
    }
    expect(storage.data.get(SAVE_KEY)).toBe('{"version":1,"broken":true}');
    expect(exportSave(storage)).toBe('{"version":1,"broken":true}');
  });

  it('loads the backup slot on request', () => {
    const storage = new FakeStorage();
    saveGame(storage, fresh(500));
    saveGame(storage, fresh(700));
    storage.data.set(SAVE_KEY, 'not json');
    const result = loadGame(storage, { backup: true });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.source).toBe('backup');
      expect(result.state.gold).toBe(500);
    }
  });

  it('reports a missing backup slot', () => {
    const storage = new FakeStorage();
    const result = loadGame(storage, { backup: true });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('no backup save');
      expect(result.backup).toBeNull();
    }
  });

  it('reports a corrupted backup slot', () => {
    const storage = new FakeStorage();
    storage.data.set(BACKUP_KEY, 'garbage');
    const result = loadGame(storage, { backup: true });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.raw).toBe('garbage');
      expect(result.backup).toBeNull();
    }
  });

  it('throws StorageError when storage reads throw', () => {
    const storage = new FakeStorage();
    storage.failOnGet = SAVE_KEY;
    expect(() => loadGame(storage)).toThrow(StorageError);
  });
});

describe('exportSave and clearSave', () => {
  it('exports the main slot, falls back to backup, then null', () => {
    const storage = new FakeStorage();
    expect(exportSave(storage)).toBeNull();
    storage.data.set(BACKUP_KEY, 'backup-text');
    expect(exportSave(storage)).toBe('backup-text');
    storage.data.set(SAVE_KEY, 'main-text');
    expect(exportSave(storage)).toBe('main-text');
  });

  it('clears the main slot and tmp while keeping the backup', () => {
    const storage = new FakeStorage();
    saveGame(storage, fresh(500));
    saveGame(storage, fresh(700));
    storage.data.set(TMP_KEY, 'leftover');
    clearSave(storage);
    expect(storage.data.has(SAVE_KEY)).toBe(false);
    expect(storage.data.has(TMP_KEY)).toBe(false);
    expect(storage.data.has(BACKUP_KEY)).toBe(true);
  });

  it('throws when clearing fails', () => {
    const storage = new FakeStorage();
    storage.failOnRemove = SAVE_KEY;
    expect(() => clearSave(storage)).toThrow(/failed to clear save/);
  });
});
