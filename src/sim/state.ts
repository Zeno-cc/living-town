// 唯一类型源。跨模块类型一律从本文件导出（设计文档 §9.2 硬规则 3）。

export type Season = 0 | 1 | 2 | 3;
export type Weather = 'sunny' | 'rainy';
export type RegionId = 'farm' | 'town' | 'shop' | 'tavern' | 'river' | 'square';
export type GameDay = number;
export type Facing = 'up' | 'down' | 'left' | 'right';
export type CropId =
  | 'parsnip'
  | 'potato'
  | 'strawberry'
  | 'blueberry'
  | 'corn'
  | 'pumpkin';
export type TileKind =
  | 'grass'
  | 'path'
  | 'water'
  | 'stone'
  | 'tree'
  | 'soil'
  | 'bridge'
  | 'flowerbed';
export type QuestStatus = 'offered' | 'active' | 'done';
export type RumorOrigin = 'observed' | 'inferred' | 'player';

export interface CropDef {
  id: CropId;
  name: string;
  season: Season;
  seasons: Season[];
  seedPrice: number;
  days: number;
  yield: number;
  price: number;
}

export interface CropState {
  crop: CropId;
  stage: 0 | 1 | 2 | 3 | 4;
  daysGrown: number;
}

export interface TileState {
  kind?: TileKind;
  tilled?: boolean;
  watered?: boolean;
  crop?: CropState;
  decor?: number;
}

export interface ItemStack {
  item: string;
  count: number;
}

export interface PlayerState {
  x: number;
  y: number;
  facing: Facing;
}

export interface NpcState {
  id: string;
  x: number;
  y: number;
  facing: Facing;
  hearts: number;
  lastGiftDay?: number;
  met?: boolean;
}

export interface RumorHop {
  from: string;
  to: string;
  day: number;
}

export interface RumorDetail {
  number?: number;
  degree?: string;
  time?: string;
}

export interface Rumor {
  id: string;
  subject: string;
  claim: string;
  detail: RumorDetail;
  valence: -1 | 0 | 1;
  confidence: number;
  source: string;
  ttl: number;
  path: RumorHop[];
  refs: string[];
}

export interface QuestState {
  id: string;
  state: QuestStatus;
}

export interface FundState {
  donations: Record<string, number>;
  built: string[];
}

export interface SaveV1 {
  version: 1;
  seed: number;
  day: GameDay;
  minutes: number;
  gold: number;
  energy: number;
  player: PlayerState;
  tiles: Record<number, TileState>;
  inventory: ItemStack[];
  flags: Record<string, number>;
  npcs: Record<string, NpcState>;
  rumors: Rumor[];
  quests: QuestState[];
  savedAt: number;
  checksum: string;
}

/** v2 存档：M2 第一批新增窗灯已见记录、共建基金与留声机唱片。 */
export interface SaveV2 {
  version: 2;
  seed: number;
  day: GameDay;
  minutes: number;
  gold: number;
  energy: number;
  player: PlayerState;
  tiles: Record<number, TileState>;
  inventory: ItemStack[];
  flags: Record<string, number>;
  npcs: Record<string, NpcState>;
  rumors: Rumor[];
  quests: QuestState[];
  lights: Record<string, number>;
  fund: FundState;
  records: string[];
  savedAt: number;
  checksum: string;
}

export type GameState = SaveV2;

export interface SimSnapshot {
  day: GameDay;
  minutes: number;
  stateHash: string;
}

export interface Sim {
  readonly state: GameState;
  advance(minutes: number): void;
  snapshot(): SimSnapshot;
}
