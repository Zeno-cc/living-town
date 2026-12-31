// UI ↔ sim 交互层。场景只通过本文件读写状态：时间/耕种/背包/经济走 W2 内核，
// NPC 日程/好感/记忆/流言/委托走 W3 模块，数据走 src/data/index.ts，对话走模板对话，
// 存档走 src/save/storage.ts（内部 parseSave / serializeSave）。

import { templateReply, type TemplateInput, type TemplateReply } from '../ai/template';
import { crops, npcs, prices, quests, schedules } from '../data';
import { npcName } from './dialogueData';
import { advanceMinutes as simAdvanceMinutes, sleep as simSleep } from '../sim/clock';
import {
  CROP_IDS,
  DAY_END_MINUTES,
  ENERGY_COST,
  GAME_MINUTES_PER_REAL_MS,
  MAP_W,
  MAX_HEART,
  PLAYER_START,
  SHIP_BOX,
  SHOP,
} from '../sim/constants';
import { isShipBoxOpen, isShopOpen, quotePrice, shipItem } from '../sim/economy';
import { spendEnergy } from '../sim/energy';
import {
  harvest as farmingHarvest,
  plant as farmingPlant,
  stageFor as farmingStageFor,
  till as farmingTill,
  water as farmingWater,
} from '../sim/farming';
import {
  addItem as inventoryAdd,
  canAdd,
  countItem as inventoryCount,
  hasItem,
  removeItem as inventoryRemove,
} from '../sim/inventory';
import {
  createMemoryBank,
  giveGift as socialGiveGift,
  makeEvent,
  rememberEvent,
  retrieveEvents,
  type EventKind,
  type MemoryBank,
  type SocialState,
} from '../sim/npc';
import { acceptQuest, canTurnIn, offerQuest, questStatus, turnIn, type QuestDef } from '../sim/quests';
import {
  addRumor as bookAddRumor,
  createRumor,
  createRumorBook,
  spreadRumor as bookSpreadRumor,
  type CreateRumorInput,
  type RumorBook,
  type RumorRecord,
} from '../sim/rumor';
import { createNewSave } from '../sim/save';
import { createScheduleRunner, type Position, type ScheduleRunner } from '../sim/schedule';
import type {
  CropDef,
  CropId,
  CropState,
  GameState,
  NpcState,
  Rumor,
  TileKind,
  TileState,
} from '../sim/state';
import {
  SAVE_KEY,
  loadGame,
  saveGame as saveToStorage,
  type StorageLike as SaveStorageLike,
} from '../save/storage';

export { SAVE_KEY };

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
  removeItem?(key: string): void;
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

const CROP_DEFS: Record<string, CropDef> = {};
for (const def of crops) CROP_DEFS[def.id] = def;

function cropDef(crop: CropId): CropDef {
  return CROP_DEFS[crop] ?? (CROP_DEFS.parsnip as CropDef);
}

function cropName(crop: CropId): string {
  return cropDef(crop).name;
}

function fail(message: string): ActionResult {
  return { ok: false, message };
}

function ok(message: string): ActionResult {
  return { ok: true, message };
}

// 存档 key = y * MAP_W + x（设计文档 §9.3；SaveV1 校验按 MAP_TILE_COUNT 限界）。
export function tileIndex(x: number, y: number): number {
  return y * MAP_W + x;
}

export function stageFor(crop: CropId, daysGrown: number): CropState['stage'] {
  return farmingStageFor(daysGrown, cropDef(crop).days);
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

// ── 时间 ───────────────────────────────────────────────

export function advanceMinutes(state: GameState, minutes: number): ReturnType<typeof simAdvanceMinutes> {
  return simAdvanceMinutes(state, minutes);
}

export function sleepAndSettle(state: GameState): SleepReport {
  const report = simSleep(state);
  return { day: report.day, payout: report.shippedGold, grown: report.grown };
}

// ── 耕种 ───────────────────────────────────────────────

export function tillTile(
  state: GameState,
  x: number,
  y: number,
  kind: TileKind | undefined,
): ActionResult {
  if (kind !== 'soil') return fail('这里不能锄地');
  const index = tileIndex(x, y);
  const tile = state.tiles[index];
  if (tile?.tilled) return fail('这块地已经翻过了');
  if (state.energy < ENERGY_COST.hoe) return fail('体力不足');
  if (!farmingTill(state, index)) return fail('这里不能锄地');
  state.flags['tut_till'] = 1;
  return ok('锄好了地');
}

export function plantSeed(
  state: GameState,
  x: number,
  y: number,
  crop: CropId | null,
): ActionResult {
  const index = tileIndex(x, y);
  const tile = state.tiles[index];
  if (!tile?.tilled) return fail('先用空格锄地');
  if (tile.crop) return fail('这里已经种了东西');
  if (!crop) return fail('没有可种的种子');
  if (!hasItem(state, seedItem(crop), 1)) return fail('种子用完了');
  if (!farmingPlant(state, index, crop)) return fail('现在种不了');
  state.flags['tut_plant'] = 1;
  return ok(`种下了 ${cropName(crop)}`);
}

export function waterTile(state: GameState, x: number, y: number): ActionResult {
  const index = tileIndex(x, y);
  const tile = state.tiles[index];
  if (!tile?.tilled) return fail('这里不用浇水');
  if (tile.watered) return fail('已经浇过水了');
  if (state.energy < ENERGY_COST.water) return fail('体力不足');
  if (!farmingWater(state, index)) return fail('这里不用浇水');
  state.flags['tut_water'] = 1;
  return ok('浇了水');
}

export function harvestTile(state: GameState, x: number, y: number): ActionResult {
  const index = tileIndex(x, y);
  const tile = state.tiles[index];
  if (!tile?.crop) return fail('这里没有作物');
  const def = cropDef(tile.crop.crop);
  if (tile.crop.daysGrown < def.days) {
    const left = def.days - tile.crop.daysGrown;
    return fail(`还没成熟，还需 ${left} 天`);
  }
  if (state.energy < ENERGY_COST.harvest) return fail('体力不足');
  const got = farmingHarvest(state, index);
  if (!got) return fail('这里没有作物');
  return ok(`收获了 ${def.name} ×${got.count}`);
}

// ── 采集：砍树 / 清石 / 拾取 ─────────────────────────────

export const DROP_PREFIX = 'drop:';
export const WOOD_ITEM = 'wood';
export const STONE_ITEM = 'stone';
export const TREE_DROP_COUNT = 2;
export const STONE_DROP_COUNT = 1;
export const STONE_ENERGY = 2;

function dropKey(x: number, y: number, item: string): string {
  return `${DROP_PREFIX}${x},${y}:${item}`;
}

export function parseDropKey(key: string): { x: number; y: number; item: string } | null {
  if (!key.startsWith(DROP_PREFIX)) return null;
  const body = key.slice(DROP_PREFIX.length);
  const first = body.indexOf(',');
  const second = body.indexOf(':', first + 1);
  if (first < 0 || second < 0) return null;
  const x = Number(body.slice(0, first));
  const y = Number(body.slice(first + 1, second));
  const item = body.slice(second + 1);
  if (!Number.isInteger(x) || !Number.isInteger(y) || item.length === 0) return null;
  return { x, y, item };
}

export interface DropEntry {
  x: number;
  y: number;
  item: string;
  count: number;
}

export function dropsOn(state: GameState, x: number, y: number): DropEntry[] {
  const out: DropEntry[] = [];
  for (const [key, count] of Object.entries(state.flags)) {
    if (count <= 0) continue;
    const parsed = parseDropKey(key);
    if (!parsed || parsed.x !== x || parsed.y !== y) continue;
    out.push({ ...parsed, count });
  }
  return out;
}

export function isCleared(state: GameState, x: number, y: number): boolean {
  return state.tiles[tileIndex(x, y)]?.kind === 'grass';
}

export function itemName(item: string): string {
  if (isSeedItem(item)) return `${cropName(item.slice(0, -5) as CropId)}种子`;
  if (isCropItem(item)) return cropName(item);
  if (item === WOOD_ITEM) return '木头';
  if (item === STONE_ITEM) return '石头';
  return item;
}

export function chopTree(
  state: GameState,
  x: number,
  y: number,
  kind: TileKind | undefined,
): ActionResult {
  if (kind !== 'tree') return fail('这里没有树');
  if (isCleared(state, x, y)) return fail('这棵树已经砍过了');
  if (state.energy < ENERGY_COST.chop) return fail('体力不足');
  if (!spendEnergy(state, ENERGY_COST.chop)) return fail('体力不足');
  const tile = state.tiles[tileIndex(x, y)] ?? {};
  tile.kind = 'grass';
  state.tiles[tileIndex(x, y)] = tile;
  const key = dropKey(x, y, WOOD_ITEM);
  state.flags[key] = (state.flags[key] ?? 0) + TREE_DROP_COUNT;
  return ok(`砍倒了树，掉下 ${itemName(WOOD_ITEM)} ×${TREE_DROP_COUNT}`);
}

export function clearStone(
  state: GameState,
  x: number,
  y: number,
  kind: TileKind | undefined,
): ActionResult {
  if (kind !== 'stone') return fail('这里没有石头');
  if (isCleared(state, x, y)) return fail('这块石头已经清掉了');
  if (state.energy < STONE_ENERGY) return fail('体力不足');
  if (!spendEnergy(state, STONE_ENERGY)) return fail('体力不足');
  const tile = state.tiles[tileIndex(x, y)] ?? {};
  tile.kind = 'grass';
  state.tiles[tileIndex(x, y)] = tile;
  const key = dropKey(x, y, STONE_ITEM);
  state.flags[key] = (state.flags[key] ?? 0) + STONE_DROP_COUNT;
  return ok(`清掉了石头，掉下 ${itemName(STONE_ITEM)} ×${STONE_DROP_COUNT}`);
}

export function pickupAt(state: GameState, x: number, y: number): ActionResult {
  const drops = dropsOn(state, x, y);
  if (drops.length === 0) return fail('这里没有可以捡的东西');
  const picked: string[] = [];
  let total = 0;
  for (const drop of drops) {
    const key = dropKey(x, y, drop.item);
    const room = canAdd(state, drop.item, drop.count) ? drop.count : 0;
    if (room <= 0) continue;
    const leftover = inventoryAdd(state, drop.item, room);
    const taken = room - leftover;
    if (taken > 0) {
      picked.push(`${itemName(drop.item)} ×${taken}`);
      total += taken;
      const left = drop.count - taken;
      if (left > 0) state.flags[key] = left;
      else delete state.flags[key];
    }
  }
  if (total === 0) return fail('背包已满');
  return ok(`拾取了 ${picked.join('、')}`);
}

/** 空格：按目标格上下文决定 收获 / 锄地 / 播种 / 拾取 / 砍树 / 清石。 */
export function spaceAction(
  state: GameState,
  x: number,
  y: number,
  kind: TileKind | undefined,
  selectedSeed: CropId | null,
): ActionResult {
  const tile = state.tiles[tileIndex(x, y)];
  if (tile?.crop) return harvestTile(state, x, y);
  if (tile?.tilled) return plantSeed(state, x, y, selectedSeed);
  if (dropsOn(state, x, y).length > 0) return pickupAt(state, x, y);
  if (kind === 'tree') return chopTree(state, x, y, kind);
  if (kind === 'stone') return clearStone(state, x, y, kind);
  return tillTile(state, x, y, kind);
}

/** E 的第一优先：给已翻但未浇的地浇水。不在浇水范围时返回 null，交给交互。 */
export function waterIfPossible(
  state: GameState,
  x: number,
  y: number,
): ActionResult | null {
  const tile = state.tiles[tileIndex(x, y)];
  if (!tile?.tilled || tile.watered) return null;
  return waterTile(state, x, y);
}

// ── 背包与种子 ─────────────────────────────────────────

export function seedSlots(state: GameState): { crop: CropId; count: number }[] {
  const slots: { crop: CropId; count: number }[] = [];
  for (const crop of CROP_IDS) {
    const count = inventoryCount(state, seedItem(crop));
    if (count > 0) slots.push({ crop, count });
  }
  return slots;
}

export function selectSeed(
  state: GameState,
  index: number,
): { crop: CropId; count: number } | null {
  const slot = seedSlots(state)[index];
  if (!slot) return null;
  state.flags['tut_seed'] = 1;
  return slot;
}

// ── 经济 ───────────────────────────────────────────────

export function buySeed(state: GameState, crop: CropId): ActionResult {
  if (!SHOP_SEEDS.includes(crop)) return fail('这种种子还没到货');
  if (!isShopOpen(state.minutes)) {
    return fail(`种子店 ${formatClock(SHOP.openMinutes)}–${formatClock(SHOP.closeMinutes)} 营业，现在打烊了`);
  }
  const price = prices.seed[crop];
  if (state.gold < price) return fail('金币不够');
  const seed = seedItem(crop);
  if (!canAdd(state, seed, 1)) return fail('背包已满');
  inventoryAdd(state, seed, 1);
  state.gold -= price;
  return ok(`买了 ${cropName(crop)} 种子（-${price}）`);
}

function formatClock(minutes: number): string {
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function shipBoxValue(state: GameState): number {
  let value = 0;
  for (const [key, count] of Object.entries(state.flags)) {
    if (!key.startsWith('ship:')) continue;
    const item = key.slice('ship:'.length);
    const price = quotePrice(item);
    if (price !== null) value += price * count;
  }
  return value;
}

export function shipAll(state: GameState): ActionResult {
  if (!isShipBoxOpen(state.minutes)) {
    return fail(`出货箱 ${formatClock(SHIP_BOX.deadlineMinutes)} 已封箱，明早 ${formatClock(SHIP_BOX.payoutMinutes)} 结算`);
  }
  const stacks = state.inventory.filter(
    (entry) => entry.count > 0 && isCropItem(entry.item),
  );
  if (stacks.length === 0) return fail('没有可以出货的作物');
  const before = shipBoxValue(state);
  for (const entry of stacks) {
    shipItem(state, entry.item, entry.count);
  }
  const total = shipBoxValue(state) - before;
  if (total <= 0) return fail('没有可以出货的作物');
  return ok(`放入了出货箱，明早结算 ${total} 金币`);
}

const DEFAULT_BOARD_TITLE = '给酒馆送 2 个防风草';
export const BOARD_QUEST_ID = 'board_1';

function boardDef(id: string): QuestDef {
  const def = quests.find((quest) => quest.id === id);
  if (def) return def;
  // 告示板委托取数据表第一条（给酒馆送 2 个防风草），沿用 board_1 的存档 id。
  const base = quests[0];
  if (base && id === BOARD_QUEST_ID) {
    return {
      id,
      title: base.title,
      summary: base.summary,
      giver: base.giver,
      item: base.item,
      count: base.count,
      rewardGold: base.rewardGold,
      rewardHearts: base.rewardHearts,
    };
  }
  return {
    id,
    title: DEFAULT_BOARD_TITLE,
    summary: DEFAULT_BOARD_TITLE,
    giver: 'laomai',
    item: 'parsnip',
    count: 2,
    rewardGold: 80,
    rewardHearts: 1,
  };
}

export interface BoardQuestInfo {
  id: string;
  title: string;
  summary: string;
  giver: string;
  item: string;
  count: number;
  rewardGold: number;
  rewardHearts: number;
  status: 'offered' | 'active' | 'done' | 'none';
  have: number;
  canTurnIn: boolean;
}

export function boardQuestInfo(state: GameState, id: string = BOARD_QUEST_ID): BoardQuestInfo {
  const def = boardDef(id);
  const status = questStatus(state.quests, id) ?? 'none';
  const have = inventoryCount(state, def.item);
  return {
    id,
    title: def.title,
    summary: def.summary,
    giver: def.giver,
    item: def.item,
    count: def.count,
    rewardGold: def.rewardGold,
    rewardHearts: def.rewardHearts,
    status,
    have,
    canTurnIn: status === 'active' && have >= def.count,
  };
}

export function acceptBoardQuest(state: GameState, id: string): ActionResult {
  const key = `quest_${id}`;
  if (questStatus(state.quests, id) === 'active') return fail('这条委托已经接过了');
  if (questStatus(state.quests, id) === 'done') return fail('这条委托已经完成了');
  if (state.flags[key]) return fail('这条委托已经接过了');
  if (questStatus(state.quests, id) === undefined) offerQuest(state.quests, id);
  const def = boardDef(id);
  if (!acceptQuest(state.quests, def)) return fail('这条委托现在接不了');
  state.flags[key] = 1;
  return ok(`已接取委托：${def.title}`);
}

export function turnInBoardQuest(state: GameState, id: string): ActionResult {
  const def = boardDef(id);
  const status = questStatus(state.quests, id);
  if (status === 'done') return fail('这条委托已经交付过了');
  if (status !== 'active') return fail('先在告示板接取这条委托');
  const result = turnIn(state.quests, def, state.inventory);
  if (!result.ok) {
    const have = inventoryCount(state, def.item);
    return fail(`还差 ${def.count - have} 个${itemName(def.item)}`);
  }
  state.quests = result.log;
  state.inventory = result.inventory;
  state.gold += result.rewardGold;
  state.flags[`quest_done_${id}`] = 1;
  return ok(`交付了委托：${def.title}（+${result.rewardGold} 金币）`);
}

// ── 存档 ───────────────────────────────────────────────

function asSaveStorage(storage: StorageLike): SaveStorageLike {
  return {
    getItem: (key) => storage.getItem(key),
    setItem: (key, value) => storage.setItem(key, value),
    removeItem: (key) => {
      if (storage.removeItem) storage.removeItem(key);
      else storage.setItem(key, '');
    },
  };
}

export function saveState(state: GameState, storage: StorageLike | null): void {
  if (!storage) return;
  saveToStorage(asSaveStorage(storage), state);
}

export function loadOrCreate(
  storage: StorageLike | null,
  now: () => number,
  options: { seed?: number; start?: { x: number; y: number } } = {},
): SimBridge {
  return SimBridge.loadOrDefault(storage, now, options);
}

// ── 桥接类 ─────────────────────────────────────────────

function toRumorRecord(rumor: Rumor): RumorRecord {
  return {
    ...rumor,
    origin: 'observed',
    believers: [rumor.source],
    importance: 7,
    stale: false,
  };
}

export class SimBridge {
  state: GameState;
  selectedSeed: CropId | null = 'parsnip';
  version = 0;
  private storage: StorageLike | null;
  private now: () => number;
  private memories: Record<string, MemoryBank> = {};
  private giftCounts: Record<string, Record<string, number>> = {};
  private rumorBook: RumorBook;
  private runners: Record<string, ScheduleRunner> = {};
  private eventSeq = 0;

  constructor(
    state: GameState,
    options: { storage?: StorageLike | null; now?: () => number } = {},
  ) {
    this.state = state;
    this.storage = options.storage ?? null;
    this.now = options.now ?? (() => Date.now());
    this.rumorBook = createRumorBook(state.rumors.map(toRumorRecord));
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
      const adapter = asSaveStorage(storage);
      const main = loadGame(adapter);
      if (main.ok) return new SimBridge(main.state, { storage, now });
      // 主档损坏：保留原档，尝试上一版备份，最后才开新档。
      const backup = loadGame(adapter, { backup: true });
      if (backup.ok) return new SimBridge(backup.state, { storage, now });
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
    return this.state.tiles[tileIndex(x, y)] ?? {};
  }

  // ── 时间 ───────────────────────────────────────────────

  tick(realMs: number): { dayRolled: boolean } {
    if (!Number.isFinite(realMs) || realMs <= 0) return { dayRolled: false };
    const delta = realMs * GAME_MINUTES_PER_REAL_MS;
    const toEnd = DAY_END_MINUTES - this.state.minutes;
    if (toEnd <= 0 || delta >= toEnd) {
      advanceMinutes(this.state, Math.max(1, toEnd));
      this.afterDayRoll();
      return { dayRolled: true };
    }
    advanceMinutes(this.state, delta);
    return { dayRolled: false };
  }

  sleep(): SleepReport {
    const report = sleepAndSettle(this.state);
    this.afterDayRoll();
    return report;
  }

  private afterDayRoll(): void {
    this.save();
    this.touch();
  }

  // ── 背包 ───────────────────────────────────────────────

  countItem(item: string): number {
    return inventoryCount(this.state, item);
  }

  addItem(item: string, count: number): void {
    if (count <= 0) return;
    inventoryAdd(this.state, item, count);
  }

  removeItem(item: string, count: number): boolean {
    if (count <= 0) return count === 0;
    return inventoryRemove(this.state, item, count) === count;
  }

  seedSlots(): { crop: CropId; count: number }[] {
    return seedSlots(this.state);
  }

  selectSeedSlot(index: number): ActionResult {
    const slot = selectSeed(this.state, index);
    if (!slot) return fail('没有对应的种子');
    this.selectedSeed = slot.crop;
    this.touch();
    return ok(`切换到 ${cropName(slot.crop)} 种子（剩 ${slot.count}）`);
  }

  // ── 耕种 ───────────────────────────────────────────────

  till(x: number, y: number, kind: TileKind | undefined): ActionResult {
    return this.apply(tillTile(this.state, x, y, kind));
  }

  plant(x: number, y: number): ActionResult {
    return this.apply(plantSeed(this.state, x, y, this.selectedSeed));
  }

  water(x: number, y: number): ActionResult {
    return this.apply(waterTile(this.state, x, y));
  }

  harvest(x: number, y: number): ActionResult {
    return this.apply(harvestTile(this.state, x, y));
  }

  chop(x: number, y: number, kind: TileKind | undefined): ActionResult {
    return this.apply(chopTree(this.state, x, y, kind));
  }

  clearStone(x: number, y: number, kind: TileKind | undefined): ActionResult {
    return this.apply(clearStone(this.state, x, y, kind));
  }

  pickup(x: number, y: number): ActionResult {
    return this.apply(pickupAt(this.state, x, y));
  }

  drops(): DropEntry[] {
    const out: DropEntry[] = [];
    for (const [key, count] of Object.entries(this.state.flags)) {
      if (count <= 0) continue;
      const parsed = parseDropKey(key);
      if (!parsed) continue;
      out.push({ ...parsed, count });
    }
    return out;
  }

  dropsAt(x: number, y: number): DropEntry[] {
    return dropsOn(this.state, x, y);
  }

  cleared(x: number, y: number): boolean {
    return isCleared(this.state, x, y);
  }

  /** 空格：按目标格上下文决定 收获 / 锄地 / 播种。 */
  spaceAction(x: number, y: number, kind: TileKind | undefined): ActionResult {
    return this.apply(spaceAction(this.state, x, y, kind, this.selectedSeed));
  }

  /** E 的第一优先：给已翻但未浇的地浇水。不在浇水范围时返回 null，交给交互。 */
  waterIfPossible(x: number, y: number): ActionResult | null {
    const result = waterIfPossible(this.state, x, y);
    if (!result) return null;
    return this.apply(result);
  }

  private apply(result: ActionResult): ActionResult {
    if (result.ok) {
      this.touch();
      this.save();
    }
    return result;
  }

  // ── 经济 ───────────────────────────────────────────────

  buySeed(crop: CropId): ActionResult {
    return this.apply(buySeed(this.state, crop));
  }

  shipAll(): ActionResult {
    return this.apply(shipAll(this.state));
  }

  acceptBoardQuest(id: string): ActionResult {
    return this.apply(acceptBoardQuest(this.state, id));
  }

  boardQuestInfo(id: string = BOARD_QUEST_ID): BoardQuestInfo {
    return boardQuestInfo(this.state, id);
  }

  turnInBoardQuest(id: string = BOARD_QUEST_ID): ActionResult {
    const def = boardDef(id);
    const result = turnInBoardQuest(this.state, id);
    if (!result.ok) return result;
    const npc = this.ensureNpc(def.giver);
    npc.hearts = Math.min(MAX_HEART, npc.hearts + def.rewardHearts);
    this.remember(def.giver, 'quest_done', `农场主交付了委托：${def.title}`, ['player']);
    this.touch();
    this.save();
    return ok(
      `交付了委托：${def.title}（+${def.rewardGold} 金币，${npcName(def.giver)}好感 +${def.rewardHearts}）`,
    );
  }

  /** 当前 NPC 是委托人且委托可交付时返回该委托。 */
  questForGiver(npcId: string): QuestDef | null {
    const def = boardDef(BOARD_QUEST_ID);
    if (def.giver !== npcId) return null;
    return questStatus(this.state.quests, def.id) === 'active' ? def : null;
  }

  canTurnInGiver(npcId: string): boolean {
    const def = this.questForGiver(npcId);
    if (!def) return false;
    return canTurnIn(this.state.quests, def, this.state.inventory);
  }

  turnInFromGiver(npcId: string): ActionResult {
    if (!this.questForGiver(npcId)) return fail('这位居民现在没有委托');
    return this.turnInBoardQuest(BOARD_QUEST_ID);
  }

  /** 对话送礼默认挑背包里第一份能送的东西：先作物，后非种子物品。 */
  giftItem(): string | null {
    const crop = this.state.inventory.find((stack) => stack.count > 0 && isCropItem(stack.item));
    if (crop) return crop.item;
    const other = this.state.inventory.find(
      (stack) => stack.count > 0 && !isSeedItem(stack.item),
    );
    return other?.item ?? null;
  }

  giveGiftFromDialog(npcId: string): ActionResult {
    const item = this.giftItem();
    if (!item) return fail('背包里没有可以送的东西');
    return this.giveGift(npcId, item);
  }

  // ── NPC：日程 / 好感 / 记忆 / 流言 / 对话 ───────────────

  npcPosition(npcId: string): Position | null {
    if (!schedules.npcs[npcId]) return null;
    let runner = this.runners[npcId];
    if (!runner) {
      runner = createScheduleRunner(schedules, npcId);
      this.runners[npcId] = runner;
    }
    return runner.positionAt(this.state.day, this.state.minutes);
  }

  private ensureNpc(npcId: string): NpcState {
    const existing = this.state.npcs[npcId];
    if (existing) return existing;
    const pos = this.npcPosition(npcId);
    const def = npcs.find((npc) => npc.id === npcId);
    const created: NpcState = {
      id: npcId,
      x: pos?.x ?? def?.home.x ?? 0,
      y: pos?.y ?? def?.home.y ?? 0,
      facing: 'down',
      hearts: 0,
      met: true,
    };
    this.state.npcs[npcId] = created;
    return created;
  }

  meetNpc(npcId: string): void {
    const npc = this.ensureNpc(npcId);
    npc.met = true;
    const pos = this.npcPosition(npcId);
    if (pos) {
      npc.x = pos.x;
      npc.y = pos.y;
    }
    this.remember(npcId, 'greet', `${npcName(npcId)}和农场主打过招呼`, ['player']);
    this.touch();
  }

  private memoryFor(npcId: string): MemoryBank {
    let bank = this.memories[npcId];
    if (!bank) {
      bank = createMemoryBank();
      this.memories[npcId] = bank;
    }
    return bank;
  }

  remember(
    npcId: string,
    kind: EventKind,
    text: string,
    subjects: string[] = [],
  ): void {
    this.eventSeq += 1;
    const event = makeEvent({
      seq: this.eventSeq,
      day: this.state.day,
      kind,
      actor: npcId,
      subjects,
      text,
    });
    rememberEvent(this.memoryFor(npcId), event, { ownerId: npcId });
  }

  memory(): Record<string, MemoryBank> {
    return this.memories;
  }

  giveGift(npcId: string, item: string): ActionResult {
    const def = npcs.find((npc) => npc.id === npcId);
    if (!def) return fail('没有这个人');
    if (!hasItem(this.state, item, 1)) return fail('背包里没有这个');
    const npc = this.ensureNpc(npcId);
    const social: SocialState = {
      hearts: npc.hearts,
      lastGiftDay: npc.lastGiftDay,
      giftCounts: this.giftCounts[npcId] ?? {},
    };
    const result = socialGiveGift(social, item, this.state.day, {
      loves: def.tastes.loves,
      likes: def.tastes.likes,
      dislikes: def.tastes.dislikes,
    });
    if (!result.ok) return fail('今天已经送过礼了');
    inventoryRemove(this.state, item, 1);
    npc.hearts = result.hearts;
    npc.lastGiftDay = this.state.day;
    this.giftCounts[npcId] = social.giftCounts;
    this.remember(
      npcId,
      result.correct ? 'gift_correct' : 'gift_wrong',
      `农场主送了${item}`,
      ['player'],
    );
    this.touch();
    this.save();
    return ok(
      `${def.name}${result.correct ? '很喜欢' : '不太喜欢'}这份礼物（好感 ${result.hearts}）`,
    );
  }

  rumors(): RumorRecord[] {
    return this.rumorBook.rumors;
  }

  seedRumor(input: CreateRumorInput): RumorRecord {
    const rumor = bookAddRumor(this.rumorBook, createRumor(input));
    this.syncRumors();
    return rumor;
  }

  spreadRumor(rumorId: string, from: string, to: string): RumorRecord | null {
    const next = bookSpreadRumor(this.rumorBook, {
      rumorId,
      from,
      to,
      day: this.state.day,
    });
    if (next) this.syncRumors();
    return next;
  }

  private syncRumors(): void {
    this.state.rumors = this.rumorBook.rumors.map((rumor) => ({
      id: rumor.id,
      subject: rumor.subject,
      claim: rumor.claim,
      detail: { ...rumor.detail },
      valence: rumor.valence,
      confidence: rumor.confidence,
      source: rumor.source,
      ttl: rumor.ttl,
      path: rumor.path.map((hop) => ({ ...hop })),
      refs: rumor.refs.slice(),
    }));
  }

  npcReply(
    npcId: string,
    intent: TemplateInput['intent'] = 'greet',
    context: TemplateInput['context'] = {},
  ): TemplateReply {
    const def = npcs.find((npc) => npc.id === npcId);
    const npc = def
      ? { id: def.id, name: def.name, role: def.role }
      : { id: npcId, name: npcName(npcId) };
    const npcState = this.state.npcs[npcId];
    const mergedContext = { day: this.state.day, ...context };
    if (mergedContext.memoryLine === undefined) {
      const line = this.lastMemoryLine(npcId);
      if (line !== undefined) mergedContext.memoryLine = line;
    }
    return templateReply({
      npc,
      intent,
      hearts: npcState?.hearts ?? 0,
      context: mergedContext,
    });
  }

  npcLine(
    npcId: string,
    intent: TemplateInput['intent'] = 'greet',
    context: TemplateInput['context'] = {},
  ): string {
    return this.npcReply(npcId, intent, context).say;
  }

  private lastMemoryLine(npcId: string): string | undefined {
    const bank = this.memories[npcId];
    if (!bank) return undefined;
    const hit = retrieveEvents(bank, {
      day: this.state.day,
      minutes: this.state.minutes,
      tags: [npcId, 'player'],
      limit: 1,
    })[0];
    return hit?.event.text;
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
    this.syncRumors();
    try {
      saveState(this.state, this.storage);
    } catch {
      // 存储配额或隐私模式：保持内存状态继续运行。
    }
  }
}
