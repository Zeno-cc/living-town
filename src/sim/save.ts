// 存档序列化、校验、FNV-1a checksum 与迁移骨架（设计文档 §9.3）。

import {
  DAY_END_MINUTES,
  DAY_START_MINUTES,
  MAP_TILE_COUNT,
  MAX_ENERGY,
  STARTING_DAY,
  STARTING_ENERGY,
  STARTING_FACING,
  STARTING_GOLD,
  STARTING_MINUTES,
  STARTING_SEEDS,
  PLAYER_START,
} from './constants';
import { createBoard } from './board';
import { createLetterBook } from './letters';
import { emptyOffline } from './offline';
import { createPorch } from './porch';
import { emptyReputation } from './reputation';
import { createStoryState } from './story';
import type {
  BoardCard,
  Commitment,
  Facing,
  GameState,
  ItemStack,
  NpcState,
  QuestStatus,
  Rumor,
  RumorSeed,
  SaveV5,
  TileState,
} from './state';

export const SAVE_VERSION = 5 as const;
export const MAX_SAVE_BYTES = 256 * 1024;

const FACINGS: readonly Facing[] = ['up', 'down', 'left', 'right'];
const QUEST_STATUSES: readonly QuestStatus[] = ['offered', 'active', 'done'];

export class SaveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SaveError';
  }
}

export function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item === undefined ? null : item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  const parts = keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
  return `{${parts.join(',')}}`;
}

export function computeChecksum(state: SaveV5): string {
  const { checksum: _checksum, ...body } = state;
  return fnv1a(canonicalJson(body));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isInteger(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value);
}

function isFacing(value: unknown): value is Facing {
  return typeof value === 'string' && (FACINGS as readonly string[]).includes(value);
}

function isTileState(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.kind !== undefined && typeof value.kind !== 'string') return false;
  if (value.tilled !== undefined && typeof value.tilled !== 'boolean') return false;
  if (value.watered !== undefined && typeof value.watered !== 'boolean') return false;
  if (value.decor !== undefined && !isInteger(value.decor)) return false;
  if (value.crop !== undefined) {
    if (!isRecord(value.crop)) return false;
    const crop = value.crop;
    if (typeof crop.crop !== 'string') return false;
    if (!isInteger(crop.stage) || crop.stage < 0 || crop.stage > 4) return false;
    if (!isInteger(crop.daysGrown) || crop.daysGrown < 0) return false;
  }
  return true;
}

function isItemStack(value: unknown): value is ItemStack {
  return (
    isRecord(value) &&
    typeof value.item === 'string' &&
    value.item.length > 0 &&
    isInteger(value.count) &&
    value.count >= 0
  );
}

function isNpcState(value: unknown): value is NpcState {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    isFiniteNumber(value.x) &&
    isFiniteNumber(value.y) &&
    isFacing(value.facing) &&
    isFiniteNumber(value.hearts) &&
    (value.lastGiftDay === undefined || isInteger(value.lastGiftDay)) &&
    (value.met === undefined || typeof value.met === 'boolean')
  );
}

function isRumorSeed(value: unknown): value is RumorSeed {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    isInteger(value.day) &&
    typeof value.subject === 'string' &&
    typeof value.claim === 'string' &&
    isRecord(value.detail) &&
    isFiniteNumber(value.confidence) &&
    isStringArray(value.refs)
  );
}

function isRumor(value: unknown): value is Rumor {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.subject === 'string' &&
    typeof value.claim === 'string' &&
    isRecord(value.detail) &&
    (value.valence === -1 || value.valence === 0 || value.valence === 1) &&
    isFiniteNumber(value.confidence) &&
    typeof value.source === 'string' &&
    isInteger(value.ttl) &&
    Array.isArray(value.path) &&
    Array.isArray(value.refs)
  );
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export function validateSave(raw: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const push = (path: string, message: string) => issues.push({ path, message });

  if (!isRecord(raw)) {
    push('', 'save must be an object');
    return issues;
  }

  if (raw.version !== SAVE_VERSION) {
    push('version', `expected version ${SAVE_VERSION}`);
  }
  if (!isInteger(raw.seed) || raw.seed < 0) {
    push('seed', 'seed must be a non-negative integer');
  }
  if (!isInteger(raw.day) || raw.day < 1) {
    push('day', 'day must be an integer >= 1');
  }
  if (
    !isFiniteNumber(raw.minutes) ||
    raw.minutes < DAY_START_MINUTES ||
    raw.minutes > DAY_END_MINUTES
  ) {
    push('minutes', `minutes must be within ${DAY_START_MINUTES}..${DAY_END_MINUTES}`);
  }
  if (!isFiniteNumber(raw.gold)) {
    push('gold', 'gold must be a finite number');
  }
  if (!isFiniteNumber(raw.energy) || raw.energy < 0 || raw.energy > MAX_ENERGY) {
    push('energy', `energy must be within 0..${MAX_ENERGY}`);
  }
  if (!isRecord(raw.player)) {
    push('player', 'player must be an object');
  } else {
    const player = raw.player;
    if (!isFiniteNumber(player.x)) push('player.x', 'x must be a number');
    if (!isFiniteNumber(player.y)) push('player.y', 'y must be a number');
    if (!isFacing(player.facing)) push('player.facing', 'facing must be up/down/left/right');
  }
  if (!isRecord(raw.tiles)) {
    push('tiles', 'tiles must be an object');
  } else {
    for (const [key, tile] of Object.entries(raw.tiles)) {
      const index = Number(key);
      if (!Number.isInteger(index) || index < 0 || index >= MAP_TILE_COUNT) {
        push(`tiles.${key}`, 'tile key must be a valid tile index');
      } else if (!isTileState(tile)) {
        push(`tiles.${key}`, 'invalid tile state');
      }
    }
  }
  if (!Array.isArray(raw.inventory) || !raw.inventory.every(isItemStack)) {
    push('inventory', 'inventory must be an ItemStack array');
  }
  if (!isRecord(raw.flags)) {
    push('flags', 'flags must be a record');
  } else {
    for (const [key, value] of Object.entries(raw.flags)) {
      if (!isFiniteNumber(value)) push(`flags.${key}`, 'flag value must be a number');
    }
  }
  if (!isRecord(raw.npcs)) {
    push('npcs', 'npcs must be a record');
  } else {
    for (const [key, value] of Object.entries(raw.npcs)) {
      if (!isNpcState(value)) push(`npcs.${key}`, 'invalid npc state');
    }
  }
  if (!Array.isArray(raw.rumors) || !raw.rumors.every(isRumor)) {
    push('rumors', 'rumors must be a Rumor array');
  }
  if (!Array.isArray(raw.quests)) {
    push('quests', 'quests must be an array');
  } else {
    raw.quests.forEach((quest, index) => {
      if (
        !isRecord(quest) ||
        typeof quest.id !== 'string' ||
        typeof quest.state !== 'string' ||
        !(QUEST_STATUSES as readonly string[]).includes(quest.state)
      ) {
        push(`quests.${index}`, 'invalid quest state');
      }
    });
  }
  if (!isRecord(raw.lights)) {
    push('lights', 'lights must be an object');
  } else {
    for (const [key, value] of Object.entries(raw.lights)) {
      if (!isInteger(value) || value < 0 || value > 3) {
        push(`lights.${key}`, 'window light state must be 0..3');
      }
    }
  }
  if (!isRecord(raw.fund)) {
    push('fund', 'fund must be an object');
  } else {
    const fund = raw.fund;
    if (!isRecord(fund.donations)) {
      push('fund.donations', 'donations must be an object');
    } else {
      for (const [key, value] of Object.entries(fund.donations)) {
        if (!isFiniteNumber(value) || value < 0) {
          push(`fund.donations.${key}`, 'donation must be a non-negative number');
        }
      }
    }
    if (!Array.isArray(fund.built) || !fund.built.every((id) => typeof id === 'string')) {
      push('fund.built', 'built must be a string array');
    }
  }
  if (!Array.isArray(raw.records) || !raw.records.every((id) => typeof id === 'string')) {
    push('records', 'records must be a string array');
  }
  if (!isFiniteNumber(raw.savedAt)) {
    push('savedAt', 'savedAt must be a finite number');
  }
  if (typeof raw.checksum !== 'string' || !/^[0-9a-f]{8}$/.test(raw.checksum)) {
    push('checksum', 'checksum must be 8 lowercase hex characters');
  }
  validateM2Fields(raw, push);
  validateM2cFields(raw, push);
  validateM4Fields(raw, push);

  return issues;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isMemoryBankState(value: unknown): boolean {
  return (
    isRecord(value) &&
    Array.isArray(value.episodic) &&
    Array.isArray(value.pinned) &&
    Array.isArray(value.reflections) &&
    Array.isArray(value.chronicle) &&
    isStringArray(value.pendingMention) &&
    Array.isArray(value.eventLog)
  );
}

function isBoardCard(value: unknown): value is BoardCard {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.rumorId === 'string' &&
    typeof value.subject === 'string' &&
    typeof value.claim === 'string' &&
    (value.valence === -1 || value.valence === 0 || value.valence === 1) &&
    isFiniteNumber(value.confidence) &&
    isInteger(value.ttl) &&
    (value.status === 'open' || value.status === 'verified' || value.status === 'stale')
  );
}

function validateM2Fields(
  raw: Record<string, unknown>,
  push: (path: string, message: string) => void,
): void {
  if (!isRecord(raw.memories)) {
    push('memories', 'memories must be an object');
  } else {
    for (const [id, bank] of Object.entries(raw.memories)) {
      if (!isMemoryBankState(bank)) push(`memories.${id}`, 'invalid memory bank');
    }
  }
  const board = raw.board;
  if (!isRecord(board) || !Array.isArray(board.cards) || !Array.isArray(board.questions)) {
    push('board', 'board must have cards and questions');
  } else {
    board.cards.forEach((card, index) => {
      if (!isBoardCard(card)) push(`board.cards.${index}`, 'invalid board card');
    });
  }
  const letters = raw.letters;
  if (!isRecord(letters) || !Array.isArray(letters.letters)) {
    push('letters', 'letters must be an object with letters');
  }
  const reputation = raw.reputation;
  if (
    !isRecord(reputation) ||
    !isFiniteNumber(reputation.score) ||
    !isFiniteNumber(reputation.gap) ||
    typeof reputation.verdict !== 'string'
  ) {
    push('reputation', 'invalid reputation');
  }
  const offline = raw.offline;
  if (!isRecord(offline) || !isInteger(offline.days) || !isStringArray(offline.lines)) {
    push('offline', 'invalid offline log');
  }
  if (
    raw.newspaper !== null &&
    !(isRecord(raw.newspaper) && typeof raw.newspaper.title === 'string')
  ) {
    push('newspaper', 'newspaper must be null or an object');
  }
  const porch = raw.porch;
  if (
    !isRecord(porch) ||
    typeof porch.resolved !== 'boolean' ||
    typeof porch.slip !== 'boolean'
  ) {
    push('porch', 'invalid porch state');
  }
}

function isCommitment(value: unknown): value is Commitment {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.npcId === 'string' &&
    typeof value.item === 'string' &&
    isInteger(value.targetDay) &&
    isInteger(value.createdDay) &&
    (value.state === 'pending' || value.state === 'fulfilled' || value.state === 'broken')
  );
}

function validateM2cFields(
  raw: Record<string, unknown>,
  push: (path: string, message: string) => void,
): void {
  if (!Array.isArray(raw.commitments) || !raw.commitments.every(isCommitment)) {
    push('commitments', 'commitments must be a Commitment array');
  }
  const defense = raw.defense;
  if (!isRecord(defense) || !Array.isArray(defense.log)) {
    push('defense', 'defense must be an object with a log array');
  }
  const story = raw.story;
  if (
    !isRecord(story) ||
    !isRecord(story.main) ||
    !isRecord(story.short) ||
    !isStringArray(story.notes)
  ) {
    push('story', 'story must have main, short and notes');
  } else {
    for (const id of ['A', 'B', 'C', 'D']) {
      const entry = story.main[id];
      if (
        !isRecord(entry) ||
        !isInteger(entry.beats) ||
        entry.beats < 0 ||
        entry.beats > 3 ||
        typeof entry.done !== 'boolean'
      ) {
        push(`story.main.${id}`, 'invalid main story state');
      }
    }
    for (const [id, entry] of Object.entries(story.short)) {
      if (
        !isRecord(entry) ||
        !isInteger(entry.beats) ||
        entry.beats < 0 ||
        entry.beats > 2 ||
        typeof entry.done !== 'boolean'
      ) {
        push(`story.short.${id}`, 'invalid short story state');
      }
    }
  }
  const llm = raw.llm;
  if (!isRecord(llm) || !isInteger(llm.day) || !isInteger(llm.used) || llm.used < 0) {
    push('llm', 'llm must be { day, used }');
  }
}

function validateM4Fields(
  raw: Record<string, unknown>,
  push: (path: string, message: string) => void,
): void {
  const townlog = raw.townlog;
  if (!isRecord(townlog)) {
    push('townlog', 'townlog must be an object');
    return;
  }
  if (!Array.isArray(townlog.seeds) || !townlog.seeds.every(isRumorSeed)) {
    push('townlog.seeds', 'townlog.seeds must be a RumorSeed array');
  }
  if (!isRecord(townlog.spreadLog)) {
    push('townlog.spreadLog', 'townlog.spreadLog must be a record');
  } else {
    for (const [key, value] of Object.entries(townlog.spreadLog)) {
      if (!isInteger(value)) push(`townlog.spreadLog.${key}`, 'spreadLog value must be an integer');
    }
  }
}

export type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

export const MIGRATIONS: Record<number, Migration> = {};

export function migrateChain(raw: unknown): SaveV5 {
  if (!isRecord(raw)) {
    throw new SaveError('save is not an object');
  }
  let data: Record<string, unknown> = raw;
  const rawVersion = data.version;
  if (typeof rawVersion !== 'number' || !Number.isInteger(rawVersion) || rawVersion < 0) {
    throw new SaveError('save has no valid version');
  }
  let version: number = rawVersion;
  if (version > SAVE_VERSION) {
    throw new SaveError(`save version ${version} is newer than supported ${SAVE_VERSION}`);
  }
  while (version < SAVE_VERSION) {
    const migrate = MIGRATIONS[version];
    if (!migrate) {
      throw new SaveError(`no migration from version ${version}`);
    }
    data = migrate(data);
    const nextVersion = data.version;
    if (typeof nextVersion !== 'number' || nextVersion <= version) {
      throw new SaveError(`migration from version ${version} did not advance the version`);
    }
    version = nextVersion;
  }
  return data as unknown as SaveV5;
}

export function serializeSave(state: SaveV5): string {
  const body: SaveV5 = { ...state, checksum: computeChecksum(state) };
  return JSON.stringify(body);
}

export function parseSave(text: string): SaveV5 {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new SaveError(`save is not valid JSON: ${(error as Error).message}`);
  }
  const migrated = migrateChain(raw);
  const issues = validateSave(migrated);
  if (issues.length > 0) {
    const summary = issues
      .slice(0, 3)
      .map((issue) => `${issue.path || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new SaveError(`invalid save: ${summary}`);
  }
  const expected = computeChecksum(migrated);
  if (migrated.checksum !== expected) {
    throw new SaveError('save checksum mismatch');
  }
  return migrated as unknown as SaveV5;
}

export function createNewSave(seed: number, savedAt: number): SaveV5 {
  const state: SaveV5 = {
    version: SAVE_VERSION,
    seed,
    day: STARTING_DAY,
    minutes: STARTING_MINUTES,
    gold: STARTING_GOLD,
    energy: STARTING_ENERGY,
    player: {
      x: PLAYER_START.x,
      y: PLAYER_START.y,
      facing: STARTING_FACING,
    },
    tiles: {} as Record<number, TileState>,
    inventory: [{ item: 'parsnip_seed', count: STARTING_SEEDS }],
    flags: {},
    npcs: {} as Record<string, NpcState>,
    rumors: [] as Rumor[],
    quests: [],
    lights: {},
    fund: { donations: {}, built: [] },
    records: [],
    memories: {},
    board: createBoard(),
    letters: createLetterBook(),
    reputation: emptyReputation(),
    offline: emptyOffline(),
    newspaper: null,
    porch: createPorch(),
    commitments: [],
    defense: { log: [] },
    story: createStoryState(),
    llm: { day: 0, used: 0 },
    townlog: { seeds: [], spreadLog: {} },
    savedAt,
    checksum: '',
  };
  state.checksum = computeChecksum(state);
  return state;
}

export function stateHash(state: GameState): string {
  const { checksum: _checksum, ...body } = state;
  return fnv1a(canonicalJson(body));
}
