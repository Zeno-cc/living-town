import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export interface BudgetUsage {
  req: number;
  tokens: number;
  fallback: number;
}

export interface ClaimResult {
  ok: boolean;
  req?: number;
  tokens?: number;
}

export interface Store {
  claimIp(day: string, ipHash: string, limit: number): boolean;
  claimSave(day: string, saveId: string, limit: number): boolean;
  claimGlobal(day: string, limit: number, tokenEstimate: number, tokenHardLimit: number): ClaimResult;
  recordFallback(day: string): void;
  budgetUsage(day: string): BudgetUsage;
  close(): void;
}

const sqliteModule = (process as unknown as { getBuiltinModule: (id: string) => unknown }).getBuiltinModule('node:sqlite') as {
  DatabaseSync: typeof DatabaseSyncType;
};
const { DatabaseSync } = sqliteModule;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS budget_day (
  day TEXT PRIMARY KEY, req INTEGER NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0, fallback INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ip_day (
  day TEXT NOT NULL, ip_hash TEXT NOT NULL, req INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, ip_hash)
);
CREATE TABLE IF NOT EXISTS save_day (
  day TEXT NOT NULL, save_id TEXT NOT NULL, req INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, save_id)
);
CREATE INDEX IF NOT EXISTS ip_day_day ON ip_day(day);
`;

export function dayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function openStore(dbPath: string): Store {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode=WAL;');
  db.exec('PRAGMA synchronous=NORMAL;');
  db.exec('PRAGMA busy_timeout=5000;');
  db.exec(SCHEMA);

  const ipStmt = db.prepare(
    `INSERT INTO ip_day(day, ip_hash, req) VALUES (?, ?, 1)
     ON CONFLICT(day, ip_hash) DO UPDATE SET req = ip_day.req + 1
     WHERE ip_day.req < ?
     RETURNING req`,
  );
  const saveStmt = db.prepare(
    `INSERT INTO save_day(day, save_id, req) VALUES (?, ?, 1)
     ON CONFLICT(day, save_id) DO UPDATE SET req = save_day.req + 1
     WHERE save_day.req < ?
     RETURNING req`,
  );
  const globalStmt = db.prepare(
    `INSERT INTO budget_day(day, req, tokens) VALUES (?, 1, ?)
     ON CONFLICT(day) DO UPDATE SET req = budget_day.req + 1, tokens = budget_day.tokens + ?
     WHERE budget_day.req < ? AND budget_day.tokens + ? <= ?
     RETURNING req, tokens`,
  );
  const fallbackStmt = db.prepare(
    `INSERT INTO budget_day(day, fallback) VALUES (?, 1)
     ON CONFLICT(day) DO UPDATE SET fallback = budget_day.fallback + 1
     RETURNING fallback`,
  );
  const usageStmt = db.prepare(
    'SELECT req, tokens, fallback FROM budget_day WHERE day = ?',
  );

  return {
    claimIp(day, ipHash, limit) {
      const row = ipStmt.get(day, ipHash, limit) as { req: number } | undefined;
      return row !== undefined;
    },
    claimSave(day, saveId, limit) {
      const row = saveStmt.get(day, saveId, limit) as { req: number } | undefined;
      return row !== undefined;
    },
    claimGlobal(day, limit, tokenEstimate, tokenHardLimit) {
      const row = globalStmt.get(day, tokenEstimate, tokenEstimate, limit, tokenEstimate, tokenHardLimit) as
        | { req: number; tokens: number }
        | undefined;
      if (row === undefined) return { ok: false };
      return { ok: true, req: row.req, tokens: row.tokens };
    },
    recordFallback(day) {
      fallbackStmt.get(day);
    },
    budgetUsage(day) {
      const row = usageStmt.get(day) as BudgetUsage | undefined;
      return row ?? { req: 0, tokens: 0, fallback: 0 };
    },
    close() {
      db.close();
    },
  };
}
