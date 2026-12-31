// localStorage 读写封装：tmp 校验后覆盖、保留 :bak、读失败保留原档（设计文档 §9.3）。
// v1：3 个存档槽。槽 0 沿用旧 key，槽 1/2 用 :slot2 / :slot3 后缀。

import { SAVE_SLOTS } from '../sim/constants';
import { parseSave, serializeSave } from '../sim/save';
import type { GameState } from '../sim/state';
import './migrations';

export const SAVE_KEY = 'living-town:save';
export const BACKUP_KEY = 'living-town:save:bak';
export const TMP_KEY = 'living-town:save:tmp';
export const ACTIVE_SLOT_KEY = 'living-town:save:active';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class StorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageError';
  }
}

export type LoadResult =
  | { ok: true; state: GameState; source: 'main' | 'backup' }
  | { ok: false; reason: string; raw: string | null; backup: string | null };

export interface SlotKeys {
  main: string;
  backup: string;
  tmp: string;
}

export function isValidSlot(slot: number): boolean {
  return Number.isInteger(slot) && slot >= 0 && slot < SAVE_SLOTS;
}

export function slotKeys(slot = 0): SlotKeys {
  if (slot === 0) return { main: SAVE_KEY, backup: BACKUP_KEY, tmp: TMP_KEY };
  const suffix = `living-town:save:slot${slot + 1}`;
  return { main: suffix, backup: `${suffix}:bak`, tmp: `${suffix}:tmp` };
}

export function readActiveSlot(storage: StorageLike | null): number {
  if (!storage) return 0;
  try {
    const raw = storage.getItem(ACTIVE_SLOT_KEY);
    const slot = raw === null ? 0 : Number(raw);
    return isValidSlot(slot) ? slot : 0;
  } catch {
    return 0;
  }
}

export function writeActiveSlot(storage: StorageLike, slot: number): void {
  if (!isValidSlot(slot)) throw new StorageError(`invalid slot ${slot}`);
  storage.setItem(ACTIVE_SLOT_KEY, String(slot));
}

function readRaw(storage: StorageLike, key: string, action: string): string | null {
  try {
    return storage.getItem(key);
  } catch (error) {
    throw new StorageError(`failed to read ${action}: ${(error as Error).message}`);
  }
}

export function saveGame(storage: StorageLike, state: GameState, slot = 0): void {
  if (!isValidSlot(slot)) throw new StorageError(`invalid slot ${slot}`);
  const keys = slotKeys(slot);
  const text = serializeSave(state);
  try {
    storage.setItem(keys.tmp, text);
  } catch (error) {
    throw new StorageError(`failed to write tmp save: ${(error as Error).message}`);
  }
  const tmp = readRaw(storage, keys.tmp, 'tmp save');
  if (tmp !== text) {
    throw new StorageError('tmp save verify failed');
  }
  try {
    parseSave(tmp);
  } catch (error) {
    throw new StorageError(`tmp save is invalid: ${(error as Error).message}`);
  }
  const previous = readRaw(storage, keys.main, 'main save');
  if (previous !== null) {
    try {
      storage.setItem(keys.backup, previous);
    } catch (error) {
      throw new StorageError(`failed to write backup save: ${(error as Error).message}`);
    }
  }
  try {
    storage.setItem(keys.main, text);
    if (readRaw(storage, keys.main, 'main save') !== text) {
      throw new StorageError('main save verify failed');
    }
  } catch (error) {
    try {
      if (previous !== null) storage.setItem(keys.main, previous);
      else storage.removeItem(keys.main);
    } catch {
      // 原档恢复失败时仍把错误抛给调用方，原档内容保留在 :bak。
    }
    if (error instanceof StorageError) throw error;
    throw new StorageError(`failed to write main save: ${(error as Error).message}`);
  }
  try {
    storage.removeItem(keys.tmp);
  } catch (error) {
    throw new StorageError(`failed to clear tmp save: ${(error as Error).message}`);
  }
}

export function loadGame(
  storage: StorageLike,
  options: { backup?: boolean; slot?: number } = {},
): LoadResult {
  const slot = options.slot ?? 0;
  if (!isValidSlot(slot)) {
    return { ok: false, reason: `invalid slot ${slot}`, raw: null, backup: null };
  }
  const keys = slotKeys(slot);
  const key = options.backup ? keys.backup : keys.main;
  const raw = readRaw(storage, key, options.backup ? 'backup save' : 'main save');
  if (raw === null) {
    return {
      ok: false,
      reason: options.backup ? 'no backup save' : 'no save',
      raw: null,
      backup: options.backup ? null : readRaw(storage, keys.backup, 'backup save'),
    };
  }
  try {
    const state = parseSave(raw);
    return { ok: true, state, source: options.backup ? 'backup' : 'main' };
  } catch (error) {
    return {
      ok: false,
      reason: (error as Error).message,
      raw,
      backup: options.backup ? null : readRaw(storage, keys.backup, 'backup save'),
    };
  }
}

export function exportSave(storage: StorageLike, slot = 0): string | null {
  const keys = slotKeys(slot);
  const main = readRaw(storage, keys.main, 'main save');
  if (main !== null) return main;
  return readRaw(storage, keys.backup, 'backup save');
}

export function clearSave(storage: StorageLike, slot = 0): void {
  const keys = slotKeys(slot);
  try {
    storage.removeItem(keys.main);
    storage.removeItem(keys.tmp);
  } catch (error) {
    throw new StorageError(`failed to clear save: ${(error as Error).message}`);
  }
}

export interface SlotSummary {
  slot: number;
  day: number | null;
  gold: number | null;
  season: number | null;
  savedAt: number | null;
}

export function slotSummary(storage: StorageLike | null, slot: number): SlotSummary {
  const empty: SlotSummary = { slot, day: null, gold: null, season: null, savedAt: null };
  if (!storage) return empty;
  try {
    const result = loadGame(storage, { slot });
    if (!result.ok) return empty;
    const days = Math.floor((result.state.day - 1) / 28) % 4;
    return {
      slot,
      day: result.state.day,
      gold: Math.round(result.state.gold),
      season: days,
      savedAt: result.state.savedAt,
    };
  } catch {
    return empty;
  }
}
