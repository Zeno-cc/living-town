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
  origin?: RumorOrigin;
  believers?: string[];
  importance?: number;
  stale?: boolean;
}

/** 已沉淀进镇史的流言种子（townlog.seeds，设计文档 §7.5 / §7.8）。 */
export interface RumorSeed {
  id: string;
  day: number;
  subject: string;
  claim: string;
  detail: RumorDetail;
  confidence: number;
  refs: string[];
}

/** 镇史：沉淀的种子 + 每人每天最多传播 1 条流言的记账。 */
export interface TownlogState {
  seeds: RumorSeed[];
  spreadLog: Record<string, number>;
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

/** 口供板卡片（M02 / M13）：玩家听过的流言，可钉到居民名下、连线、验证。 */
export interface BoardCard {
  id: string;
  rumorId: string;
  subject: string;
  claim: string;
  detail: RumorDetail;
  valence: -1 | 0 | 1;
  confidence: number;
  ttl: number;
  sourceNpc: string;
  versions: string[];
  pinnedTo: string | null;
  links: string[];
  status: 'open' | 'verified' | 'stale';
  verifiedDay?: number;
  delivered: boolean;
}

/** 两条冲突流言连出的问号卡。 */
export interface BoardQuestion {
  id: string;
  a: string;
  b: string;
  subject: string;
  claimA: string;
  claimB: string;
  asked: boolean;
}

export interface TestimonyBoard {
  cards: BoardCard[];
  questions: BoardQuestion[];
}

/** M05 错投的信：一封信，同档固定内容。 */
export interface LetterItem {
  id: string;
  from: string;
  to: string;
  secret: string;
  state: 'pending' | 'delivered' | 'opened';
  openedDay?: number;
  inferred?: boolean;
}

export interface LetterBook {
  season: number;
  day: number;
  letters: LetterItem[];
}

/** M12 镇民评价：流言求和 vs 真实行为分。 */
export interface ReputationState {
  score: number;
  truth: number;
  gap: number;
  verdict: string;
  day: number;
}

/** M15 离线编年史摘要。 */
export interface OfflineLog {
  days: number;
  lines: string[];
  shown: boolean;
}

/** M16 每日镇报。 */
export interface Newspaper {
  day: number;
  title: string;
  action: string;
  rumor: string;
  tomorrow: string;
  seal: string;
}

/** M17 第一夜门廊访客。 */
export interface PorchState {
  resolved: boolean;
  choice: 'listen' | 'ignore' | 'slept' | null;
  slip: boolean;
  knocked: boolean;
}

/** v3 存档：M2 第二批（M01/M02/M03/M05/M12/M13/M15/M16/M17）。 */
export interface SaveV3 extends Omit<SaveV2, 'version'> {
  version: 3;
  memories: Record<string, MemoryBankState>;
  board: TestimonyBoard;
  letters: LetterBook;
  reputation: ReputationState;
  offline: OfflineLog;
  newspaper: Newspaper | null;
  porch: PorchState;
}

/** M10 承诺：LLM 解析出的结构化承诺，不存玩家原文。 */
export interface Commitment {
  id: string;
  npcId: string;
  item: string;
  targetDay: number;
  createdDay: number;
  state: 'pending' | 'fulfilled' | 'broken';
  settledDay?: number;
}

/** M11 辩解：每天对同一流言的同一当事人只能辩一次，结果留痕。 */
export interface DefenseAttempt {
  day: number;
  npcId: string;
  rumorId: string;
  action: DefenseAction;
  success: boolean;
  chance: number;
}

export interface DefenseState {
  log: DefenseAttempt[];
}

export type DefenseAction = 'deny' | 'admit' | 'shift_blame' | 'silence';

export type StoryId = 'A' | 'B' | 'C' | 'D';

export interface MainStoryState {
  beats: number;
  done: boolean;
  ending: string;
  choice: string;
  endedDay: number;
}

export interface ShortStoryState {
  beats: number;
  done: boolean;
}

/** 4 条主线（3 节拍 + 终局）与 8 条短链（2 节拍）的进度。 */
export interface StoryState {
  main: Record<StoryId, MainStoryState>;
  short: Record<string, ShortStoryState>;
  notes: string[];
}

/** 每存档每天最多 8 次 LLM 请求的本地计数。 */
export interface LlmUsage {
  day: number;
  used: number;
}

/** v4 存档：M2 最后一批（M10/M11 与主线/短链）。 */
export interface SaveV4 extends Omit<SaveV3, 'version'> {
  version: 4;
  commitments: Commitment[];
  defense: DefenseState;
  story: StoryState;
  llm: LlmUsage;
}

/** v5 存档：M4 收尾，镇史种子与流言传播记账落盘。 */
export interface SaveV5 extends Omit<SaveV4, 'version'> {
  version: 5;
  townlog: TownlogState;
}

/** 存档里的记忆槽位（与 npc.MemoryBank 同形，避免 state ↔ npc 循环依赖）。 */
export interface MemoryBankState {
  episodic: WorldEventState[];
  pinned: WorldEventState[];
  reflections: ReflectionState[];
  chronicle: ChronicleState[];
  pendingMention: string[];
  eventLog: WorldEventState[];
}

export interface WorldEventState {
  id: string;
  day: number;
  season: Season;
  week: number;
  kind: EventKind;
  actor: string;
  subjects: string[];
  text: string;
  importance: number;
  valence: -1 | 0 | 1;
  witnesses: string[];
  taint: boolean;
  pin: boolean;
}

export type EventKind =
  | 'greet'
  | 'gift_correct'
  | 'gift_wrong'
  | 'ship_3plus'
  | 'quest_done'
  | 'festival_absent'
  | 'late_night'
  | 'refuse_invite'
  | 'threshold_heart'
  | 'rumor_false'
  | 'npc_event'
  | 'player_said';

export interface ReflectionState {
  day: number;
  text: string;
  importance: number;
}

export interface ChronicleState {
  day: number;
  anchor: string;
  text: string;
  refs: string[];
}

export type GameState = SaveV5;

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
