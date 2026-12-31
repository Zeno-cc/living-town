// UI ↔ sim 交互层。场景只通过本文件读写状态：时间/耕种/背包/经济走 W2 内核，
// NPC 日程/好感/记忆/流言/委托走 W3 模块，数据走 src/data/index.ts，对话走模板对话，
// 存档走 src/save/storage.ts（内部 parseSave / serializeSave）。

import { templateReply, type TemplateInput, type TemplateReply } from '../ai/template';
import { buildCompactState } from '../ai/compactState';
import {
  createLlmClient,
  sanitizeInput,
  type ChatCallResult,
  type ClientChatRequest,
  type ClientReply,
  type LlmClientLike,
} from '../ai/apiClient';
import {
  COMMITMENT_BREAK_HEARTS,
  COMMITMENT_FULFILL_HEARTS,
  addCommitment,
  commitmentBreakRumor,
  commitmentForNpc,
  createCommitment,
  dueCommitmentLine,
  fulfillCommitment,
  settleOverdueCommitments,
  templateCommitments,
  validPromise,
  type PromiseInput,
} from '../sim/commitments';
import {
  classifyDefenseText,
  findDefensibleRumor,
  resolveDefense,
  DEFENSE_LABELS,
  rumorHeldBy,
} from '../sim/defense';
import {
  advanceStory,
  resolveStory as simResolveStory,
  storyOfferFor,
  storyRows as simStoryRows,
  storySummary,
  type StoryEvent,
  type StoryOffer as StoryOfferInfo,
  type StoryProgress,
  type StoryRow,
} from '../sim/story';
import type { DefenseAction } from '../sim/state';
import { crops, npcs, quests, schedules } from '../data';
import { npcName, npcTitle } from './dialogueData';
import { advanceMinutes as simAdvanceMinutes, sleep as simSleep } from '../sim/clock';
import {
  CROP_IDS,
  DAY_END_MINUTES,
  ENERGY_COST,
  FESTIVAL,
  GAME_MINUTES_PER_REAL_MS,
  LATE_NIGHT,
  MAX_HEART,
  PLAYER_START,
  REGION_SIZE,
  SEASON_NAMES,
  SHIP_BOX,
  SHOP,
  SAVE_SLOTS,
  seasonOfDay,
} from '../sim/constants';
import { isShipBoxOpen, isShopOpen, shipItem } from '../sim/economy';
import {
  FESTIVAL_FLAG_PREFIX,
  applyFestivalReward,
  deliverAt,
  festivalOfDay,
  festivalDone,
  isFestivalPaused,
  marketProgress,
  marketReward,
  nextOrder,
  startMarket as startMarketSession,
  tickMarket,
  type FestivalId,
  type MarketSession,
} from '../sim/festival';
import { seedPriceFor, sellPriceFor, shopDiscount } from '../sim/pricing';
import { deriveSeed, createRng } from '../sim/rng';
import {
  REGION_NAMES,
  regionOfState,
  regionTileKey,
  setRegionOfState,
} from '../sim/regions';
import { WEATHER_NAMES, weatherOf } from '../sim/weather';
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
  consumeEventMention,
  createMemoryBank,
  eventMentionLine,
  giveGift as socialGiveGift,
  makeEvent,
  rememberEvent,
  retrieveEvents,
  type EventKind,
  type MemoryBank,
  type SocialState,
  type WorldEvent,
} from '../sim/npc';
import { acceptQuest, canTurnIn, offerQuest, questStatus, turnIn, type QuestDef } from '../sim/quests';
import {
  addRumor as bookAddRumor,
  canSpread,
  createRumor,
  createRumorBook,
  settleSeeds,
  spreadRumor as bookSpreadRumor,
  verifyRumor,
  type CreateRumorInput,
  type RumorBook,
  type RumorRecord,
  type RumorSeed,
} from '../sim/rumor';
import {
  SPEECH_IMPORTANCE,
  purifySpeech,
  shouldEscalateSpeech,
  speechHitsKeyword,
  thirdPersonSpeech,
  toSpeechSeed,
} from '../sim/townlog';
import {
  SHOP_WINDOW,
  hasLeftTown,
  hasOpenedShop,
  rollSpontaneousEvents,
  shopSpot,
  spontaneousFlagKey,
  type SpontaneousEvent,
} from '../sim/spontaneous';
import {
  calendarFor,
  calendarHeadline,
  tastesForCrop,
  type TraitNpcRef,
  type YearCalendar,
} from '../sim/traits';
import {
  GATHER_ITEMS,
  RECIPES,
  catchFish,
  craft as craftRecipe,
  fishingInZone,
  gatherAt as gatherItemAt,
  gatherItemName,
  gatherSpots,
  isGatherItem,
  itemPrice,
  reelFishing,
  startFishing as startFishingSession,
  tickFishing,
  type FishingSession,
  type GatherSpot,
} from '../sim/gather';
import {
  listenNightSecret,
  nightSecretAvailable,
  nightShiftActive,
  nightShiftFor,
  nightShiftsAt,
} from '../sim/night';
import {
  WINDOW_STATES,
  markWindowSeen,
  seenWindow,
  seenWindows as seenWindowList,
  windowStateFor,
  type SeenWindow,
  type WindowState,
} from '../sim/lights';
import {
  applyBuildEffects,
  canDonate,
  communityScore as fundCommunityScore,
  donate as fundDonate,
  fundBuilt,
  isBuilt,
  ledgerOpen,
  ledgerRows,
  type LedgerRow,
} from '../sim/fund';
import {
  answerVigil,
  checkFeast,
  feastPlan,
  pressLantern,
  solveFeast,
  startLantern,
  vigilEntries,
  type FeastPlan,
  type LanternSession,
  type VigilEntry,
  type VigilOutcome,
} from '../sim/rituals';
import {
  RECORDS,
  RECORD_IDS,
  bgmLayer,
  collectRecord,
  currentRecord,
  motifFrequencies,
  motifNotes,
  recordTopics,
  switchRecord,
  type RecordDef,
  type RecordId,
} from '../sim/gramophone';
import { createNewSave } from '../sim/save';
import {
  buildChronicle,
  chronicleMentionLine,
  consumeChronicleMention,
  isChronicleDayAfter,
  scheduleChronicleMentions,
  writeChronicle,
} from '../sim/chronicle';
import {
  inferredRumorInput,
  observersOf,
  observedRumorsFor,
  shouldInfer,
  type PlayerActionKind,
} from '../sim/witness';
import {
  BOARD_UNLOCK_DAY,
  askQuestion,
  boardRows,
  boardUnlocked,
  canDeliver,
  deliverCard,
  failVerify,
  findCard,
  linkCards as boardLinkCards,
  pinCard as boardPinCard,
  syncBoard,
  verifyCard,
  withinVerifyRange,
  VERIFY_REWARD_GOLD,
  VERIFY_REWARD_HEARTS,
  type BoardRow,
} from '../sim/board';
import {
  LETTER_DELIVER_HEARTS,
  LETTER_INFER_HEART_PENALTY,
  LETTER_RECEIVER_LINES,
  deliverLetter,
  ensureLetterBook,
  letterRumorClaim,
  openLetter as openLetterItem,
  pendingLetters,
  settleLetterInferences,
} from '../sim/letters';
import {
  computeReputation,
  evaluationLines as reputationEvaluationLines,
  sleepVerdict,
  townEvaluation,
  type Evaluation,
} from '../sim/reputation';
import {
  acknowledgeOffline,
  hasCaretaker,
  offlineDaysBetween,
  recordOffline,
  waterOnReturn,
} from '../sim/offline';
import { buildNewspaper, newspaperShareText } from '../sim/newspaper';
import {
  PORCH_CLAIM,
  PORCH_ITEM,
  PORCH_ITEM_NAME,
  PORCH_RUMOR_CONFIDENCE,
  BOARD_TUTORIAL_FLAG,
  knockPorch,
  porchActive,
  porchSlipAvailable,
  resolvePorch,
  settlePorchSleep,
  slipNotes,
  slipText,
} from '../sim/porch';
import {
  createScheduleRunner,
  nodeIndexAt,
  nodesForDay,
  overlayNode,
  resolvePosition,
  type Position,
  type ScheduleNode,
  type ScheduleRunner,
} from '../sim/schedule';
import { getRegionMap, isSolidAt, projectSchedulePosition } from '../render/worldMap';
import type {
  CropDef,
  CropId,
  CropState,
  GameState,
  NpcState,
  RegionId,
  Rumor,
  TileKind,
  TileState,
  Weather,
} from '../sim/state';
import {
  SAVE_KEY,
  isValidSlot,
  loadGame,
  readActiveSlot,
  saveGame as saveToStorage,
  slotSummary,
  writeActiveSlot,
  type SlotSummary,
  type StorageLike as SaveStorageLike,
} from '../save/storage';
import { Telemetry, type TelemetryEvent, type TelemetryName } from '../sim/telemetry';

export { SAVE_KEY };

export const SHOP_SEEDS: readonly CropId[] = ['parsnip', 'potato'];
export const LLM_PER_SAVE_DAY = 8;

export interface ActionResult {
  ok: boolean;
  message: string;
}

export interface SleepReport {
  day: number;
  payout: number;
  grown: number;
  verdict: string;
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

// 存档 key = region * 4096 + y * 64 + x（设计文档 §9.3；SaveV1 校验按 MAP_TILE_COUNT 限界）。
export function tileIndex(region: RegionId, x: number, y: number): number {
  return regionTileKey(region, x, y);
}

export function regionSize(): number {
  return REGION_SIZE;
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
  return { day: report.day, payout: report.shippedGold, grown: report.grown, verdict: '' };
}

// ── 耕种 ───────────────────────────────────────────────

export function tillTile(
  state: GameState,
  x: number,
  y: number,
  kind: TileKind | undefined,
  region: RegionId = 'farm',
): ActionResult {
  if (kind !== 'soil') return fail('这里不能锄地');
  const index = tileIndex(region, x, y);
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
  region: RegionId = 'farm',
): ActionResult {
  const index = tileIndex(region, x, y);
  const tile = state.tiles[index];
  if (!tile?.tilled) return fail('先用空格锄地');
  if (tile.crop) return fail('这里已经种了东西');
  if (!crop) return fail('没有可种的种子');
  if (!hasItem(state, seedItem(crop), 1)) return fail('种子用完了');
  if (!farmingPlant(state, index, crop)) return fail('现在种不了');
  state.flags['tut_plant'] = 1;
  return ok(`种下了 ${cropName(crop)}`);
}

export function waterTile(
  state: GameState,
  x: number,
  y: number,
  region: RegionId = 'farm',
): ActionResult {
  const index = tileIndex(region, x, y);
  const tile = state.tiles[index];
  if (!tile?.tilled) return fail('这里不用浇水');
  if (tile.watered) return fail('已经浇过水了');
  if (state.energy < ENERGY_COST.water) return fail('体力不足');
  if (!farmingWater(state, index)) return fail('这里不用浇水');
  state.flags['tut_water'] = 1;
  return ok('浇了水');
}

export function harvestTile(
  state: GameState,
  x: number,
  y: number,
  region: RegionId = 'farm',
): ActionResult {
  const index = tileIndex(region, x, y);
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

function dropKey(region: RegionId, x: number, y: number, item: string): string {
  return `${DROP_PREFIX}${region}:${x},${y}:${item}`;
}

export function parseDropKey(
  key: string,
): { region: RegionId; x: number; y: number; item: string } | null {
  if (!key.startsWith(DROP_PREFIX)) return null;
  const body = key.slice(DROP_PREFIX.length);
  const colon = body.indexOf(':');
  if (colon < 0) return null;
  const region = body.slice(0, colon);
  if (region !== 'farm' && region !== 'town' && region !== 'shop' && region !== 'tavern' &&
      region !== 'river' && region !== 'square') {
    return null;
  }
  const rest = body.slice(colon + 1);
  const first = rest.indexOf(',');
  const second = rest.indexOf(':', first + 1);
  if (first < 0 || second < 0) return null;
  const x = Number(rest.slice(0, first));
  const y = Number(rest.slice(first + 1, second));
  const item = rest.slice(second + 1);
  if (!Number.isInteger(x) || !Number.isInteger(y) || item.length === 0) return null;
  return { region: region as RegionId, x, y, item };
}

export interface DropEntry {
  region: RegionId;
  x: number;
  y: number;
  item: string;
  count: number;
}

export function dropsOn(
  state: GameState,
  x: number,
  y: number,
  region: RegionId = 'farm',
): DropEntry[] {
  const out: DropEntry[] = [];
  for (const [key, count] of Object.entries(state.flags)) {
    if (count <= 0) continue;
    const parsed = parseDropKey(key);
    if (!parsed || parsed.region !== region || parsed.x !== x || parsed.y !== y) continue;
    out.push({ ...parsed, count });
  }
  return out;
}

export function isCleared(
  state: GameState,
  x: number,
  y: number,
  region: RegionId = 'farm',
): boolean {
  return state.tiles[tileIndex(region, x, y)]?.kind === 'grass';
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
  region: RegionId = 'farm',
): ActionResult {
  if (kind !== 'tree') return fail('这里没有树');
  if (isCleared(state, x, y, region)) return fail('这棵树已经砍过了');
  if (state.energy < ENERGY_COST.chop) return fail('体力不足');
  if (!spendEnergy(state, ENERGY_COST.chop)) return fail('体力不足');
  const tile = state.tiles[tileIndex(region, x, y)] ?? {};
  tile.kind = 'grass';
  state.tiles[tileIndex(region, x, y)] = tile;
  const key = dropKey(region, x, y, WOOD_ITEM);
  state.flags[key] = (state.flags[key] ?? 0) + TREE_DROP_COUNT;
  return ok(`砍倒了树，掉下 ${itemName(WOOD_ITEM)} ×${TREE_DROP_COUNT}`);
}

export function clearStone(
  state: GameState,
  x: number,
  y: number,
  kind: TileKind | undefined,
  region: RegionId = 'farm',
): ActionResult {
  if (kind !== 'stone') return fail('这里没有石头');
  if (isCleared(state, x, y, region)) return fail('这块石头已经清掉了');
  if (state.energy < STONE_ENERGY) return fail('体力不足');
  if (!spendEnergy(state, STONE_ENERGY)) return fail('体力不足');
  const tile = state.tiles[tileIndex(region, x, y)] ?? {};
  tile.kind = 'grass';
  state.tiles[tileIndex(region, x, y)] = tile;
  const key = dropKey(region, x, y, STONE_ITEM);
  state.flags[key] = (state.flags[key] ?? 0) + STONE_DROP_COUNT;
  return ok(`清掉了石头，掉下 ${itemName(STONE_ITEM)} ×${STONE_DROP_COUNT}`);
}

export function pickupAt(
  state: GameState,
  x: number,
  y: number,
  region: RegionId = 'farm',
): ActionResult {
  const drops = dropsOn(state, x, y, region);
  if (drops.length === 0) return fail('这里没有可以捡的东西');
  const picked: string[] = [];
  let total = 0;
  for (const drop of drops) {
    const key = dropKey(region, x, y, drop.item);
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
  region: RegionId = 'farm',
): ActionResult {
  const tile = state.tiles[tileIndex(region, x, y)];
  if (tile?.crop) return harvestTile(state, x, y, region);
  if (tile?.tilled) return plantSeed(state, x, y, selectedSeed, region);
  if (dropsOn(state, x, y, region).length > 0) return pickupAt(state, x, y, region);
  if (kind === 'tree') return chopTree(state, x, y, kind, region);
  if (kind === 'stone') return clearStone(state, x, y, kind, region);
  return tillTile(state, x, y, kind, region);
}

/** E 的第一优先：给已翻但未浇的地浇水。不在浇水范围时返回 null，交给交互。 */
export function waterIfPossible(
  state: GameState,
  x: number,
  y: number,
  region: RegionId = 'farm',
): ActionResult | null {
  const tile = state.tiles[tileIndex(region, x, y)];
  if (!tile?.tilled || tile.watered) return null;
  return waterTile(state, x, y, region);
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
  const keeper = npcs.find((npc) => npc.id === 'zhoutang') as TraitNpcRef | undefined;
  const price = seedPriceFor(state, crop, keeper);
  if (state.gold < price) return fail('金币不够');
  const seed = seedItem(crop);
  if (!canAdd(state, seed, 1)) return fail('背包已满');
  inventoryAdd(state, seed, 1);
  state.gold -= price;
  const off = Math.round(shopDiscount(state) * 100);
  return ok(
    off > 0
      ? `买了 ${cropName(crop)} 种子（-${price}，好感折扣 ${off}%）`
      : `买了 ${cropName(crop)} 种子（-${price}）`,
  );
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
    const price = sellPriceFor(state, item);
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

export const SHOP_BOARD_PREFIX = 'shop_';

/** 开店居民的公告板委托 id：新铺子开张，按口味挑一样作物摆柜台。 */
export function shopBoardId(npcId: string): string {
  return `${SHOP_BOARD_PREFIX}${npcId}`;
}

function shopBoardDef(state: GameState, id: string): QuestDef | null {
  const npcId = id.slice(SHOP_BOARD_PREFIX.length);
  const def = npcs.find((npc) => npc.id === npcId);
  if (!def) return null;
  const loved = def.tastes.loves.find((item) => (CROP_IDS as readonly string[]).includes(item));
  const item = loved ?? 'parsnip';
  const name = npcName(npcId);
  return {
    id,
    title: `${name}新铺子的开张订单`,
    summary: `${name}的新铺子开张了，要 2 个${cropName(item as CropId)}摆上柜台。`,
    giver: npcId,
    item,
    count: 2,
    rewardGold: 120,
    rewardHearts: 1,
  };
}

/** 已开店且委托还没做完的居民。 */
export function shopBoardIds(state: GameState): string[] {
  return npcs
    .filter((npc) => hasOpenedShop(state.flags, npc.id))
    .map((npc) => shopBoardId(npc.id))
    .filter((id) => questStatus(state.quests, id) !== 'done');
}

function boardDef(state: GameState, id: string): QuestDef {
  if (id.startsWith(SHOP_BOARD_PREFIX)) {
    const shop = shopBoardDef(state, id);
    if (shop) return shop;
  }
  if (id === BOARD_QUEST_ID) {
    // 告示板首条委托固定为数据表第一条，沿用 board_1 的存档 id。
    const base = quests[0];
    if (base) {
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
  const def = quests.find((quest) => quest.id === id);
  if (def) return def;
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

/** 每日轮换的第二条委托：按种子 + 日期从已解锁的委托里抽一条。 */
export function dailyBoardQuestId(state: GameState): string {
  const firstId = quests[0]?.id ?? BOARD_QUEST_ID;
  const pool = quests.filter(
    (quest) =>
      quest.id !== firstId &&
      (quest.requires === undefined || questStatus(state.quests, quest.requires) === 'done'),
  );
  if (pool.length === 0) return firstId;
  const rng = createRng(deriveSeed(state.seed, `board:${state.day}`), 'board');
  return pool[rng.int(0, pool.length - 1)].id;
}

export function boardSlots(state: GameState): string[] {
  const shops = shopBoardIds(state);
  if (shops.length > 0) return [BOARD_QUEST_ID, shops[0]];
  const daily = dailyBoardQuestId(state);
  return daily === BOARD_QUEST_ID ? [BOARD_QUEST_ID] : [BOARD_QUEST_ID, daily];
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
  const def = boardDef(state, id);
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
  const def = boardDef(state, id);
  if (!acceptQuest(state.quests, def)) return fail('这条委托现在接不了');
  state.flags[key] = 1;
  return ok(`已接取委托：${def.title}`);
}

export function turnInBoardQuest(state: GameState, id: string): ActionResult {
  const def = boardDef(state, id);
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
    origin: rumor.origin ?? 'observed',
    believers: rumor.believers ? rumor.believers.slice() : [rumor.source],
    importance: rumor.importance ?? 7,
    stale: rumor.stale ?? false,
  };
}

export class SimBridge {
  state: GameState;
  selectedSeed: CropId | null = 'parsnip';
  version = 0;
  slot: number;
  market: MarketSession | null = null;
  fishing: FishingSession | null = null;
  lantern: LanternSession | null = null;
  feastPlan: FeastPlan | null = null;
  feastSeating: Record<string, number> = {};
  vigil: VigilEntry[] | null = null;
  telemetry: Telemetry;
  private lastTutorialStep = -1;
  private storage: StorageLike | null;
  private now: () => number;
  private memories: Record<string, MemoryBank> = {};
  private giftCounts: Record<string, Record<string, number>> = {};
  private rumorBook: RumorBook;
  private runners: Record<string, ScheduleRunner> = {};
  private eventSeq = 0;

  private llmClient: LlmClientLike;
  private lastStoryNote: string | null = null;

  constructor(
    state: GameState,
    options: {
      storage?: StorageLike | null;
      now?: () => number;
      slot?: number;
      llm?: LlmClientLike;
      telemetryEndpoint?: string | null;
    } = {},
  ) {
    this.state = state;
    this.storage = options.storage ?? null;
    this.now = options.now ?? (() => Date.now());
    this.slot = options.slot ?? 0;
    this.llmClient = options.llm ?? createLlmClient();
    this.telemetry = new Telemetry({
      storage: options.storage ?? null,
      now: this.now,
      endpoint: options.telemetryEndpoint,
    });
    this.telemetry.bindSave(this.slot, state.seed);
    this.telemetry.setDay(state.day);
    this.rumorBook = this.rumorBookFrom(state);
    this.loadMemories(state);
    syncBoard(state.board, state.rumors);
    this.lastTutorialStep = tutorialStepOf(state)?.step ?? -1;
    this.applyOfflineReturn();
  }

  // ── 埋点 ───────────────────────────────────────────────

  track(name: TelemetryName, payload?: Record<string, unknown>): TelemetryEvent {
    this.telemetry.setDay(this.state.day);
    return this.telemetry.track(name, payload);
  }

  telemetryEvents(): TelemetryEvent[] {
    return this.telemetry.events();
  }

  /** 引导步骤旗标变化时记一条 tutorial_step。 */
  private noteTutorial(): void {
    const step = tutorialStepOf(this.state)?.step ?? -1;
    if (step === this.lastTutorialStep) return;
    this.lastTutorialStep = step;
    this.track('tutorial_step', { step: step < 0 ? 'done' : step });
  }

  /** 同步口供板；新出现的卡片即玩家听到的流言。 */
  private syncBoardWithTelemetry(): void {
    const before = this.state.board.cards.length;
    syncBoard(this.state.board, this.state.rumors);
    const cards = this.state.board.cards;
    for (let i = before; i < cards.length; i += 1) {
      const card = cards[i];
      if (!card) continue;
      this.track('rumor_received', { subject: card.subject, source: card.sourceNpc });
    }
  }

  beginSession(payload?: Record<string, unknown>): void {
    this.track('session_start', payload);
  }

  endSession(reason: string): void {
    this.track('session_end', { reason });
  }

  private loadMemories(state: GameState): void {
    this.memories = {};
    for (const [id, bank] of Object.entries(state.memories ?? {})) {
      this.memories[id] = {
        episodic: bank.episodic.slice(),
        pinned: bank.pinned.slice(),
        reflections: bank.reflections.slice(),
        chronicle: bank.chronicle.slice(),
        pendingMention: bank.pendingMention.slice(),
        eventLog: bank.eventLog.slice(),
      };
    }
  }

  private syncMemories(): void {
    const out: GameState['memories'] = {};
    for (const [id, bank] of Object.entries(this.memories)) {
      out[id] = {
        episodic: bank.episodic.slice(),
        pinned: bank.pinned.slice(),
        reflections: bank.reflections.slice(),
        chronicle: bank.chronicle.slice(),
        pendingMention: bank.pendingMention.slice(),
        eventLog: bank.eventLog.slice(),
      };
    }
    this.state.memories = out;
  }

  /** M15：离开 ≥1 天，按种子确定性补算三行摘要；不惩罚作物，高好感居民代浇。 */
  private applyOfflineReturn(): void {
    const days = offlineDaysBetween(this.state.savedAt, this.now());
    if (days < 1) return;
    if (this.state.offline.shown === false && this.state.offline.days > 0) return;
    const rumor = this.topPlayerRumor();
    recordOffline(this.state, days, { names: npcs.map((npc) => npc.name), rumor });
    if (hasCaretaker(this.state)) waterOnReturn(this.state);
  }

  offlineDays(): number {
    return offlineDaysBetween(this.state.savedAt, this.now());
  }

  offlineLog() {
    return this.state.offline;
  }

  offlineSummaryLines(): string[] {
    return this.state.offline.lines.slice();
  }

  acknowledgeOffline(): void {
    acknowledgeOffline(this.state);
    this.touch();
    this.save();
  }

  static createNew(
    now: () => number,
    options: {
      storage?: StorageLike | null;
      seed?: number;
      start?: { x: number; y: number };
      slot?: number;
      llm?: LlmClientLike;
    } = {},
  ): SimBridge {
    const timestamp = now();
    const seed = options.seed ?? timestamp >>> 0;
    const state = createNewSave(seed, timestamp);
    const start = options.start ?? { x: PLAYER_START.x, y: PLAYER_START.y };
    state.player.x = start.x;
    state.player.y = start.y;
    return new SimBridge(state, {
      storage: options.storage,
      now,
      slot: options.slot ?? 0,
      llm: options.llm,
    });
  }

  static loadOrDefault(
    storage: StorageLike | null,
    now: () => number,
    options: {
      start?: { x: number; y: number };
      seed?: number;
      slot?: number;
      llm?: LlmClientLike;
    } = {},
  ): SimBridge {
    const slot = options.slot ?? readActiveSlot(storage ? asSaveStorage(storage) : null);
    if (storage) {
      const adapter = asSaveStorage(storage);
      const main = loadGame(adapter, { slot });
      if (main.ok) return new SimBridge(main.state, { storage, now, slot, llm: options.llm });
      // 主档损坏：保留原档，尝试上一版备份，最后才开新档。
      const backup = loadGame(adapter, { backup: true, slot });
      if (backup.ok) return new SimBridge(backup.state, { storage, now, slot, llm: options.llm });
    }
    return SimBridge.createNew(now, {
      storage,
      start: options.start,
      seed: options.seed,
      slot,
      llm: options.llm,
    });
  }

  static slotSummaries(storage: StorageLike | null): SlotSummary[] {
    if (!storage) {
      return Array.from({ length: SAVE_SLOTS }, (_, slot) => ({
        slot,
        day: null,
        gold: null,
        season: null,
        savedAt: null,
      }));
    }
    const adapter = asSaveStorage(storage);
    return Array.from({ length: SAVE_SLOTS }, (_, slot) => slotSummary(adapter, slot));
  }

  /** 切换存档槽：先保存当前槽，再读取目标槽（无档则新开）。 */
  switchSlot(slot: number): ActionResult {
    if (!isValidSlot(slot)) return fail('没有这个存档槽');
    if (slot === this.slot) return fail('已经在这个存档槽');
    this.save();
    this.slot = slot;
    if (this.storage) writeActiveSlot(asSaveStorage(this.storage), slot);
    const loaded = this.storage
      ? loadGame(asSaveStorage(this.storage), { slot })
      : { ok: false as const, reason: 'no storage', raw: null, backup: null };
    if (loaded.ok) {
      this.replaceState(loaded.state);
      return ok(`读取了存档槽 ${slot + 1}`);
    }
    const fresh = SimBridge.createNew(this.now, {
      storage: this.storage,
      slot,
    });
    this.replaceState(fresh.state);
    this.save();
    return ok(`存档槽 ${slot + 1} 开了新档`);
  }

  private replaceState(next: GameState): void {
    this.state = next;
    this.telemetry.bindSave(this.slot, next.seed);
    this.telemetry.setDay(next.day);
    this.lastTutorialStep = tutorialStepOf(next)?.step ?? -1;
    this.market = null;
    this.fishing = null;
    this.lantern = null;
    this.feastPlan = null;
    this.feastSeating = {};
    this.vigil = null;
    this.runners = {};
    this.memories = {};
    this.giftCounts = {};
    this.eventSeq = 0;
    this.rumorBook = this.rumorBookFrom(next);
    this.loadMemories(next);
    syncBoard(next.board, next.rumors);
    this.touch();
  }

  // ── 区域 ───────────────────────────────────────────────

  region(): RegionId {
    return regionOfState(this.state);
  }

  switchRegion(target: RegionId, spawn?: { x: number; y: number }): ActionResult {
    setRegionOfState(this.state, target);
    if (spawn) {
      this.state.player.x = spawn.x;
      this.state.player.y = spawn.y;
    }
    this.touch();
    this.save();
    return ok(`来到了${REGION_NAMES[target]}`);
  }

  // ── 天气与节日 ─────────────────────────────────────────

  weather(): Weather {
    return weatherOf(this.state);
  }

  festivalToday(): boolean {
    return festivalOfDay(this.state.day) !== null;
  }

  festivalDoneToday(): boolean {
    return festivalDone(this.state);
  }

  clockPaused(): boolean {
    return isFestivalPaused(this.state);
  }

  startMarket(): ActionResult {
    if (!this.festivalToday()) return fail('今天不是春分集市');
    if (this.festivalDoneToday()) return fail('今天的集市已经收摊了');
    if (this.state.minutes < FESTIVAL.startMinutes || this.state.minutes >= FESTIVAL.endMinutes) {
      return fail(`集市 ${formatClock(FESTIVAL.startMinutes)}–${formatClock(FESTIVAL.endMinutes)} 开张`);
    }
    if (this.market && !this.market.finished) return fail('集市已经开始了');
    this.market = startMarketSession(this.state.seed, this.state.day);
    this.track('festival_start', { kind: 'spring_market' });
    this.touch();
    return ok('春分集市开张！60 秒内跑完 5 个订单。');
  }

  marketTick(realMs: number): ActionResult | null {
    if (!this.market) return null;
    const wasFinished = this.market.finished;
    tickMarket(this.market, realMs);
    if (!wasFinished && this.market.finished) return this.settleMarket();
    this.touch();
    return null;
  }

  marketDeliver(stall: CropId): ActionResult {
    if (!this.market) return fail('集市还没开始');
    const result = deliverAt(this.market, stall);
    if (result === 'wrong') return fail(`这个摊位不是当前订单要的${cropName(stall)}`);
    if (result === 'finished' || this.market.finished) return this.settleMarket();
    this.touch();
    const order = nextOrder(this.market);
    return ok(
      order
        ? `交付了${cropName(stall)}，下一单：${cropName(order.crop)}`
        : '订单全部完成！',
    );
  }

  marketProgress(): number {
    return this.market ? marketProgress(this.market) : 0;
  }

  marketOrder(): { stall: CropId; crop: CropId } | null {
    return this.market ? nextOrder(this.market) : null;
  }

  private settleMarket(): ActionResult {
    if (!this.market) return fail('集市还没开始');
    const session = this.market;
    const reward = marketReward(session);
    applyFestivalReward(this.state, reward);
    for (const def of npcs) {
      const npc = this.ensureNpc(def.id);
      npc.hearts = Math.min(MAX_HEART, npc.hearts + reward.hearts);
    }
    this.market = null;
    this.remember('laomai', 'npc_event', `春分集市收摊，农场主跑完了 ${reward.ordersDone} 个订单`, ['player']);
    this.storyEvent({ type: 'festival', festival: 'spring_market', day: this.state.day });
    this.track('festival_end', { kind: 'spring_market', orders: reward.ordersDone });
    this.touch();
    this.save();
    return ok(
      `集市收摊：完成 ${reward.ordersDone}/5 个订单，+${reward.gold} 金币，全镇好感 +${reward.hearts}`,
    );
  }

  private touch(): void {
    this.version += 1;
  }

  getTile(x: number, y: number): TileState {
    return this.state.tiles[tileIndex(this.region(), x, y)] ?? {};
  }

  // ── 时间 ───────────────────────────────────────────────

  tick(realMs: number): { dayRolled: boolean } {
    if (!Number.isFinite(realMs) || realMs <= 0) return { dayRolled: false };
    if (isFestivalPaused(this.state)) return { dayRolled: false };
    const delta = realMs * GAME_MINUTES_PER_REAL_MS;
    const toEnd = DAY_END_MINUTES - this.state.minutes;
    if (toEnd <= 0 || delta >= toEnd) {
      advanceMinutes(this.state, Math.max(1, toEnd));
      this.afterDayRoll();
      return { dayRolled: true };
    }
    const before = this.state.minutes;
    advanceMinutes(this.state, delta);
    if (before < LATE_NIGHT.fromMinutes && this.state.minutes >= LATE_NIGHT.fromMinutes) {
      this.observeAction('wander', { time: '深夜' });
    }
    return { dayRolled: false };
  }

  sleep(): SleepReport {
    const report = sleepAndSettle(this.state);
    this.processDayRoll();
    report.verdict = this.state.reputation.verdict;
    this.save();
    this.touch();
    this.track('day_end', { day: this.state.day, gold: Math.round(this.state.gold), payout: report.payout });
    return report;
  }

  private afterDayRoll(): void {
    this.processDayRoll();
    this.save();
    this.touch();
    this.track('day_end', { day: this.state.day, gold: Math.round(this.state.gold), collapsed: true });
  }

  /** 日切：编年史 / 镇民评价 / 流言变异同步 / 错投的信推断 / 镇报 / 门廊 / 推断流言。 */
  private processDayRoll(): void {
    const day = this.state.day;
    if (isChronicleDayAfter(day)) this.writeChronicles(day - 1);
    ensureLetterBook(this.state, npcs.map((npc) => npc.id));
    this.settleLetters(day);
    this.settleSpread(day);
    this.settleRumors(day);
    this.rollSpontaneous(day);
    this.syncBoardWithTelemetry();
    this.state.reputation = computeReputation(
      this.state.rumors,
      this.allPlayerEvents(),
      day,
    );
    this.state.newspaper = buildNewspaper(this.state, {
      action: this.lastActionLine(),
      rumors: this.state.rumors,
    });
    settlePorchSleep(this.state);
    this.settleInferred(day);
    this.settleCommitments(day);
    this.syncMemories();
  }

  /** 流言 3 跳必死：ttl 到 0 即出队，够格的沉淀进 townlog.seeds。 */
  private settleRumors(day: number): void {
    const added = settleSeeds(this.rumorBook, day);
    if (added.length > 0) this.syncRumors();
  }

  /** 每人每天最多传播 1 条流言：把自己信的流言说给另一位在镇居民。 */
  private settleSpread(day: number): void {
    const active = npcs.filter((npc) => !this.hasLeftTown(npc.id)).map((npc) => npc.id);
    if (active.length < 2) return;
    let changed = false;
    for (const npcId of active) {
      if (!canSpread(this.rumorBook, npcId, day)) continue;
      const holding = this.rumorBook.rumors
        .filter(
          (rumor) =>
            rumor.ttl > 0 &&
            rumor.path.every((hop) => hop.day !== day) &&
            (rumor.source === npcId || rumor.believers.includes(npcId)),
        )
        .sort((a, b) => b.confidence - a.confidence || (a.id < b.id ? -1 : 1));
      const rumor = holding[0];
      if (!rumor) continue;
      const rng = createRng(deriveSeed(this.state.seed, `spread:${day}:${npcId}`), 'spread');
      const others = active.filter((id) => id !== npcId);
      const fresh = others.filter((id) => !rumor.believers.includes(id));
      const pool = fresh.length > 0 ? fresh : others;
      const target = pool[rng.int(0, pool.length - 1)];
      const next = bookSpreadRumor(this.rumorBook, { rumorId: rumor.id, from: npcId, to: target, day });
      if (next) changed = true;
    }
    if (changed) this.syncRumors();
  }

  /** 居民自发事件：日切按种子掷骰，写入事件（npc_event, importance 9）并挂 pendingMention。 */
  private rollSpontaneous(day: number): void {
    const flags = this.state.flags;
    const keyed = (prefix: string) =>
      Object.keys(flags)
        .filter((key) => key.startsWith(prefix) && flags[key] > 0)
        .map((key) => key.slice(prefix.length));
    const events = rollSpontaneousEvents(
      this.state.seed,
      day,
      npcs.map((npc) => ({ id: npc.id, name: npc.name })),
      {
        marriedPairs: keyed('spontaneous:married:'),
        openedShops: keyed('spontaneous:shop:'),
        leftTown: keyed('spontaneous:left:'),
      },
    );
    for (const event of events) {
      const flag = spontaneousFlagKey(event);
      if (flag) flags[flag] = day;
      if (event.kind === 'wedding') {
        // 全镇 12 人各写一条 pin，人人都会提起这桩喜事。
        for (const def of npcs) {
          this.remember(def.id, 'npc_event', event.text, event.residents, event.valence, true, undefined, {
            mention: true,
          });
        }
        continue;
      }
      if (event.kind === 'leave_town') {
        // 离镇者从日程里消失；留下的人各记一条并挂 pendingMention。
        const leaver = event.residents[0];
        for (const def of npcs) {
          this.remember(
            def.id,
            'npc_event',
            event.text,
            event.residents,
            event.valence,
            def.id !== leaver,
            undefined,
            { mention: true },
          );
        }
        continue;
      }
      for (const npcId of event.residents) {
        this.remember(npcId, 'npc_event', event.text, event.residents, event.valence, false, undefined, {
          mention: true,
        });
      }
      if (event.kind === 'quarrel') this.broadcastQuarrel(event, day);
    }
    if (events.length > 0) this.syncMemories();
  }

  /** 吵架：两位当事人各播一次，流言路径记下谁传给谁。 */
  private broadcastQuarrel(event: SpontaneousEvent, day: number): void {
    const [first, second] = event.residents;
    if (!first || !second) return;
    const id = `quarrel:${day}:${first}:${second}`;
    const rumor = createRumor({
      id,
      subject: first,
      claim: event.text,
      valence: event.valence,
      origin: 'observed',
      source: first,
      ttl: 2,
    });
    if (bookAddRumor(this.rumorBook, rumor) !== rumor) return;
    bookSpreadRumor(this.rumorBook, { rumorId: id, from: first, to: second, day });
    bookSpreadRumor(this.rumorBook, { rumorId: id, from: second, to: first, day });
    this.syncRumors();
  }

  /** M10：逾期未履行的承诺 −1 心，并生成 inferred 流言「他说话不算数」。 */
  private settleCommitments(day: number): void {
    const broken = settleOverdueCommitments(this.state.commitments, day);
    for (const entry of broken) {
      const npc = this.ensureNpc(entry.npcId);
      npc.hearts = Math.max(0, npc.hearts - COMMITMENT_BREAK_HEARTS);
      const rumor = commitmentBreakRumor(day, entry.npcId);
      bookAddRumor(
        this.rumorBook,
        createRumor({
          id: rumor.id,
          subject: rumor.subject,
          claim: rumor.claim,
          valence: rumor.valence,
          origin: rumor.origin,
          source: rumor.source,
          confidence: rumor.confidence,
          refs: rumor.refs,
        }),
      );
      this.remember(
        entry.npcId,
        'rumor_false',
        `农场主答应给的${this.itemLabel(entry.item)}没给`,
        ['player'],
        -1,
      );
    }
    if (broken.length > 0) {
      this.syncRumors();
      this.syncBoardWithTelemetry();
    }
  }

  private writeChronicles(chronicleDay: number): void {
    const ids = npcs.map((npc) => npc.id);
    for (const def of npcs) {
      const bank = this.memoryFor(def.id);
      const entry = buildChronicle(
        this.state.seed,
        def.id,
        def.name,
        chronicleDay,
        bank,
        this.rumors(),
      );
      writeChronicle(bank, entry);
    }
    scheduleChronicleMentions(this.state.seed, chronicleDay + 1, ids, this.memories);
  }

  private settleInferred(day: number): void {
    for (const def of npcs) {
      const npc = this.state.npcs[def.id];
      if (!npc) continue;
      const visited = this.state.flags[`visit:${def.id}:${day}`] === 1;
      if (!shouldInfer(npc.hearts, visited)) continue;
      bookAddRumor(this.rumorBook, createRumor(inferredRumorInput(day, def.id)));
    }
    this.syncRumors();
  }

  private settleLetters(day: number): void {
    const hits = settleLetterInferences(this.state, day);
    for (const letter of hits) {
      const npc = this.ensureNpc(letter.to);
      npc.hearts = Math.max(0, npc.hearts - LETTER_INFER_HEART_PENALTY);
      this.remember(letter.to, 'refuse_invite', `${npcName(letter.to)}知道你拆了他的信`, ['player'], -1);
    }
  }

  private allPlayerEvents(): GameState['memories'][string]['eventLog'] {
    const out: GameState['memories'][string]['eventLog'] = [];
    for (const bank of Object.values(this.memories)) {
      for (const event of bank.eventLog) {
        if (!event.subjects.includes('player') && event.actor !== 'player') continue;
        if (out.some((seen) => seen.id === event.id)) continue;
        out.push(event);
      }
    }
    return out;
  }

  private lastActionLine(): string {
    let text = '';
    for (const bank of Object.values(this.memories)) {
      for (const event of bank.eventLog) {
        if (!event.text) continue;
        if (!event.subjects.includes('player')) continue;
        text = event.text;
      }
    }
    return text || `第 ${this.state.day} 天，镇上照旧。`;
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
    this.noteTutorial();
    return ok(`切换到 ${cropName(slot.crop)} 种子（剩 ${slot.count}）`);
  }

  // ── 耕种 ───────────────────────────────────────────────

  till(x: number, y: number, kind: TileKind | undefined): ActionResult {
    const result = this.apply(tillTile(this.state, x, y, kind, this.region()));
    if (result.ok) this.storyEvent({ type: 'action', action: 'till', day: this.state.day });
    return result;
  }

  plant(x: number, y: number): ActionResult {
    const result = this.apply(plantSeed(this.state, x, y, this.selectedSeed, this.region()));
    if (result.ok) this.telemetry.once('first_plant', { crop: this.selectedSeed ?? '' });
    return result;
  }

  water(x: number, y: number): ActionResult {
    return this.apply(waterTile(this.state, x, y, this.region()));
  }

  harvest(x: number, y: number): ActionResult {
    const result = this.apply(harvestTile(this.state, x, y, this.region()));
    if (result.ok) this.telemetry.once('first_harvest');
    return result;
  }

  chop(x: number, y: number, kind: TileKind | undefined): ActionResult {
    const result = this.apply(chopTree(this.state, x, y, kind, this.region()));
    if (result.ok) {
      this.observeAction('chop');
      this.storyEvent({ type: 'action', action: 'chop', day: this.state.day });
    }
    return result;
  }

  clearStone(x: number, y: number, kind: TileKind | undefined): ActionResult {
    return this.apply(clearStone(this.state, x, y, kind, this.region()));
  }

  pickup(x: number, y: number): ActionResult {
    return this.apply(pickupAt(this.state, x, y, this.region()));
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
    return dropsOn(this.state, x, y, this.region());
  }

  cleared(x: number, y: number): boolean {
    return isCleared(this.state, x, y, this.region());
  }

  /** 空格：按目标格上下文决定 收获 / 锄地 / 播种。 */
  spaceAction(x: number, y: number, kind: TileKind | undefined): ActionResult {
    // getTile 返回存档里的活对象，动作前先取布尔快照。
    const hadCrop = Boolean(this.getTile(x, y).crop);
    const result = this.apply(spaceAction(this.state, x, y, kind, this.selectedSeed, this.region()));
    if (result.ok) {
      const after = this.getTile(x, y);
      if (hadCrop) this.telemetry.once('first_harvest');
      else if (after.crop) this.telemetry.once('first_plant', { crop: after.crop.crop });
    }
    return result;
  }

  /** E 的第一优先：给已翻但未浇的地浇水。不在浇水范围时返回 null，交给交互。 */
  waterIfPossible(x: number, y: number): ActionResult | null {
    const result = waterIfPossible(this.state, x, y, this.region());
    if (!result) return null;
    return this.apply(result);
  }

  private apply(result: ActionResult): ActionResult {
    if (result.ok) {
      this.touch();
      this.save();
      this.noteTutorial();
    }
    return result;
  }

  // ── 经济 ───────────────────────────────────────────────

  buySeed(crop: CropId): ActionResult {
    return this.apply(buySeed(this.state, crop));
  }

  shipAll(): ActionResult {
    const result = this.apply(shipAll(this.state));
    if (result.ok) this.observeAction('ship', { number: 1 });
    return result;
  }

  acceptBoardQuest(id: string): ActionResult {
    const result = this.apply(acceptBoardQuest(this.state, id));
    if (result.ok) this.track('quest_accept', { id });
    return result;
  }

  boardQuestInfo(id: string = BOARD_QUEST_ID): BoardQuestInfo {
    return boardQuestInfo(this.state, id);
  }

  boardSlots(): string[] {
    return boardSlots(this.state);
  }

  turnInBoardQuest(id: string = BOARD_QUEST_ID): ActionResult {
    const def = boardDef(this.state, id);
    const result = turnInBoardQuest(this.state, id);
    if (!result.ok) return result;
    const npc = this.ensureNpc(def.giver);
    npc.hearts = Math.min(MAX_HEART, npc.hearts + def.rewardHearts);
    this.remember(def.giver, 'quest_done', `农场主交付了委托：${def.title}`, ['player']);
    this.track('quest_done', { id, rewardGold: def.rewardGold });
    this.touch();
    this.save();
    return ok(
      `交付了委托：${def.title}（+${def.rewardGold} 金币，${npcName(def.giver)}好感 +${def.rewardHearts}）`,
    );
  }

  /** 当前 NPC 是委托人且有进行中的委托时返回该委托（告示板两槽 + 后续按 id 匹配）。 */
  questForGiver(npcId: string): QuestDef | null {
    for (const id of this.boardSlots()) {
      const def = boardDef(this.state, id);
      if (def.giver !== npcId) continue;
      if (questStatus(this.state.quests, def.id) === 'active') return def;
    }
    return null;
  }

  canTurnInGiver(npcId: string): boolean {
    const def = this.questForGiver(npcId);
    if (!def) return false;
    return canTurnIn(this.state.quests, def, this.state.inventory);
  }

  turnInFromGiver(npcId: string): ActionResult {
    const def = this.questForGiver(npcId);
    if (!def) return fail('这位居民现在没有委托');
    return this.turnInBoardQuest(def.id);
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
    if (this.hasLeftTown(npcId)) return null;
    let runner = this.runners[npcId];
    if (!runner) {
      runner = createScheduleRunner(schedules, npcId);
      this.runners[npcId] = runner;
    }
    if (!this.hasOpenedShop(npcId)) return runner.positionAt(this.state.day, this.state.minutes);
    const nodes = overlayNode(runner.nodesForDay(this.state.day), this.shopNodeFor(npcId));
    return resolvePosition(nodes, this.state.minutes, schedules.moveMinutesPerTile);
  }

  /** 离镇居民：存档 flag 记着就不再出现在日程里，重启后仍然有效。 */
  hasLeftTown(npcId: string): boolean {
    return hasLeftTown(this.state.flags, npcId);
  }

  hasOpenedShop(npcId: string): boolean {
    return hasOpenedShop(this.state.flags, npcId);
  }

  /** 开店后的营业节点：10:00–15:00 在自家门口支摊。 */
  private shopNodeFor(npcId: string): ScheduleNode {
    const def = npcs.find((npc) => npc.id === npcId);
    const spot = shopSpot(def?.home ?? { place: '广场', x: 32, y: 30 });
    return {
      from: SHOP_WINDOW.from,
      to: SHOP_WINDOW.to,
      state: SHOP_WINDOW.state,
      place: spot.place,
      x: spot.x,
      y: spot.y,
    };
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
    this.state.flags[`visit:${npcId}:${this.state.day}`] = 1;
    this.storyEvent({ type: 'talk', npcId, day: this.state.day, region: this.region() });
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
    valence: -1 | 0 | 1 = 0,
    pin = false,
    importance?: number,
    options: { taint?: boolean; mention?: boolean } = {},
  ): WorldEvent {
    this.eventSeq += 1;
    const event = makeEvent({
      seq: this.eventSeq,
      day: this.state.day,
      kind,
      actor: npcId,
      subjects,
      text,
      valence,
      pin,
      importance,
      taint: options.taint === true,
    });
    rememberEvent(this.memoryFor(npcId), event, {
      ownerId: npcId,
      ...(options.mention ? { mention: true } : {}),
    });
    this.syncMemories();
    return event;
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
    const tastes = tastesForCrop(this.state.seed, def as unknown as TraitNpcRef, def.tastes);
    const result = socialGiveGift(social, item, this.state.day, tastes);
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
      result.correct ? 1 : -1,
    );
    this.observeAction('gift');
    this.storyEvent({ type: 'action', action: 'gift', day: this.state.day });
    this.track('gift_sent', { npcId, item, correct: result.correct, hearts: result.hearts });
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
    this.syncBoardWithTelemetry();
    this.storyEvent({ type: 'rumor', claim: input.claim, day: this.state.day });
    return rumor;
  }

  spreadRumor(rumorId: string, from: string, to: string): RumorRecord | null {
    const next = bookSpreadRumor(this.rumorBook, {
      rumorId,
      from,
      to,
      day: this.state.day,
    });
    if (next) {
      this.syncRumors();
      this.syncBoardWithTelemetry();
      this.storyEvent({ type: 'rumor', claim: next.claim, day: this.state.day });
    }
    return next;
  }

  /** 读档：流言队列、镇史种子与传播记账一起从存档恢复（v5 起落盘）。 */
  private rumorBookFrom(state: GameState): RumorBook {
    const book = createRumorBook(state.rumors.map(toRumorRecord));
    book.seeds = (state.townlog?.seeds ?? []).map((seed) => ({
      ...seed,
      detail: { ...seed.detail },
      refs: seed.refs.slice(),
    }));
    book.spreadLog = { ...(state.townlog?.spreadLog ?? {}) };
    return book;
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
      origin: rumor.origin,
      believers: rumor.believers.slice(),
      importance: rumor.importance,
      stale: rumor.stale,
    }));
    this.state.townlog = {
      seeds: this.rumorBook.seeds.map((seed) => ({
        ...seed,
        detail: { ...seed.detail },
        refs: seed.refs.slice(),
      })),
      spreadLog: { ...this.rumorBook.spreadLog },
    };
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
    const reply = templateReply({
      npc,
      intent,
      hearts: npcState?.hearts ?? 0,
      context: mergedContext,
    });
    const bank = this.memories[npcId];
    if (bank) {
      const mention = consumeChronicleMention(bank);
      if (mention) {
        reply.say = chronicleMentionLine(mention, this.mentionEventText(bank, mention.refs));
        this.syncMemories();
      } else {
        const event = consumeEventMention(bank);
        if (event) {
          reply.say = eventMentionLine(event);
          this.syncMemories();
        }
      }
    }
    return reply;
  }

  private mentionEventText(bank: MemoryBank, refs: readonly string[]): string | undefined {
    for (const ref of refs) {
      const event = [...bank.pinned, ...bank.episodic, ...bank.eventLog].find(
        (item) => item.id === ref,
      );
      if (event) return event.text;
    }
    return undefined;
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


  // ── M09 年历与性格翻转 ─────────────────────────────────

  yearCalendar(): YearCalendar {
    return calendarFor(this.state.seed, npcs as unknown as TraitNpcRef[]);
  }

  calendarLines(): string[] {
    return calendarHeadline(this.yearCalendar(), (id) => cropName(id));
  }

  npcTraits(npcId: string): string[] {
    return this.yearCalendar().activeTraits[npcId] ?? [];
  }

  npcTastes(npcId: string): { loves: string[]; likes: string[]; dislikes: string[] } | null {
    const def = npcs.find((npc) => npc.id === npcId);
    if (!def) return null;
    return tastesForCrop(this.state.seed, def as unknown as TraitNpcRef, def.tastes);
  }

  npcMotif(npcId: string): number[] {
    const def = npcs.find((npc) => npc.id === npcId);
    if (!def) return [0, 4, 7];
    return motifNotes(this.state.seed, def.motif);
  }

  npcMotifHz(npcId: string): number[] {
    return this.npcMotif(npcId).map((note) => motifFrequencies(this.state.seed, [note])[0]);
  }

  traitFlavor(npcId: string): string {
    const traits = this.npcTraits(npcId);
    if (traits.length === 0) return '';
    return `（${npcName(npcId)}：${traits.join('、')}）`;
  }

  // ── 采集 / 钓鱼 / 制作 ─────────────────────────────────

  gatherSpotsHere(): GatherSpot[] {
    return gatherSpots(this.state.seed, this.state.day, this.region());
  }

  gatherAt(x: number, y: number): ActionResult {
    const item = gatherItemAt(this.state, this.region(), x, y);
    if (!item) return fail('这里没有可采的东西');
    this.storyEvent({ type: 'action', action: 'gather', day: this.state.day });
    this.touch();
    this.save();
    return ok(`采到了${gatherItemName(item)}`);
  }

  startFishing(): ActionResult {
    if (this.region() !== 'river') return fail('要到河边才能钓鱼');
    if (this.fishing?.active) return fail('鱼竿已经甩出去了');
    if (this.state.energy < ENERGY_COST.fish) return fail('体力不够钓鱼');
    spendEnergy(this.state, ENERGY_COST.fish);
    this.fishing = startFishingSession(this.state.seed, this.state.day, this.state.minutes);
    this.touch();
    return ok('甩竿了，光标落在绿区时收杆');
  }

  fishingTick(realMs: number): void {
    if (!this.fishing?.active) return;
    tickFishing(this.fishing, realMs / 1000);
    this.touch();
  }

  fishingInZone(): boolean {
    return this.fishing ? fishingInZone(this.fishing) : false;
  }

  fishingReel(): ActionResult {
    if (!this.fishing?.active) return fail('还没甩竿');
    const item = reelFishing(this.fishing, this.state.seed, this.state.day);
    if (!item) {
      this.touch();
      return fail('鱼跑了');
    }
    const result = catchFish(this.state, item);
    this.touch();
    this.save();
    return { ok: result.ok, message: result.message };
  }

  recipes(): readonly typeof RECIPES[number][] {
    return RECIPES;
  }

  craft(recipeId: string): ActionResult {
    const result = craftRecipe(this.state, recipeId);
    if (result.ok) {
      this.touch();
      this.save();
    }
    return result;
  }

  itemLabel(item: string): string {
    if (isSeedItem(item)) return `${cropName(item.slice(0, -5) as CropId)}种子`;
    if (isCropItem(item)) return cropName(item);
    if (isGatherItem(item)) return gatherItemName(item);
    if (item === 'herb_salve') return '草药膏';
    if (item === 'moon_tea') return '月光茶';
    if (item === 'berry_jam') return '果酱';
    return item;
  }

  itemValue(item: string): number | null {
    return itemPrice(item);
  }

  // ── M04 深夜班次 ───────────────────────────────────────

  nightActive(): boolean {
    return nightShiftActive(this.state.day, this.state.minutes);
  }

  nightWorkers(): string[] {
    return nightShiftsAt(this.state.day, this.state.minutes).map((shift) => shift.npcId);
  }

  isNightWorker(npcId: string): boolean {
    return nightShiftFor(npcId) !== undefined;
  }

  nightSecret(npcId: string): ActionResult {
    if (!nightSecretAvailable(this.state, npcId)) return fail('这个点他不说夜里的秘密');
    const secret = listenNightSecret(this.state, npcId);
    if (!secret) return fail('今晚已经听过这条夜话了');
    this.storyEvent({ type: 'night_secret', npcId, day: this.state.day });
    this.touch();
    this.save();
    return ok(secret.text);
  }

  // ── M06 窗灯 ───────────────────────────────────────────

  windowState(npcId: string): WindowState {
    return windowStateFor(this.state, npcId);
  }

  seeWindow(npcId: string): WindowState {
    const state = markWindowSeen(this.state, npcId);
    this.touch();
    return state;
  }

  seenWindow(npcId: string): WindowState | null {
    return seenWindow(this.state, npcId);
  }

  seenWindows(): SeenWindow[] {
    return seenWindowList(this.state);
  }

  windowStates(): { npcId: string; state: WindowState }[] {
    return npcs.map((npc) => ({ npcId: npc.id, state: this.windowState(npc.id) }));
  }

  windowLabel(code: WindowState): string {
    return WINDOW_STATES[code]?.name ?? '暗';
  }

  // ── M07 共建基金 ───────────────────────────────────────

  ledgerOpen(): boolean {
    return ledgerOpen(this.state);
  }

  ledger(): LedgerRow[] {
    return ledgerRows(this.state);
  }

  donate(id: string, amount: number): ActionResult {
    const result = fundDonate(this.state, id, amount);
    if (result.ok) {
      this.storyEvent({ type: 'action', action: 'donate', day: this.state.day });
      this.touch();
      this.save();
    }
    return { ok: result.ok, message: result.message };
  }

  canDonate(id: string): boolean {
    return canDonate(this.state, id);
  }

  fundBuilt(): string[] {
    return fundBuilt(this.state);
  }

  isBuilt(id: string): boolean {
    return isBuilt(this.state, id);
  }

  communityScore(): number {
    return fundCommunityScore(this.state);
  }

  // ── M08 四季仪式 ───────────────────────────────────────

  festivalKind(): FestivalId | null {
    return festivalOfDay(this.state.day);
  }

  startLantern(npcId: string): ActionResult {
    if (this.festivalKind() !== 'summer_lantern') return fail('今天是夏至河灯才放灯');
    if (this.festivalDoneToday()) return fail('河灯已经放完了');
    const npc = this.ensureNpc(npcId);
    this.lantern = startLantern(npcId, this.npcMotif(npcId), npc.hearts);
    this.track('festival_start', { kind: 'summer_lantern' });
    this.touch();
    return ok(`听清了${npcName(npcId)}的三音动机，跟着按下对应的键`);
  }

  lanternPress(semitone: number): ActionResult {
    if (!this.lantern) return fail('没有在放河灯');
    const result = pressLantern(this.lantern, semitone);
    this.touch();
    if (result === 'ok') return ok('接上了');
    if (result === 'wrong') return fail(`接错了，还剩 ${this.lantern.attempts} 次`);
    if (result === 'failed') return this.settleRitual('summer_lantern', 0);
    return this.settleRitual('summer_lantern', 1);
  }

  startFeast(): ActionResult {
    if (this.festivalKind() !== 'autumn_feast') return fail('今天是秋分才摆丰收宴');
    if (this.festivalDoneToday()) return fail('宴席已经散了');
    const guests = npcs.map((npc) => ({ id: npc.id, dislikes: npc.tastes.dislikes }));
    this.feastPlan = feastPlan(this.state.seed, this.state.day, guests, this.rumors());
    this.feastSeating = {};
    this.track('festival_start', { kind: 'autumn_feast' });
    this.touch();
    return ok('按流言给 12 个人排座');
  }

  seatGuest(npcId: string, seat: number): ActionResult {
    if (!this.feastPlan) return fail('宴席还没开始');
    if (seat < 0 || seat >= 12) return fail('没有这个座位');
    const taken = Object.entries(this.feastSeating).find(([id, s]) => s === seat && id !== npcId);
    if (taken) return fail('这个座位有人了');
    this.feastSeating[npcId] = seat;
    this.touch();
    return ok(`${npcName(npcId)} 坐到了 ${seat + 1} 号位`);
  }

  feastCheck() {
    if (!this.feastPlan) return { ok: false, cold: [], reasons: ['宴席还没开始'] };
    return checkFeast(this.feastPlan, this.feastSeating);
  }

  autoSeatFeast(): ActionResult {
    if (!this.feastPlan) return fail('宴席还没开始');
    this.feastSeating = solveFeast(this.feastPlan);
    this.touch();
    const check = this.feastCheck();
    return ok(check.ok ? '按流言排好了座位，没人冷场' : '排不出让所有人都满意的座位');
  }

  settleFeast(): ActionResult {
    if (!this.feastPlan) return fail('宴席还没开始');
    const check = this.feastCheck();
    const good = check.ok;
    return this.settleRitual('autumn_feast', good ? 1 : 0);
  }

  startVigil(): ActionResult {
    if (this.festivalKind() !== 'winter_vigil') return fail('今天是冬至才守夜');
    if (this.festivalDoneToday()) return fail('今夜已经守过了');
    this.vigil = vigilEntries(
      this.state,
      npcs.map((npc) => npc.id),
    );
    this.track('festival_start', { kind: 'winter_vigil' });
    this.touch();
    return ok('每位居民念出自己的编年史，你来回应三个词');
  }

  vigilWords(): string[] {
    return this.vigil ? this.vigil.map((entry) => entry.entry.anchor) : [];
  }

  answerVigil(words: string[]): VigilOutcome {
    if (this.festivalKind() !== 'winter_vigil') {
      return { ok: false, words: [], matched: [], message: '今天不是冬至守夜' };
    }
    if (this.festivalDoneToday()) {
      return { ok: false, words: [], matched: [], message: '今夜已经守过了' };
    }
    const outcome = answerVigil(this.state, words);
    if (outcome.ok) this.settleRitual('winter_vigil', 1);
    this.touch();
    this.save();
    return outcome;
  }

  private settleRitual(kind: FestivalId, quality: number): ActionResult {
    const gold = kind === 'summer_lantern' ? quality * 60 : kind === 'autumn_feast' ? quality * 80 + 20 : 60;
    this.state.gold += gold;
    this.state.flags[`${FESTIVAL_FLAG_PREFIX}${this.state.day}`] = 1;
    let hearts = 0;
    if (quality > 0) {
      for (const def of npcs) {
        const npc = this.ensureNpc(def.id);
        const before = npc.hearts;
        npc.hearts = Math.min(MAX_HEART, npc.hearts + 1);
        if (npc.hearts !== before) hearts += 1;
      }
    }
    this.lantern = null;
    this.feastPlan = null;
    this.feastSeating = {};
    this.vigil = null;
    this.storyEvent({ type: 'festival', festival: kind, day: this.state.day });
    this.track('festival_end', { kind, quality });
    this.touch();
    this.save();
    const name = kind === 'summer_lantern' ? '夏至河灯' : kind === 'autumn_feast' ? '秋分丰收宴' : '冬至守夜';
    return ok(`${name}结束：+${gold} 金币，${hearts} 位居民好感 +1`);
  }

  // ── M14 留声机 ─────────────────────────────────────────

  records(): RecordDef[] {
    return RECORD_IDS.map((id) => RECORDS[id]);
  }

  collectedRecords(): string[] {
    return this.state.records.slice();
  }

  collectRecord(id: string): boolean {
    const added = collectRecord(this.state, id);
    if (added) {
      this.touch();
      this.save();
    }
    return added;
  }

  currentRecord(): RecordDef {
    return currentRecord(this.state);
  }

  switchRecord(id: RecordId): ActionResult {
    const result = switchRecord(this.state, id);
    if (result.ok) {
      this.touch();
      this.save();
    }
    return result;
  }

  recordTopics(): string[] {
    return recordTopics(this.state);
  }

  bgm(): { layer: string; bpm: number; night: boolean } {
    return bgmLayer(this.state);
  }

  // ── M01 季末编年史 ─────────────────────────────────────

  chronicleOf(npcId: string) {
    const bank = this.memories[npcId];
    if (!bank || bank.chronicle.length === 0) return null;
    return bank.chronicle[bank.chronicle.length - 1];
  }

  chronicleAnchors(): { npcId: string; anchor: string }[] {
    return npcs
      .map((npc) => ({ npcId: npc.id, anchor: this.chronicleOf(npc.id)?.anchor ?? '' }))
      .filter((row) => row.anchor.length > 0);
  }

  // ── M02 口供板 ─────────────────────────────────────────

  boardOpen(): boolean {
    return boardUnlocked(this.state.day);
  }

  boardCardRows(): BoardRow[] {
    return boardRows(this.state.board);
  }

  boardQuestions() {
    return this.state.board.questions.slice();
  }

  pinBoardCard(cardId: string, npcId: string): ActionResult {
    if (!this.boardOpen()) return fail(`口供板第 ${BOARD_UNLOCK_DAY} 天才挂出来`);
    const card = boardPinCard(this.state.board, cardId, npcId);
    if (!card) return fail('没有这张卡片');
    this.touch();
    this.save();
    return ok(`把「${card.claim}」钉到了${npcName(npcId)}名下`);
  }

  linkBoardCards(aId: string, bId: string): ActionResult {
    if (!this.boardOpen()) return fail(`口供板第 ${BOARD_UNLOCK_DAY} 天才挂出来`);
    const question = boardLinkCards(this.state.board, aId, bId);
    if (!question) return fail('这两条说法对不上同一个话题，连不起来');
    this.storyEvent({ type: 'board_link', day: this.state.day });
    this.touch();
    this.save();
    return ok(`连出一条问号：${question.claimA} / ${question.claimB}`);
  }

  askBoardQuestion(questionId: string): ActionResult {
    const question = askQuestion(this.state.board, questionId);
    if (!question) return fail('没有这张问号卡');
    this.touch();
    this.save();
    return ok(`把问号带到了${npcName(question.subject)}面前`);
  }

  /** 口供板验证：在 NPC 当前日程节点的时间与 8 格内，算看到证据。 */
  verifyBoardCard(cardId: string, npcId: string): ActionResult {
    if (!this.boardOpen()) return fail(`口供板第 ${BOARD_UNLOCK_DAY} 天才挂出来`);
    const card = findCard(this.state.board, cardId);
    if (!card) return fail('没有这张卡片');
    if (card.status === 'verified') return fail('这条已经验证过了');
    const def = schedules.npcs[npcId];
    if (!def) return fail('没有这个居民');
    const nodes = nodesForDay(def, this.state.day);
    const node = nodes[nodeIndexAt(nodes, this.state.minutes)];
    const spot = projectSchedulePosition(node.place, node.x, node.y);
    const inRange =
      spot.region === this.region() &&
      withinVerifyRange(
        { x: spot.x, y: spot.y, from: node.from, to: node.to },
        this.state.player,
        this.state.minutes,
      );
    if (!inRange) {
      failVerify(this.state.board, cardId);
      this.touch();
      this.save();
      return fail(`证据不足：「${card.claim}」被打上了问号（confidence −0.2）`);
    }
    verifyCard(this.state.board, cardId, this.state.day);
    const rumor = this.rumorBook.rumors.find((entry) => entry.id === card.rumorId);
    if (rumor) {
      const index = this.rumorBook.rumors.indexOf(rumor);
      this.rumorBook.rumors[index] = verifyRumor(rumor);
      this.syncRumors();
    }
    this.eventSeq += 1;
    const event = makeEvent({
      seq: this.eventSeq,
      day: this.state.day,
      kind: 'player_said',
      actor: npcId,
      subjects: ['player'],
      text: `证实了：${card.claim}`,
      valence: card.valence,
      pin: true,
      importance: 8,
    });
    rememberEvent(this.memoryFor(npcId), event, { ownerId: npcId, mention: true });
    this.syncMemories();
    this.syncBoardWithTelemetry();
    this.touch();
    this.save();
    return ok(`验证通过：「${card.claim}」写进了${npcName(npcId)}的钉选记忆（confidence 1.0，ttl +2）`);
  }

  deliverBoardCard(cardId: string): ActionResult {
    const card = findCard(this.state.board, cardId);
    if (!card || !canDeliver(card)) return fail('只有验证过、钉了人的卡片才能交付');
    const npcId = card.pinnedTo as string;
    deliverCard(this.state.board, cardId);
    this.state.gold += VERIFY_REWARD_GOLD;
    const npc = this.ensureNpc(npcId);
    npc.hearts = Math.min(MAX_HEART, npc.hearts + VERIFY_REWARD_HEARTS);
    this.remember(npcId, 'quest_done', `农场主交付了流言验证：${card.claim}`, ['player'], 1, true);
    this.touch();
    this.save();
    return ok(`把验证结果交给了${npcName(npcId)}（+${VERIFY_REWARD_GOLD} 金币）`);
  }

  // ── M03 见证视野 ───────────────────────────────────────

  private blockedFor(region: RegionId): (x: number, y: number) => boolean {
    const map = getRegionMap(region);
    return (x: number, y: number) => isSolidAt(map, this.state, x, y);
  }

  private npcWorldPos(npcId: string): { region: RegionId; x: number; y: number } | null {
    const pos = this.npcPosition(npcId);
    if (!pos) return null;
    return projectSchedulePosition(pos.place, pos.x, pos.y);
  }

  /** 玩家当下做的事只有在居民视野里（白天 8 格、夜里 4 格、不穿墙）才产生 observed。 */
  observeAction(kind: PlayerActionKind, detail: Record<string, number | string> = {}): string[] {
    const player = { x: this.state.player.x, y: this.state.player.y, region: this.region() };
    const blocked = this.blockedFor(player.region);
    const observers = [];
    for (const def of npcs) {
      const spot = this.npcWorldPos(def.id);
      if (!spot) continue;
      observers.push({ id: def.id, x: spot.x, y: spot.y, region: spot.region });
    }
    const witnesses = observersOf(observers, player, this.state.minutes, blocked);
    if (witnesses.length === 0) return [];
    const rumorDetail: Record<string, number | string> = { ...detail };
    for (const rumor of observedRumorsFor(
      this.state.day,
      witnesses,
      kind,
      rumorDetail as { number?: number; degree?: string; time?: string },
    )) {
      bookAddRumor(this.rumorBook, rumor);
    }
    this.syncRumors();
    this.syncBoardWithTelemetry();
    this.touch();
    this.save();
    return witnesses;
  }

  // ── M05 错投的信 ───────────────────────────────────────

  lettersToday() {
    ensureLetterBook(this.state, npcs.map((npc) => npc.id));
    return this.state.letters.letters.slice();
  }

  pendingLetters() {
    return pendingLetters(this.state.letters);
  }

  deliverLetter(id: string): ActionResult {
    const letter = deliverLetter(this.state.letters, id);
    if (!letter) return fail('这封信已经不在门口了');
    const npc = this.ensureNpc(letter.to);
    npc.hearts = Math.min(MAX_HEART, npc.hearts + LETTER_DELIVER_HEARTS);
    this.remember(letter.to, 'gift_correct', `${npcName(letter.to)}收下了那封错投的信`, ['player'], 1, true, 8);
    const line = LETTER_RECEIVER_LINES[this.state.day % LETTER_RECEIVER_LINES.length];
    this.storyEvent({ type: 'letter', day: this.state.day });
    this.touch();
    this.save();
    return ok(`${npcName(letter.to)}：「${line}」`);
  }

  openLetter(id: string): ActionResult {
    const letter = openLetterItem(this.state.letters, id, this.state.day);
    if (!letter) return fail('这封信已经不在门口了');
    this.storyEvent({ type: 'letter', day: this.state.day });
    this.seedRumor({
      id: `letter_rumor_${letter.id}`,
      subject: letter.to,
      claim: letterRumorClaim(letter, npcName(letter.from)),
      detail: { time: '今天' },
      valence: -1,
      origin: 'player',
      source: 'player',
      confidence: 0.7,
      refs: [letter.id],
    });
    this.touch();
    this.save();
    return ok(`信里只有一句话：${letter.secret}`);
  }

  // ── M12 镇民评价 ───────────────────────────────────────

  reputation() {
    return this.state.reputation;
  }

  evaluation(): Evaluation[] {
    return townEvaluation(this.state.rumors);
  }

  evaluationLines(): string[] {
    return reputationEvaluationLines(this.state.rumors);
  }

  sleepVerdictLine(): string {
    return sleepVerdict(this.state.reputation).verdict;
  }

  private topPlayerRumor(): Rumor | undefined {
    return this.state.rumors
      .filter((rumor) => rumor.subject === 'player')
      .slice()
      .sort((a, b) => b.confidence - a.confidence || (a.id < b.id ? -1 : 1))[0];
  }

  // ── M16 每日镇报 ───────────────────────────────────────

  newspaper() {
    return this.state.newspaper;
  }

  newspaperText(): string {
    return this.state.newspaper ? newspaperShareText(this.state.newspaper) : '';
  }

  // ── M17 第一夜门廊访客 ─────────────────────────────────

  porchWaiting(): boolean {
    return porchActive(this.state);
  }

  porchKnock(): boolean {
    const knocked = knockPorch(this.state);
    if (knocked) this.touch();
    return knocked;
  }

  porchListen(): ActionResult {
    const outcome = resolvePorch(this.state, 'listen');
    if (!outcome.ok) return fail(outcome.message);
    this.seedRumor({
      id: `porch_${this.state.day}`,
      subject: 'player',
      claim: PORCH_CLAIM,
      detail: { time: '今晚' },
      valence: 1,
      origin: 'observed',
      source: 'age',
      confidence: PORCH_RUMOR_CONFIDENCE,
      refs: [`e_${this.state.day}_porch`],
    });
    this.addItem(PORCH_ITEM, 1);
    this.touch();
    this.save();
    return ok(`阿歌：「${outcome.message}」他留下了 1 个${PORCH_ITEM_NAME}。`);
  }

  porchIgnore(): ActionResult {
    const outcome = resolvePorch(this.state, 'ignore');
    if (!outcome.ok) return fail(outcome.message);
    this.touch();
    this.save();
    return ok(outcome.message);
  }

  porchSlip(): { notes: number[]; text: string } | null {
    if (!porchSlipAvailable(this.state)) return null;
    const notes = slipNotes(this.npcMotif('age'));
    return { notes, text: slipText(notes) };
  }

  boardTutorial(): boolean {
    return this.state.flags[BOARD_TUTORIAL_FLAG] === 1;
  }

  // ── M10 承诺 / M11 辩解 / 主线与短链 / LLM ─────────────

  private storyEvent(event: StoryEvent): StoryProgress[] {
    const progress = advanceStory(this.state, event);
    if (progress.length > 0) {
      this.lastStoryNote = progress[progress.length - 1].text;
      this.touch();
    }
    return progress;
  }

  /** 推进一步剧情（测试与开发者入口）。 */
  advanceStoryEvent(event: StoryEvent): StoryProgress[] {
    const progress = this.storyEvent(event);
    if (progress.length > 0) this.save();
    return progress;
  }

  pollStoryNote(): string | null {
    const note = this.lastStoryNote;
    this.lastStoryNote = null;
    return note;
  }

  storyRows(): StoryRow[] {
    return simStoryRows(this.state);
  }

  storySummary(): string {
    return storySummary(this.state);
  }

  storyOffer(npcId: string): StoryOfferInfo | null {
    return storyOfferFor(this.state, npcId);
  }

  resolveStory(npcId: string, choice = 0): ActionResult {
    const offer = storyOfferFor(this.state, npcId);
    if (!offer) return fail('这条主线还没到能了结的时候');
    const progress = simResolveStory(this.state, offer.storyId, choice, this.state.day);
    if (progress.length === 0) return fail('这条主线已经结束了');
    this.lastStoryNote = progress[progress.length - 1].text;
    this.touch();
    this.save();
    return ok(progress[progress.length - 1].text);
  }

  /** 对话里的「问问镇上的事」：按主线进度给出修桥 / 卖地流言。 */
  askTown(npcId: string): ActionResult {
    const day = this.state.day;
    const story = this.state.story;
    if (
      story.main.D.beats >= 2 &&
      !this.state.rumors.some((rumor) => rumor.claim.includes('卖地'))
    ) {
      this.seedRumor({
        id: `story_sell_${day}`,
        subject: 'player',
        claim: '农场主要卖地',
        detail: { degree: '一些' },
        valence: -1,
        origin: 'inferred',
        source: npcId,
        confidence: 0.6,
      });
      this.touch();
      this.save();
      return ok(`${npcName(npcId)}打量你：「镇上都在传，你要卖地？」`);
    }
    if (story.main.A.beats === 0 && !this.state.rumors.some((rumor) => rumor.claim.includes('修桥'))) {
      this.seedRumor({
        id: `story_bridge_${day}`,
        subject: 'shisan',
        claim: '石三反对修桥',
        detail: { degree: '一点' },
        valence: -1,
        origin: 'observed',
        source: npcId,
        confidence: 0.6,
      });
      this.touch();
      this.save();
      return ok(`${npcName(npcId)}压低声音：「石三反对修桥，谁说都不听。」`);
    }
    const holding = this.rumorBook.rumors
      .filter((rumor) => rumor.source === npcId || rumor.believers.includes(npcId))
      .sort((a, b) => b.confidence - a.confidence || (a.id < b.id ? -1 : 1));
    const known = holding[0] ?? this.state.rumors[0];
    if (known) {
      return ok(`${npcName(npcId)}：「听说${known.claim}。」`);
    }
    return ok(`${npcName(npcId)}：「镇上最近没什么新鲜事。」`);
  }

  // M10 承诺

  commitments() {
    return this.state.commitments.slice();
  }

  pendingCommitments() {
    return this.state.commitments.filter((entry) => entry.state === 'pending');
  }

  templateCommitmentOptions() {
    return templateCommitments(this.state.day);
  }

  llmLimit(): number {
    return LLM_PER_SAVE_DAY;
  }

  private normalizeLlmDay(): void {
    if (this.state.llm.day !== this.state.day) {
      this.state.llm.day = this.state.day;
      this.state.llm.used = 0;
    }
  }

  llmUsed(): number {
    this.normalizeLlmDay();
    return this.state.llm.used;
  }

  llmRemaining(): number {
    return Math.max(0, LLM_PER_SAVE_DAY - this.llmUsed());
  }

  llmConfigured(): boolean {
    return this.llmClient.configured;
  }

  consumeLlmUse(): boolean {
    this.normalizeLlmDay();
    if (this.state.llm.used >= LLM_PER_SAVE_DAY) return false;
    this.state.llm.used += 1;
    return true;
  }

  recordPromise(npcId: string, promise: { target_day: number; item: string; to_npc: string }): ActionResult {
    const input: PromiseInput = {
      targetDay: promise.target_day,
      item: promise.item,
      toNpc: promise.to_npc,
    };
    if (!validPromise(input, this.state.day, npcId)) return fail('这个承诺不算数');
    const commitment = createCommitment({
      npcId,
      item: input.item,
      targetDay: input.targetDay,
      createdDay: this.state.day,
    });
    if (!addCommitment(this.state.commitments, commitment)) return fail('承诺已经记满了');
    this.remember(
      npcId,
      'player_said',
      `农场主答应第${commitment.targetDay}天给${this.itemLabel(commitment.item)}`,
      ['player'],
      0,
      false,
      undefined,
      { taint: true },
    );
    this.touch();
    this.save();
    return ok(`记下了：第 ${commitment.targetDay} 天给${npcName(npcId)}一个${this.itemLabel(commitment.item)}`);
  }

  makeTemplateCommitment(npcId: string, index: number): ActionResult {
    const row = templateCommitments(this.state.day)[index];
    if (!row) return fail('没有这个承诺模板');
    return this.recordPromise(npcId, {
      target_day: row.targetDay,
      item: row.template.item,
      to_npc: npcId,
    });
  }

  dueCommitment(npcId: string) {
    this.normalizeLlmDay();
    const commitment = commitmentForNpc(this.state.commitments, npcId);
    if (!commitment || commitment.targetDay > this.state.day) return null;
    return commitment;
  }

  commitmentDueLine(npcId: string): string | null {
    const commitment = this.dueCommitment(npcId);
    if (!commitment) return null;
    return dueCommitmentLine(commitment, this.state.day, (item) => this.itemLabel(item));
  }

  fulfillCommitmentFor(npcId: string): ActionResult {
    this.normalizeLlmDay();
    const commitment = commitmentForNpc(this.state.commitments, npcId);
    if (!commitment) return fail('没有要履行的承诺');
    const label = this.itemLabel(commitment.item);
    if (!hasItem(this.state, commitment.item, 1)) return fail(`背包里没有${label}`);
    inventoryRemove(this.state, commitment.item, 1);
    if (!fulfillCommitment(this.state.commitments, commitment.id, this.state.day)) {
      return fail('这条承诺已经结清了');
    }
    const npc = this.ensureNpc(npcId);
    npc.hearts = Math.min(MAX_HEART, npc.hearts + COMMITMENT_FULFILL_HEARTS);
    this.remember(npcId, 'gift_correct', `农场主履行了承诺：${label}`, ['player'], 1, true, 8);
    this.touch();
    this.save();
    return ok(`你把${label}交给了${npcName(npcId)}（好感 +${COMMITMENT_FULFILL_HEARTS}）`);
  }

  // M11 辩解

  defensibleRumor(npcId: string): Rumor | undefined {
    return findDefensibleRumor(this.state.rumors, npcId);
  }

  canDefend(npcId: string): boolean {
    const rumor = this.defensibleRumor(npcId);
    if (!rumor) return false;
    return !this.state.defense.log.some(
      (entry) => entry.day === this.state.day && entry.npcId === npcId && entry.rumorId === rumor.id,
    );
  }

  defenseLabel(action: DefenseAction): string {
    return DEFENSE_LABELS[action];
  }

  defend(npcId: string, action: DefenseAction): ActionResult {
    const rumor = this.defensibleRumor(npcId);
    if (!rumor) return fail(`${npcName(npcId)}手上没有关于你的坏流言`);
    if (
      this.state.defense.log.some(
        (entry) => entry.day === this.state.day && entry.npcId === npcId && entry.rumorId === rumor.id,
      )
    ) {
      return fail('今天已经对这条流言辩解过了');
    }
    const resolution = resolveDefense({
      seed: this.state.seed,
      day: this.state.day,
      npcId,
      action,
      rumor,
      otherNpcIds: npcs.map((npc) => npc.id),
      otherNpcName: (id) => npcName(id),
    });
    const record = this.rumorBook.rumors.find((entry) => entry.id === rumor.id);
    if (record) {
      record.confidence = resolution.confidence;
      if (resolution.confidence === 0) record.stale = true;
    }
    if (resolution.fact) {
      this.remember(npcId, 'player_said', `农场主承认了：${rumor.claim}`, ['player'], -1, true, 8);
    }
    if (resolution.heartsDelta !== 0) {
      const npc = this.ensureNpc(npcId);
      npc.hearts = Math.max(0, Math.min(MAX_HEART, npc.hearts + resolution.heartsDelta));
    }
    if (resolution.newRumor) {
      bookAddRumor(
        this.rumorBook,
        createRumor({
          id: resolution.newRumor.id,
          subject: resolution.newRumor.subject,
          claim: resolution.newRumor.claim,
          valence: resolution.newRumor.valence,
          origin: resolution.newRumor.origin,
          source: resolution.newRumor.source,
          confidence: resolution.newRumor.confidence,
          refs: resolution.newRumor.refs,
        }),
      );
    }
    this.state.defense.log.push({
      day: this.state.day,
      npcId,
      rumorId: rumor.id,
      action,
      success: resolution.success,
      chance: resolution.chance,
    });
    this.syncRumors();
    this.syncBoardWithTelemetry();
    this.touch();
    this.save();
    const label = DEFENSE_LABELS[action];
    if (action === 'deny') {
      return resolution.success
        ? ok(`你否认了：「${rumor.claim}」${npcName(npcId)}不再当真`)
        : fail(`否认失败，${npcName(npcId)}更信了（好感 −1）`);
    }
    if (action === 'admit') {
      return ok(`你承认了：这条说法写进了${npcName(npcId)}的钉选记忆（好感 +1）`);
    }
    if (action === 'shift_blame') {
      return resolution.success
        ? ok(`你顺着话头把矛头引开了，${npcName(npcId)}的注意力移走了`)
        : fail(`推托不成，${npcName(npcId)}皱起了眉（好感 −1）`);
    }
    return ok(`你选择了沉默（${label}），流言淡了一些`);
  }

  async defendWithText(npcId: string, text: string): Promise<ActionResult> {
    const rumor = this.defensibleRumor(npcId);
    if (!rumor) return fail(`${npcName(npcId)}手上没有关于你的坏流言`);
    if (
      this.state.defense.log.some(
        (entry) => entry.day === this.state.day && entry.npcId === npcId && entry.rumorId === rumor.id,
      )
    ) {
      return fail('今天已经对这条流言辩解过了');
    }
    const clean = sanitizeInput(text, 120);
    this.recordPlayerSpeech(npcId, clean);
    let action = classifyDefenseText(clean);
    if (this.llmClient.configured && this.consumeLlmUse()) {
      try {
        const result = await this.llmClient.chat(
          this.buildClientRequest(npcId, clean, 'defense'),
        );
        this.track('llm_request', { kind: 'defense', ok: result.ok });
        if (result.ok && result.reply.defense) action = result.reply.defense;
      } catch {
        // 回退到关键词分类
      }
    }
    return this.defend(npcId, action);
  }

  // ── 玩家话语入史（设计文档 §7.8）──────────────────────

  townlogSeeds(): RumorSeed[] {
    return this.rumorBook.seeds.slice();
  }

  private findMemoryEvent(eventId: string): WorldEvent | undefined {
    for (const bank of Object.values(this.memories)) {
      const hit =
        bank.eventLog.find((event) => event.id === eventId) ??
        bank.pinned.find((event) => event.id === eventId) ??
        bank.episodic.find((event) => event.id === eventId);
      if (hit) return hit;
    }
    return undefined;
  }

  private escalateSpeech(event: WorldEvent, isPublic = false): boolean {
    if (!shouldEscalateSpeech(event, this.state.memories, this.rumorBook.seeds, { isPublic })) {
      return false;
    }
    this.rumorBook.seeds.push(toSpeechSeed(event));
    return true;
  }

  /** 净化后以 taint:true 写入 events（第三人称字面量）；命中关键词立即升级。 */
  recordPlayerSpeech(npcId: string, raw: string): WorldEvent | null {
    const clean = purifySpeech(raw);
    if (clean.length === 0) return null;
    const event = this.remember(
      npcId,
      'player_said',
      thirdPersonSpeech(clean),
      ['player'],
      0,
      false,
      undefined,
      { taint: true },
    );
    if (speechHitsKeyword(clean) && event.importance >= SPEECH_IMPORTANCE) {
      this.escalateSpeech(event);
    }
    return event;
  }

  /** 居民之间转述玩家的话；≥2 位居民转述后升级进 townlog.seeds。 */
  retellPlayerSpeech(eventId: string, toNpcId: string): ActionResult {
    const event = this.findMemoryEvent(eventId);
    if (!event || event.kind !== 'player_said') return fail('没有这句可转述的话');
    rememberEvent(this.memoryFor(toNpcId), event, { ownerId: toNpcId, mention: true });
    this.syncMemories();
    const escalated = this.escalateSpeech(event);
    this.touch();
    this.save();
    return ok(
      escalated
        ? `${npcName(toNpcId)}把这话转述开了，写进了镇史`
        : `${npcName(toNpcId)}听进了这句话`,
    );
  }

  /** 玩家主动公开发言：全镇居民都听到，直接升级进 townlog.seeds。 */
  publicSpeech(raw: string): ActionResult {
    const clean = purifySpeech(raw);
    if (clean.length === 0) return fail('没有内容');
    this.eventSeq += 1;
    const event = makeEvent({
      seq: this.eventSeq,
      day: this.state.day,
      kind: 'player_said',
      actor: 'player',
      subjects: ['player'],
      text: thirdPersonSpeech(clean),
      taint: true,
    });
    for (const def of npcs) {
      rememberEvent(this.memoryFor(def.id), event, { ownerId: def.id, mention: true });
    }
    this.syncMemories();
    this.escalateSpeech(event, true);
    this.touch();
    this.save();
    return ok(`你在镇上公开说了：${clean}`);
  }

  // LLM 自由输入

  private buildClientRequest(
    npcId: string,
    input: string,
    kind: 'chat' | 'defense',
  ): ClientChatRequest {
    const def = npcs.find((npc) => npc.id === npcId);
    const npcState = this.state.npcs[npcId];
    const bank = this.memories[npcId];
    const held = this.state.rumors
      .filter((rumor) => rumorHeldBy(rumor, npcId))
      .slice()
      .sort((a, b) => b.confidence - a.confidence)[0];
    const hearts = npcState?.hearts ?? 0;
    // taint 事件只作字面量，不进 system prompt（设计文档 §7.8）。
    const speakable = (event: WorldEvent) => !event.taint;
    const compactState = buildCompactState({
      day: this.state.day,
      seasonName: SEASON_NAMES[seasonOfDay(this.state.day)],
      weatherName: WEATHER_NAMES[this.weather()],
      npcName: def?.name ?? npcName(npcId),
      npcRole: def?.role ?? npcTitle(npcId),
      traits: this.npcTraits(npcId),
      pinned: (bank?.pinned ?? []).filter(speakable).map((event) => event.text),
      episodic: (bank?.episodic ?? []).filter(speakable).map((event) => event.text),
      reflections: (bank?.reflections ?? []).map((item) => item.text),
      chronicle: (bank?.chronicle ?? []).map((item) => item.text),
      hearts,
      trust: Math.min(1, hearts / 10),
      relationTag: hearts >= 6 ? 'friend' : hearts <= 1 ? 'rival' : 'neutral',
      rumor: held ? { claim: held.claim, confidence: held.confidence, ttl: held.ttl } : null,
    });
    return {
      npcId,
      saveId: `s${this.state.seed}_${this.slot}`,
      day: this.state.day,
      promptVersion: 'v1',
      memoryVersion: 'm2',
      input,
      compactState,
      ...(kind === 'defense' ? { kind } : {}),
    };
  }

  /** 自由输入：配置了 API 且还有配额才调 LLM；否则走模板，不弹错。 */
  async freeTalk(npcId: string, text: string): Promise<TemplateReply> {
    const clean = sanitizeInput(text, 120);
    const fallback = () => this.npcReply(npcId, 'inform', { day: this.state.day });
    if (clean.length === 0) return fallback();
    // 玩家话语先入史：taint:true，只作字面量；模板路径同样记录。
    this.recordPlayerSpeech(npcId, clean);
    if (!this.llmClient.configured || !this.consumeLlmUse()) return fallback();
    let result: ChatCallResult;
    try {
      result = await this.llmClient.chat(this.buildClientRequest(npcId, clean, 'chat'));
    } catch {
      result = { ok: false, reason: 'llm' };
    }
    this.track('llm_request', { kind: 'chat', ok: result.ok });
    if (!result.ok) return fallback();
    const reply: ClientReply = result.reply;
    for (const line of reply.remember) {
      this.remember(npcId, 'player_said', line, ['player'], 0);
    }
    if (reply.rumor) {
      const id = `llm_${this.state.day}_${npcId}_${this.rumorBook.rumors.length}`;
      bookAddRumor(
        this.rumorBook,
        createRumor({
          id,
          subject: reply.rumor.subject,
          claim: reply.rumor.claim,
          valence: 0,
          origin: 'inferred',
          source: npcId,
          confidence: reply.rumor.confidence,
        }),
      );
      this.syncRumors();
      this.syncBoardWithTelemetry();
      this.storyEvent({ type: 'rumor', claim: reply.rumor.claim, day: this.state.day });
    }
    if (reply.promise) this.recordPromise(npcId, reply.promise);
    this.touch();
    this.save();
    return {
      say: reply.say,
      intent: reply.intent as TemplateInput['intent'],
      affect: reply.affect as TemplateReply['affect'],
      remember: reply.remember,
      rumor: reply.rumor,
    };
  }

  // ── 引导与存档 ─────────────────────────────────────────

  markMoved(): void {
    if (this.state.flags['tut_move']) return;
    this.state.flags['tut_move'] = 1;
    this.touch();
    this.noteTutorial();
  }

  tutorial(): TutorialStep | null {
    return tutorialStepOf(this.state);
  }

  slotSummaryAt(slot: number): SlotSummary {
    const list = SimBridge.slotSummaries(this.storage);
    return (
      list[slot] ?? { slot, day: null, gold: null, season: null, savedAt: null }
    );
  }

  save(): void {
    if (!this.storage) return;
    this.state.savedAt = this.now();
    this.syncRumors();
    this.syncMemories();
    try {
      saveToStorage(asSaveStorage(this.storage), this.state, this.slot);
    } catch (error) {
      // 存储配额或隐私模式：保持内存状态继续运行，同时留下 save_failed 埋点。
      this.telemetry.track('save_failed', { message: (error as Error).message });
    }
  }
}
