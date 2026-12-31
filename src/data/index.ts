// 数据表加载与校验（设计文档 §9.2 / W5）。
// JSON 是数据源，这里在边界处把 unknown 校验成有类型的表；校验失败直接抛 DataError。

import cropsSrc from './crops.json?raw';
import npcsSrc from './npcs.json?raw';
import schedulesSrc from './schedules.json?raw';
import questsSrc from './quests.json?raw';
import pricesSrc from './prices.json?raw';
import stringsSrc from './strings.json?raw';

import { CROP_IDS, DAY_END_MINUTES, DAY_START_MINUTES, MAX_HEART } from '../sim/constants';
import { validateScheduleNodes } from '../sim/schedule';
import type { NpcScheduleDef, ScheduleNode, ScheduleTable } from '../sim/schedule';
import type { QuestDef } from '../sim/quests';
import type { CropDef, CropId, Season } from '../sim/state';

export class DataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DataError';
  }
}

function fail(path: string, message: string): never {
  throw new DataError(`${path}: ${message}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (!isRecord(value)) fail(path, 'expected an object');
  return value;
}

function asArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) fail(path, 'expected an array');
  return value;
}

function asString(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length === 0) fail(path, 'expected a non-empty string');
  return value;
}

function asNumber(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(path, 'expected a finite number');
  return value;
}

function asInt(value: unknown, path: string): number {
  const n = asNumber(value, path);
  if (!Number.isInteger(n)) fail(path, 'expected an integer');
  return n;
}

function asStringArray(value: unknown, path: string): string[] {
  return asArray(value, path).map((item, index) => asString(item, `${path}[${index}]`));
}

export interface NpcPersonality {
  traits: string[];
  flippable: { on: string; off: string }[];
  speech: string;
}

export interface NpcTasteTable {
  loves: string[];
  likes: string[];
  dislikes: string[];
}

export interface NpcDef {
  id: string;
  name: string;
  role: string;
  bio: string;
  personality: NpcPersonality;
  tastes: NpcTasteTable;
  home: { x: number; y: number; place: string };
  motif: number[];
}

export interface PriceTable {
  sell: Record<CropId, number>;
  seed: Record<CropId, number>;
  goods: { bread: number; meal: number; backpack_expansion: number };
  discounts: { hearts: number; rate: number }[];
  gift: { correctHearts: number; wrongHearts: number; repeatFrom: number; repeatHearts: number };
}

export interface StringTable {
  language: string;
  ui: Record<string, string>;
  dialog: Record<string, Partial<Record<string, string[]>>>;
}

export const DIALOG_INTENTS = [
  'greet',
  'inform',
  'ask',
  'refuse',
  'invite',
  'farewell',
  'shop',
  'quest',
  'idle',
] as const;

export type DialogIntent = (typeof DIALOG_INTENTS)[number];

export const AFFECTS = ['warm', 'neutral', 'cold', 'angry', 'sad'] as const;

export type Affect = (typeof AFFECTS)[number];

function parseCrop(raw: unknown, index: number): CropDef {
  const path = `crops[${index}]`;
  const obj = asRecord(raw, path);
  const id = asString(obj.id, `${path}.id`);
  if (!(CROP_IDS as readonly string[]).includes(id)) fail(`${path}.id`, `unknown crop id ${id}`);
  const seasons = asArray(obj.seasons, `${path}.seasons`).map((value, i) => {
    const season = asInt(value, `${path}.seasons[${i}]`);
    if (season < 0 || season > 3) fail(`${path}.seasons[${i}]`, 'season must be 0..3');
    return season as Season;
  });
  if (seasons.length === 0) fail(`${path}.seasons`, 'at least one season is required');
  const season = asInt(obj.season, `${path}.season`);
  if (season < 0 || season > 3) fail(`${path}.season`, 'season must be 0..3');
  if (!seasons.includes(season as Season)) fail(`${path}.season`, 'season must be listed in seasons');
  const days = asInt(obj.days, `${path}.days`);
  if (days < 1) fail(`${path}.days`, 'days must be >= 1');
  const yieldCount = asInt(obj.yield, `${path}.yield`);
  if (yieldCount < 1) fail(`${path}.yield`, 'yield must be >= 1');
  return {
    id: id as CropId,
    name: asString(obj.name, `${path}.name`),
    season: season as Season,
    seasons,
    seedPrice: asNumber(obj.seedPrice, `${path}.seedPrice`),
    days,
    yield: yieldCount,
    price: asNumber(obj.price, `${path}.price`),
  };
}

export function parseCrops(raw: unknown): CropDef[] {
  const list = asArray(asRecord(raw, 'crops').crops, 'crops');
  const crops = list.map(parseCrop);
  const seen = new Set<string>();
  for (const crop of crops) {
    if (seen.has(crop.id)) fail(`crops.${crop.id}`, 'duplicate crop id');
    seen.add(crop.id);
  }
  for (const id of CROP_IDS) {
    if (!seen.has(id)) fail('crops', `missing crop id ${id}`);
  }
  return crops;
}

function parseNpc(raw: unknown, index: number): NpcDef {
  const path = `npcs[${index}]`;
  const obj = asRecord(raw, path);
  const personality = asRecord(obj.personality, `${path}.personality`);
  const flippable = asArray(personality.flippable, `${path}.personality.flippable`).map(
    (entry, i) => {
      const pair = asRecord(entry, `${path}.personality.flippable[${i}]`);
      return {
        on: asString(pair.on, `${path}.personality.flippable[${i}].on`),
        off: asString(pair.off, `${path}.personality.flippable[${i}].off`),
      };
    },
  );
  const traits = asStringArray(personality.traits, `${path}.personality.traits`);
  if (traits.length !== 3) fail(`${path}.personality.traits`, 'exactly 3 traits are required');
  if (flippable.length !== 3) {
    fail(`${path}.personality.flippable`, 'exactly 3 flippable traits are required');
  }
  const tastes = asRecord(obj.tastes, `${path}.tastes`);
  const home = asRecord(obj.home, `${path}.home`);
  const motif = asArray(obj.motif, `${path}.motif`).map((value, i) =>
    asInt(value, `${path}.motif[${i}]`),
  );
  if (motif.length !== 3) fail(`${path}.motif`, 'exactly 3 motif notes are required');
  const motifSpan = Math.max(...motif) - Math.min(...motif);
  if (motifSpan > 5) fail(`${path}.motif`, 'motif must span at most 5 semitones');
  for (const note of motif) {
    if (Math.abs(note) > 12) fail(`${path}.motif`, 'motif notes must be semitone offsets');
  }
  return {
    id: asString(obj.id, `${path}.id`),
    name: asString(obj.name, `${path}.name`),
    role: asString(obj.role, `${path}.role`),
    bio: asString(obj.bio, `${path}.bio`),
    personality: {
      traits,
      flippable,
      speech: asString(personality.speech, `${path}.personality.speech`),
    },
    tastes: {
      loves: asStringArray(tastes.loves, `${path}.tastes.loves`),
      likes: asStringArray(tastes.likes, `${path}.tastes.likes`),
      dislikes: asStringArray(tastes.dislikes, `${path}.tastes.dislikes`),
    },
    home: {
      x: asNumber(home.x, `${path}.home.x`),
      y: asNumber(home.y, `${path}.home.y`),
      place: asString(home.place, `${path}.home.place`),
    },
    motif,
  };
}

export function parseNpcs(raw: unknown): NpcDef[] {
  const list = asArray(asRecord(raw, 'npcs').npcs, 'npcs');
  const npcs = list.map(parseNpc);
  const seen = new Set<string>();
  for (const npc of npcs) {
    if (seen.has(npc.id)) fail(`npcs.${npc.id}`, 'duplicate npc id');
    seen.add(npc.id);
  }
  return npcs;
}

const SCHEDULE_STATES = ['idle', 'moveTo', 'work', 'social', 'sleep', 'eat'] as const;

function parseScheduleNode(raw: unknown, path: string): ScheduleNode {
  const obj = asRecord(raw, path);
  const state = asString(obj.state, `${path}.state`);
  if (!(SCHEDULE_STATES as readonly string[]).includes(state)) {
    fail(`${path}.state`, `unknown schedule state ${state}`);
  }
  return {
    from: asInt(obj.from, `${path}.from`),
    to: asInt(obj.to, `${path}.to`),
    state: state as ScheduleNode['state'],
    place: asString(obj.place, `${path}.place`),
    x: asNumber(obj.x, `${path}.x`),
    y: asNumber(obj.y, `${path}.y`),
  };
}

export function parseSchedules(raw: unknown): ScheduleTable {
  const obj = asRecord(raw, 'schedules');
  const moveMinutesPerTile = asNumber(obj.moveMinutesPerTile, 'schedules.moveMinutesPerTile');
  if (moveMinutesPerTile <= 0) fail('schedules.moveMinutesPerTile', 'must be > 0');
  const npcMap = asRecord(obj.npcs, 'schedules.npcs');
  const npcs: Record<string, NpcScheduleDef> = {};
  for (const [npcId, value] of Object.entries(npcMap)) {
    const npcObj = asRecord(value, `schedules.npcs.${npcId}`);
    const days = asRecord(npcObj.days, `schedules.npcs.${npcId}.days`);
    const parsedDays: Record<string, ScheduleNode[]> = {};
    for (const [key, nodesRaw] of Object.entries(days)) {
      const nodes = asArray(nodesRaw, `schedules.npcs.${npcId}.days.${key}`).map((node, i) =>
        parseScheduleNode(node, `schedules.npcs.${npcId}.days.${key}[${i}]`),
      );
      const errors = validateScheduleNodes(nodes);
      if (errors.length > 0) fail(`schedules.npcs.${npcId}.days.${key}`, errors[0]);
      if (nodes[0].from !== DAY_START_MINUTES) {
        fail(`schedules.npcs.${npcId}.days.${key}`, `must start at ${DAY_START_MINUTES}`);
      }
      if (nodes[nodes.length - 1].to !== DAY_END_MINUTES) {
        fail(`schedules.npcs.${npcId}.days.${key}`, `must end at ${DAY_END_MINUTES}`);
      }
      parsedDays[key] = nodes;
    }
    if (!parsedDays.default) fail(`schedules.npcs.${npcId}.days`, 'a default day is required');
    npcs[npcId] = { npcId, days: parsedDays };
  }
  return { moveMinutesPerTile, npcs };
}

function parseQuest(raw: unknown, index: number): QuestDef {
  const path = `quests[${index}]`;
  const obj = asRecord(raw, path);
  const count = asInt(obj.count, `${path}.count`);
  if (count < 1) fail(`${path}.count`, 'count must be >= 1');
  const rewardHearts = asNumber(obj.rewardHearts, `${path}.rewardHearts`);
  if (rewardHearts < 0 || rewardHearts > MAX_HEART) {
    fail(`${path}.rewardHearts`, `must be within 0..${MAX_HEART}`);
  }
  const rewardGold = asNumber(obj.rewardGold, `${path}.rewardGold`);
  if (rewardGold < 0) fail(`${path}.rewardGold`, 'must be >= 0');
  const quest: QuestDef = {
    id: asString(obj.id, `${path}.id`),
    title: asString(obj.title, `${path}.title`),
    summary: asString(obj.summary, `${path}.summary`),
    giver: asString(obj.giver, `${path}.giver`),
    item: asString(obj.item, `${path}.item`),
    count,
    rewardGold,
    rewardHearts,
  };
  if (obj.unlock !== undefined) quest.unlock = asString(obj.unlock, `${path}.unlock`);
  if (obj.requires !== undefined) quest.requires = asString(obj.requires, `${path}.requires`);
  return quest;
}

export function parseQuests(raw: unknown): QuestDef[] {
  const list = asArray(asRecord(raw, 'quests').quests, 'quests');
  const quests = list.map(parseQuest);
  const seen = new Set<string>();
  for (const quest of quests) {
    if (seen.has(quest.id)) fail(`quests.${quest.id}`, 'duplicate quest id');
    seen.add(quest.id);
  }
  for (const quest of quests) {
    if (quest.requires !== undefined && !seen.has(quest.requires)) {
      fail(`quests.${quest.id}.requires`, `unknown quest ${quest.requires}`);
    }
  }
  return quests;
}

function parseCropPriceMap(raw: unknown, path: string): Record<CropId, number> {
  const obj = asRecord(raw, path);
  const out = {} as Record<CropId, number>;
  for (const id of CROP_IDS) {
    out[id] = asNumber(obj[id], `${path}.${id}`);
    if (out[id] < 0) fail(`${path}.${id}`, 'price must be >= 0');
  }
  return out;
}

export function parsePrices(raw: unknown): PriceTable {
  const obj = asRecord(raw, 'prices');
  const goods = asRecord(obj.goods, 'prices.goods');
  const discounts = asArray(obj.discounts, 'prices.discounts').map((entry, i) => {
    const path = `prices.discounts[${i}]`;
    const record = asRecord(entry, path);
    const rate = asNumber(record.rate, `${path}.rate`);
    if (rate < 0 || rate >= 1) fail(`${path}.rate`, 'rate must be within 0..1');
    return { hearts: asInt(record.hearts, `${path}.hearts`), rate };
  });
  const gift = asRecord(obj.gift, 'prices.gift');
  return {
    sell: parseCropPriceMap(obj.sell, 'prices.sell'),
    seed: parseCropPriceMap(obj.seed, 'prices.seed'),
    goods: {
      bread: asNumber(goods.bread, 'prices.goods.bread'),
      meal: asNumber(goods.meal, 'prices.goods.meal'),
      backpack_expansion: asNumber(
        goods.backpack_expansion,
        'prices.goods.backpack_expansion',
      ),
    },
    discounts,
    gift: {
      correctHearts: asNumber(gift.correctHearts, 'prices.gift.correctHearts'),
      wrongHearts: asNumber(gift.wrongHearts, 'prices.gift.wrongHearts'),
      repeatFrom: asInt(gift.repeatFrom, 'prices.gift.repeatFrom'),
      repeatHearts: asNumber(gift.repeatHearts, 'prices.gift.repeatHearts'),
    },
  };
}

export function parseStrings(raw: unknown): StringTable {
  const obj = asRecord(raw, 'strings');
  const uiRaw = asRecord(obj.ui, 'strings.ui');
  const ui: Record<string, string> = {};
  for (const [key, value] of Object.entries(uiRaw)) {
    ui[key] = asString(value, `strings.ui.${key}`);
  }
  const dialogRaw = asRecord(obj.dialog, 'strings.dialog');
  const dialog: Record<string, Partial<Record<string, string[]>>> = {};
  for (const [intent, variantsRaw] of Object.entries(dialogRaw)) {
    const variants = asRecord(variantsRaw, `strings.dialog.${intent}`);
    const parsed: Partial<Record<string, string[]>> = {};
    for (const [affect, linesRaw] of Object.entries(variants)) {
      const lines = asStringArray(linesRaw, `strings.dialog.${intent}.${affect}`);
      if (lines.length === 0) fail(`strings.dialog.${intent}.${affect}`, 'needs at least one line');
      parsed[affect] = lines;
    }
    dialog[intent] = parsed;
  }
  return {
    language: asString(obj.language, 'strings.language'),
    ui,
    dialog,
  };
}

export const crops: CropDef[] = parseCrops(JSON.parse(cropsSrc));
export const npcs: NpcDef[] = parseNpcs(JSON.parse(npcsSrc));
export const schedules: ScheduleTable = parseSchedules(JSON.parse(schedulesSrc));
export const quests: QuestDef[] = parseQuests(JSON.parse(questsSrc));
export const prices: PriceTable = parsePrices(JSON.parse(pricesSrc));
export const strings: StringTable = parseStrings(JSON.parse(stringsSrc));

export function npcById(id: string): NpcDef | undefined {
  return npcs.find((npc) => npc.id === id);
}

export function questById(id: string): QuestDef | undefined {
  return quests.find((quest) => quest.id === id);
}
