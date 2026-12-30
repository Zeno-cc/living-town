// localStorage 读写封装：tmp 校验后覆盖、保留 :bak、读失败保留原档（设计文档 §9.3）。

import { parseSave, serializeSave } from '../sim/save';
import type { GameState } from '../sim/state';
import './migrations';

export const SAVE_KEY = 'living-town:save';
export const BACKUP_KEY = 'living-town:save:bak';
export const TMP_KEY = 'living-town:save:tmp';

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

function readRaw(storage: StorageLike, key: string, action: string): string | null {
  try {
    return storage.getItem(key);
  } catch (error) {
    throw new StorageError(`failed to read ${action}: ${(error as Error).message}`);
  }
}

export function saveGame(storage: StorageLike, state: GameState): void {
  const text = serializeSave(state);
  try {
    storage.setItem(TMP_KEY, text);
  } catch (error) {
    throw new StorageError(`failed to write tmp save: ${(error as Error).message}`);
  }
  const tmp = readRaw(storage, TMP_KEY, 'tmp save');
  if (tmp !== text) {
    throw new StorageError('tmp save verify failed');
  }
  try {
    parseSave(tmp);
  } catch (error) {
    throw new StorageError(`tmp save is invalid: ${(error as Error).message}`);
  }
  const previous = readRaw(storage, SAVE_KEY, 'main save');
  if (previous !== null) {
    try {
      storage.setItem(BACKUP_KEY, previous);
    } catch (error) {
      throw new StorageError(`failed to write backup save: ${(error as Error).message}`);
    }
  }
  try {
    storage.setItem(SAVE_KEY, text);
    if (readRaw(storage, SAVE_KEY, 'main save') !== text) {
      throw new StorageError('main save verify failed');
    }
  } catch (error) {
    try {
      if (previous !== null) storage.setItem(SAVE_KEY, previous);
      else storage.removeItem(SAVE_KEY);
    } catch {
      // 原档恢复失败时仍把错误抛给调用方，原档内容保留在 :bak。
    }
    if (error instanceof StorageError) throw error;
    throw new StorageError(`failed to write main save: ${(error as Error).message}`);
  }
  try {
    storage.removeItem(TMP_KEY);
  } catch (error) {
    throw new StorageError(`failed to clear tmp save: ${(error as Error).message}`);
  }
}

export function loadGame(storage: StorageLike, options: { backup?: boolean } = {}): LoadResult {
  const key = options.backup ? BACKUP_KEY : SAVE_KEY;
  const raw = readRaw(storage, key, options.backup ? 'backup save' : 'main save');
  if (raw === null) {
    return {
      ok: false,
      reason: options.backup ? 'no backup save' : 'no save',
      raw: null,
      backup: options.backup ? null : readRaw(storage, BACKUP_KEY, 'backup save'),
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
      backup: options.backup ? null : readRaw(storage, BACKUP_KEY, 'backup save'),
    };
  }
}

export function exportSave(storage: StorageLike): string | null {
  const main = readRaw(storage, SAVE_KEY, 'main save');
  if (main !== null) return main;
  return readRaw(storage, BACKUP_KEY, 'backup save');
}

export function clearSave(storage: StorageLike): void {
  try {
    storage.removeItem(SAVE_KEY);
    storage.removeItem(TMP_KEY);
  } catch (error) {
    throw new StorageError(`failed to clear save: ${(error as Error).message}`);
  }
}
