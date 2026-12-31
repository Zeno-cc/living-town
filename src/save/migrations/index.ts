// 存档迁移链注册与 fixture 入口（设计文档 §9.3）。

import { DAY_END_MINUTES, DAY_START_MINUTES } from '../../sim/constants';
import {
  MIGRATIONS,
  computeChecksum,
  SaveError,
  type Migration,
} from '../../sim/save';
import type { SaveV1, SaveV2, SaveV3, SaveV4, SaveV5 } from '../../sim/state';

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
  candidate.checksum = computeChecksum(candidate as unknown as SaveV5);
  return candidate as unknown as Record<string, unknown>;
};

// v1 → v2：M0/v1 旧档补齐 M2 新增字段。旧档 tile key 若是 MAP_W=64 的行宽
// （M0 原型），先按 64 → 64 区域大小重排回 region * 4096 + y * 64 + x；
// M1 的 key 已是 region * 4096 + y * 64 + x，原样保留。
const migrateV1ToV2: Migration = (raw) => {
  const candidate = {
    ...raw,
    version: 2,
    lights: {},
    fund: { donations: {}, built: [] },
    records: [],
    checksum: '',
  } as unknown as SaveV2;
  candidate.checksum = computeChecksum(candidate as unknown as SaveV5);
  return candidate as unknown as Record<string, unknown>;
};

// v2 → v3：M2 第二批新增口供板、错投的信、镇民评价、离线编年史、每日镇报、
// 第一夜门廊访客与记忆槽位。旧档全部给空默认值。
const migrateV2ToV3: Migration = (raw) => {
  const candidate = {
    ...raw,
    version: 3,
    memories: {},
    board: { cards: [], questions: [] },
    letters: { season: 0, day: 0, letters: [] },
    reputation: { score: 0, truth: 0, gap: 0, verdict: '大家对你没什么话说。', day: 0 },
    offline: { days: 0, lines: [], shown: true },
    newspaper: null,
    porch: { resolved: false, choice: null, slip: false, knocked: false },
    checksum: '',
  } as unknown as SaveV3;
  candidate.checksum = computeChecksum(candidate as unknown as SaveV5);
  return candidate as unknown as Record<string, unknown>;
};

// v3 → v4：M2 最后一批新增承诺、辩解留痕、主线/短链进度与每存档每日 LLM 计数。
const migrateV3ToV4: Migration = (raw) => {
  const candidate = {
    ...raw,
    version: 4,
    commitments: [],
    defense: { log: [] },
    story: {
      main: {
        A: { beats: 0, done: false, ending: '', choice: '', endedDay: 0 },
        B: { beats: 0, done: false, ending: '', choice: '', endedDay: 0 },
        C: { beats: 0, done: false, ending: '', choice: '', endedDay: 0 },
        D: { beats: 0, done: false, ending: '', choice: '', endedDay: 0 },
      },
      short: {
        alan: { beats: 0, done: false },
        suhe: { beats: 0, done: false },
        xiaoman: { beats: 0, done: false },
        shisan: { beats: 0, done: false },
        axun: { beats: 0, done: false },
        baizhi: { beats: 0, done: false },
        wenyuan: { beats: 0, done: false },
        linyan: { beats: 0, done: false },
      },
      notes: [],
    },
    llm: { day: 0, used: 0 },
    checksum: '',
  } as unknown as SaveV4;
  candidate.checksum = computeChecksum(candidate as unknown as SaveV5);
  return candidate as unknown as Record<string, unknown>;
};

// v4 → v5：M4 收尾，镇史种子（townlog.seeds）与流言传播记账落盘。
const migrateV4ToV5: Migration = (raw) => {
  const candidate = {
    ...raw,
    version: 5,
    townlog: { seeds: [], spreadLog: {} },
    checksum: '',
  } as unknown as SaveV5;
  candidate.checksum = computeChecksum(candidate);
  return candidate as unknown as Record<string, unknown>;
};

export function registerMigrations(): void {
  MIGRATIONS[0] = migrateV0;
  MIGRATIONS[1] = migrateV1ToV2;
  MIGRATIONS[2] = migrateV2ToV3;
  MIGRATIONS[3] = migrateV3ToV4;
  MIGRATIONS[4] = migrateV4ToV5;
}

registerMigrations();

export { MIGRATIONS, migrateChain, SaveError } from '../../sim/save';
