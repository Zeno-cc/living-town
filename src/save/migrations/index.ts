// 存档迁移链注册与 fixture 入口（设计文档 §9.3）。

import { DAY_END_MINUTES, DAY_START_MINUTES } from '../../sim/constants';
import {
  MIGRATIONS,
  computeChecksum,
  SaveError,
  type Migration,
} from '../../sim/save';
import type { SaveV1 } from '../../sim/state';

function clampMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return DAY_START_MINUTES;
  return Math.max(DAY_START_MINUTES, Math.min(DAY_END_MINUTES, Math.round(minutes)));
}

// v0：冻结前的原型存档。一天用 hour 记时，背包字段名为 bag。
const migrateV0: Migration = (raw) => {
  const { hour, bag, ...rest } = raw;
  if (typeof hour !== 'number') {
    throw new SaveError('v0 save has no numeric hour');
  }
  if (!Array.isArray(bag)) {
    throw new SaveError('v0 save has no bag array');
  }
  const candidate = {
    ...rest,
    version: 1,
    minutes: clampMinutes(hour * 60),
    inventory: bag,
    checksum: '',
  } as unknown as SaveV1;
  candidate.checksum = computeChecksum(candidate);
  return candidate as unknown as Record<string, unknown>;
};

export function registerMigrations(): void {
  MIGRATIONS[0] = migrateV0;
}

registerMigrations();

export { MIGRATIONS, migrateChain, SaveError } from '../../sim/save';
