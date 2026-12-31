import { describe, expect, it } from 'vitest';
import { SAVE_SLOTS } from '../../src/sim/constants';
import { createNewSave } from '../../src/sim/save';
import {
  ACTIVE_SLOT_KEY,
  SAVE_KEY,
  StorageError,
  clearSave,
  exportSave,
  isValidSlot,
  loadGame,
  readActiveSlot,
  saveGame,
  slotKeys,
  slotSummary,
  writeActiveSlot,
  type StorageLike,
} from '../../src/save/storage';

class FakeStorage implements StorageLike {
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

function fresh(gold: number): ReturnType<typeof createNewSave> {
  const state = createNewSave(5, 1000);
  state.gold = gold;
  return state;
}

describe('save slots', () => {
  it('defines three slots with disjoint keys, slot 0 keeping the legacy key', () => {
    expect(SAVE_SLOTS).toBe(3);
    expect(slotKeys(0)).toEqual({
      main: SAVE_KEY,
      backup: 'living-town:save:bak',
      tmp: 'living-town:save:tmp',
    });
    expect(slotKeys(1).main).toBe('living-town:save:slot2');
    expect(slotKeys(2).backup).toBe('living-town:save:slot3:bak');
    expect(isValidSlot(0)).toBe(true);
    expect(isValidSlot(2)).toBe(true);
    expect(isValidSlot(3)).toBe(false);
    expect(isValidSlot(-1)).toBe(false);
    expect(isValidSlot(1.5)).toBe(false);
  });

  it('keeps each slot independent', () => {
    const storage = new FakeStorage();
    saveGame(storage, fresh(100), 0);
    saveGame(storage, fresh(200), 1);
    saveGame(storage, fresh(300), 2);

    for (const [slot, gold] of [
      [0, 100],
      [1, 200],
      [2, 300],
    ] as const) {
      const loaded = loadGame(storage, { slot });
      expect(loaded.ok).toBe(true);
      if (loaded.ok) expect(loaded.state.gold).toBe(gold);
    }
    expect(storage.data.has('living-town:save:slot2')).toBe(true);
    expect(storage.data.has('living-town:save:slot3')).toBe(true);
  });

  it('rejects invalid slots on save and load', () => {
    const storage = new FakeStorage();
    expect(() => saveGame(storage, fresh(1), 3)).toThrow(StorageError);
    const loaded = loadGame(storage, { slot: 9 });
    expect(loaded.ok).toBe(false);
  });

  it('tracks the active slot and falls back to slot 0', () => {
    const storage = new FakeStorage();
    expect(readActiveSlot(null)).toBe(0);
    expect(readActiveSlot(storage)).toBe(0);
    writeActiveSlot(storage, 2);
    expect(storage.data.get(ACTIVE_SLOT_KEY)).toBe('2');
    expect(readActiveSlot(storage)).toBe(2);
    storage.setItem(ACTIVE_SLOT_KEY, 'nope');
    expect(readActiveSlot(storage)).toBe(0);
    expect(() => writeActiveSlot(storage, 5)).toThrow(StorageError);
  });

  it('exports and clears a single slot only', () => {
    const storage = new FakeStorage();
    saveGame(storage, fresh(100), 1);
    saveGame(storage, fresh(200), 2);
    expect(exportSave(storage, 1)).toContain('100');
    expect(exportSave(storage, 0)).toBeNull();
    clearSave(storage, 1);
    expect(exportSave(storage, 1)).toBeNull();
    expect(exportSave(storage, 2)).toContain('200');
  });

  it('summarises each slot for the UI', () => {
    const storage = new FakeStorage();
    saveGame(storage, fresh(123), 1);
    const empty = slotSummary(storage, 0);
    expect(empty.day).toBeNull();
    expect(empty.gold).toBeNull();
    const filled = slotSummary(storage, 1);
    expect(filled.day).toBe(1);
    expect(filled.gold).toBe(123);
    expect(filled.season).toBe(0);
    expect(slotSummary(null, 0).day).toBeNull();
  });
});
