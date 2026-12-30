// 并行开发适配层：当 W2/W3 的 sim 模块（clock/farming/energy/economy/inventory）尚未合并时，
// 由本文件按设计文档 §2/§4 的数值规则，直接读写 state.ts 的 SaveV1 状态。
// 不依赖 Phaser，可在 vitest 里直接测；等 sim 模块合入后，把这里的函数替换成对 sim 的调用即可。
// 期望的 sim 接口见文件末尾的 SimKernel 注释。

import {
  COLLAPSE_GOLD_PENALTY,
  CROPS,
  CROP_IDS,
  DAY_END_MINUTES,
  DAY_START_MINUTES,
  ENERGY_COST,
  GAME_MINUTES_PER_REAL_MS,
  MAX_ENERGY,
  PLAYER_START,
} from '../sim/constants';
import { createNewSave, parseSave, serializeSave } from '../sim/save';
import type { CropId, CropState, GameState, TileKind, TileState } from '../sim/state';
import { stateTileKey } from '../render/worldMap';

export const SAVE_KEY = 'living-town:save:v1';
export const SHOP_SEEDS: readonly CropId[] = ['parsnip', 'potato'];

export interface ActionResult {
  ok: boolean;
  message: string;
}

export interface SleepReport {
  day: number;
  payout: number;
  grown: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface TutorialStep {
  step: number;
  total: number;
  hint: string;
}

export const TUTORIAL_FLAGS = [
  'tut_move',
  'tut_till',
  'tut_seed',
  'tut_plant',
  'tut_water',
] as const;

export const TUTORIAL_HINTS = [
  'WASD / 方向键 移动',
  '空格 锄地',
  '1 / 2 切换种子',
  '空格 播种',
  'E 浇水',
] as const;

export const TUTORIAL_TOTAL = TUTORIAL_HINTS.length;

function fail(message: string): ActionResult {
  return { ok: false, message };
}

function ok(message: string): ActionResult {
  return { ok: true, message };
}

export function stageFor(crop: CropId, daysGrown: number): CropState['stage'] {
  const def = CROPS[crop];
  if (daysGrown >= def.days) return 4;
  const stage = Math.floor((daysGrown / def.days) * 4);
  return Math.max(0, Math.min(3, stage)) as CropState['stage'];
}

export function tutorialStepOf(state: GameState): TutorialStep | null {
  for (let i = 0; i < TUTORIAL_FLAGS.length; i += 1) {
    if (!state.flags[TUTORIAL_FLAGS[i]]) {
      return { step: i, total: TUTORIAL_TOTAL, hint: TUTORIAL_HINTS[i] };
    }
  }
  return null;
}

export function seedItem(crop: CropId): string {
  return `${crop}_seed`;
}

export function isSeedItem(item: string): boolean {
  return item.endsWith('_seed') && CROP_IDS.includes(item.slice(0, -5) as CropId);
}

export function isCropItem(item: string): item is CropId {
  return (CROP_IDS as readonly string[]).includes(item);
}

export class SimBridge {
  state: GameState;
  selectedSeed: CropId | null = 'parsnip';
  version = 0;
  private storage: StorageLike | null;
  private now: () => number;

  constructor(
    state: GameState,
    options: { storage?: StorageLike | null; now?: () => number } = {},
  ) {
    this.state = state;
    this.storage = options.storage ?? null;
    this.now = options.now ?? (() => Date.now());
  }

  static createNew(
    now: () => number,
    options: {
      storage?: StorageLike | null;
      seed?: number;
      start?: { x: number; y: number };
    } = {},
  ): SimBridge {
    const timestamp = now();
    const seed = options.seed ?? timestamp >>> 0;
    const state = createNewSave(seed, timestamp);
    const start = options.start ?? { x: PLAYER_START.x, y: PLAYER_START.y };
    state.player.x = start.x;
    state.player.y = start.y;
    return new SimBridge(state, { storage: options.storage, now });
  }

  static loadOrDefault(
    storage: StorageLike | null,
    now: () => number,
    options: { start?: { x: number; y: number }; seed?: number } = {},
  ): SimBridge {
    if (storage) {
      const raw = storage.getItem(SAVE_KEY);
      if (raw) {
        try {
          const state = parseSave(raw);
          return new SimBridge(state, { storage, now });
        } catch {
          // 存档损坏：保留原档在 localStorage，另开新档，等待导出/新游戏选择（v1）
        }
      }
    }
    return SimBridge.createNew(now, {
      storage,
      start: options.start,
      seed: options.seed,
    });
  }

  private touch(): void {
    this.version += 1;
  }

  getTile(x: number, y: number): TileState {
    return this.state.tiles[stateTileKey(x, y)] ?? {};
  }

  private writeTile(x: number, y: number, tile: TileState): void {
    const key = stateTileKey(x, y);
    if (Object.keys(tile).length === 0) {
      delete this.state.tiles[key];
    } else {
      this.state.tiles[key] = tile;
    }
  }

  // ── 时间 ───────────────────────────────────────────────

  tick(realMs: number): { dayRolled: boolean } {
    if (!Number.isFinite(realMs) || realMs <= 0) return { dayRolled: false };
    const next = this.state.minutes + realMs * GAME_MINUTES_PER_REAL_MS;
    if (next >= DAY_END_MINUTES) {
      this.state.minutes = DAY_END_MINUTES;
      this.state.gold = Math.max(0, this.state.gold - COLLAPSE_GOLD_PENALTY);
      this.sleep();
      return { dayRolled: true };
    }
    this.state.minutes = next;
    return { dayRolled: false };
  }

  sleep(): SleepReport {
    const payout = this.state.flags['ship_pending'] ?? 0;
    if (payout > 0) {
      this.state.gold += payout;
      delete this.state.flags['ship_pending'];
    }
    let grown = 0;
    for (const key of Object.keys(this.state.tiles)) {
      const tile = this.state.tiles[Number(key)];
      if (tile.crop) {
        if (tile.watered) {
          tile.crop.daysGrown += 1;
          tile.crop.stage = stageFor(tile.crop.crop, tile.crop.daysGrown);
          grown += 1;
        }
      }
      if (tile.watered) tile.watered = false;
    }
    this.state.day += 1;
    this.state.minutes = DAY_START_MINUTES;
    this.state.energy = MAX_ENERGY;
    this.save();
    this.touch();
    return { day: this.state.day, payout, grown };
  }

  // ── 背包 ───────────────────────────────────────────────

  countItem(item: string): number {
    const stack = this.state.inventory.find((entry) => entry.item === item);
    return stack ? stack.count : 0;
  }

  addItem(item: string, count: number): void {
    if (count <= 0) return;
    const stack = this.state.inventory.find((entry) => entry.item === item);
    if (stack) stack.count += count;
    else this.state.inventory.push({ item, count });
  }

  removeItem(item: string, count: number): boolean {
    const stack = this.state.inventory.find((entry) => entry.item === item);
    if (!stack || stack.count < count) return false;
    stack.count -= count;
    if (stack.count === 0) {
      this.state.inventory = this.state.inventory.filter((entry) => entry.count > 0);
    }
    return true;
  }

  seedSlots(): { crop: CropId; count: number }[] {
    const slots: { crop: CropId; count: number }[] = [];
    for (const crop of CROP_IDS) {
      const count = this.countItem(seedItem(crop));
      if (count > 0) slots.push({ crop, count });
    }
    return slots;
  }

  selectSeedSlot(index: number): ActionResult {
    const slots = this.seedSlots();
    const slot = slots[index];
    if (!slot) return fail('没有对应的种子');
    this.selectedSeed = slot.crop;
    this.state.flags['tut_seed'] = 1;
    this.touch();
    return ok(`切换到 ${CROPS[slot.crop].name} 种子（剩 ${slot.count}）`);
  }

  // ── 耕种 ───────────────────────────────────────────────

  till(x: number, y: number, kind: TileKind | undefined): ActionResult {
    if (kind !== 'soil') return fail('这里不能锄地');
    const tile = this.getTile(x, y);
    if (tile.tilled) return fail('这块地已经翻过了');
    if (this.state.energy < ENERGY_COST.hoe) return fail('体力不足');
    this.state.energy -= ENERGY_COST.hoe;
    this.writeTile(x, y, { ...tile, tilled: true });
    this.state.flags['tut_till'] = 1;
    this.touch();
    return ok('锄好了地');
  }

  plant(x: number, y: number): ActionResult {
    const tile = this.getTile(x, y);
    if (!tile.tilled) return fail('先用空格锄地');
    if (tile.crop) return fail('这里已经种了东西');
    const seed = this.selectedSeed;
    if (!seed) return fail('没有可种的种子');
    if (!this.removeItem(seedItem(seed), 1)) return fail('种子用完了');
    this.writeTile(x, y, {
      ...tile,
      crop: { crop: seed, stage: 0, daysGrown: 0 },
    });
    this.state.flags['tut_plant'] = 1;
    this.touch();
    return ok(`种下了 ${CROPS[seed].name}`);
  }

  water(x: number, y: number): ActionResult {
    const tile = this.getTile(x, y);
    if (!tile.tilled) return fail('这里不用浇水');
    if (tile.watered) return fail('已经浇过水了');
    if (this.state.energy < ENERGY_COST.water) return fail('体力不足');
    this.state.energy -= ENERGY_COST.water;
    this.writeTile(x, y, { ...tile, watered: true });
    this.state.flags['tut_water'] = 1;
    this.touch();
    return ok('浇了水');
  }

  harvest(x: number, y: number): ActionResult {
    const tile = this.getTile(x, y);
    if (!tile.crop) return fail('这里没有作物');
    const def = CROPS[tile.crop.crop];
    if (tile.crop.daysGrown < def.days) {
      const left = def.days - tile.crop.daysGrown;
      return fail(`还没成熟，还需 ${left} 天`);
    }
    if (this.state.energy < ENERGY_COST.harvest) return fail('体力不足');
    this.state.energy -= ENERGY_COST.harvest;
    this.addItem(def.id, def.yield);
    const next: TileState = { ...tile, watered: false };
    delete next.crop;
    this.writeTile(x, y, next);
    this.touch();
    return ok(`收获了 ${def.name} ×${def.yield}`);
  }

  /** 空格：按目标格上下文决定 收获 / 锄地 / 播种。 */
  spaceAction(x: number, y: number, kind: TileKind | undefined): ActionResult {
    const tile = this.getTile(x, y);
    if (tile.crop) return this.harvest(x, y);
    if (tile.tilled) return this.plant(x, y);
    return this.till(x, y, kind);
  }

  /** E 的第一优先：给已翻但未浇的地浇水。不在浇水范围时返回 null，交给交互。 */
  waterIfPossible(x: number, y: number): ActionResult | null {
    const tile = this.getTile(x, y);
    if (!tile.tilled || tile.watered) return null;
    return this.water(x, y);
  }

  // ── 经济 ───────────────────────────────────────────────

  buySeed(crop: CropId): ActionResult {
    if (!SHOP_SEEDS.includes(crop)) return fail('这种种子还没到货');
    const def = CROPS[crop];
    if (this.state.gold < def.seedPrice) return fail('金币不够');
    this.state.gold -= def.seedPrice;
    this.addItem(seedItem(crop), 1);
    this.touch();
    return ok(`买了 ${def.name} 种子（-${def.seedPrice}）`);
  }

  shipAll(): ActionResult {
    let value = 0;
    for (const entry of this.state.inventory) {
      if (isCropItem(entry.item)) {
        value += entry.count * CROPS[entry.item].price;
      }
    }
    if (value <= 0) return fail('没有可以出货的作物');
    this.state.inventory = this.state.inventory.filter((entry) => !isCropItem(entry.item));
    this.state.flags['ship_pending'] = (this.state.flags['ship_pending'] ?? 0) + value;
    this.touch();
    return ok(`放入了出货箱，明早结算 ${value} 金币`);
  }

  acceptBoardQuest(id: string): ActionResult {
    const key = `quest_${id}`;
    if (this.state.flags[key]) return fail('这条委托已经接过了');
    this.state.flags[key] = 1;
    this.touch();
    return ok('已接取委托：给酒馆送 2 个防风草');
  }

  meetNpc(npcId: string): void {
    const npc = this.state.npcs[npcId];
    if (npc) {
      npc.met = true;
      return;
    }
    this.state.npcs[npcId] = { id: npcId, x: 0, y: 0, facing: 'down', hearts: 0, met: true };
    this.touch();
  }

  // ── 引导与存档 ─────────────────────────────────────────

  markMoved(): void {
    if (this.state.flags['tut_move']) return;
    this.state.flags['tut_move'] = 1;
    this.touch();
  }

  tutorial(): TutorialStep | null {
    return tutorialStepOf(this.state);
  }

  save(): void {
    if (!this.storage) return;
    this.state.savedAt = this.now();
    try {
      this.storage.setItem(SAVE_KEY, serializeSave(this.state));
    } catch {
      // 存储配额或隐私模式：保持内存状态继续运行
    }
  }
}

/*
 * simBridge 期望 W2/W3 的 sim 内核提供的接口（替换本文件时的落点）：
 *   advanceMinutes(state, minutes)              -> 对应 tick()
 *   sleepAndSettle(state) -> { day, payout, grown }  -> 对应 sleep()
 *   tillTile(state, x, y, kind) / plantSeed / waterTile / harvestTile / spaceAction
 *   buySeed(state, crop) / shipAll(state)
 *   seedSlots(state) / selectSeed(state, index)
 *   tutorialStepOf(state)
 * 以及一个持久化入口：loadOrCreate(storage, now, start) / save(state, storage)。
 * 键名 stride 使用 constants.MAP_W（当前 128），与 SaveV1.tiles 的 key = y * MAP_W + x 一致。
 */
