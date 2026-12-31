// M14 留声机与三音动机（设计文档 §3.3、§4 M14）：
// 四张唱片切换当天 BGM 层级与流言话题池；三音动机在相遇、对话、门口播放。

import { createRng, deriveSeed } from './rng';
import type { GameState, Season } from './state';

export type RecordId = 'spring' | 'summer' | 'autumn' | 'winter';

export interface RecordDef {
  id: RecordId;
  name: string;
  season: Season;
  layer: string;
  mode: string;
  bpm: number;
  topics: string[];
}

export const RECORDS: Record<RecordId, RecordDef> = {
  spring: {
    id: 'spring',
    name: '《春》',
    season: 0,
    layer: 'accordion',
    mode: 'D dorian',
    bpm: 96,
    topics: ['种子', '集市', '天气', '新来的农场主'],
  },
  summer: {
    id: 'summer',
    name: '《夏》',
    season: 1,
    layer: 'melodica',
    mode: 'A lydian',
    bpm: 96,
    topics: ['河灯', '渡口', '雷雨', '夜市'],
  },
  autumn: {
    id: 'autumn',
    name: '《秋》',
    season: 2,
    layer: 'guitar',
    mode: 'D mixolydian',
    bpm: 96,
    topics: ['收成', '粮价', '丰收宴', '储粮'],
  },
  winter: {
    id: 'winter',
    name: '《冬》',
    season: 3,
    layer: 'bass',
    mode: 'B minor',
    bpm: 68,
    topics: ['守夜', '炉火', '旧事', '谁要离镇'],
  },
};

export const RECORD_IDS = Object.keys(RECORDS) as RecordId[];

export const RECORD_FLAG = 'gramophone:record';

export function isRecordId(value: string): value is RecordId {
  return Object.prototype.hasOwnProperty.call(RECORDS, value);
}

export function collectRecord(state: GameState, id: string): boolean {
  if (!isRecordId(id)) return false;
  if (state.records.includes(id)) return false;
  state.records.push(id);
  return true;
}

export function defaultRecordForDay(day: number): RecordId {
  const season = (Math.floor((day - 1) / 28) % 4) as Season;
  return RECORD_IDS[season];
}

export function currentRecord(state: GameState): RecordDef {
  const stored = state.flags[RECORD_FLAG];
  const id = stored === undefined ? defaultRecordForDay(state.day) : RECORD_IDS[stored];
  return RECORDS[id] ?? RECORDS.spring;
}

export function switchRecord(state: GameState, id: string): { ok: boolean; message: string } {
  if (!isRecordId(id)) return { ok: false, message: '没有这张唱片' };
  if (!state.records.includes(id)) return { ok: false, message: `还没收集到${RECORDS[id].name}` };
  state.flags[RECORD_FLAG] = RECORD_IDS.indexOf(id);
  return { ok: true, message: `留声机换上了${RECORDS[id].name}` };
}

export function recordTopics(state: GameState): string[] {
  return currentRecord(state).topics.slice();
}

/** 当天 BGM 层级：夜晚去掉全部打击乐，留声机唱片决定主奏。 */
export function bgmLayer(state: GameState): { layer: string; bpm: number; night: boolean } {
  const record = currentRecord(state);
  const night = state.minutes >= 22 * 60 || state.minutes < 6 * 60;
  return { layer: record.layer, bpm: night ? 68 : record.bpm, night };
}

// ── 三音动机 ────────────────────────────────────────────────

export const MOTIF_STEP = 2; // 种子在 5 个半音内微调：−2..+2

export function motifRootShift(seed: number): number {
  const rng = createRng(deriveSeed(seed, 'motif:root'), 'motif');
  return rng.int(-MOTIF_STEP, MOTIF_STEP);
}

export function motifNotes(seed: number, motif: readonly number[]): number[] {
  const shift = motifRootShift(seed);
  return motif.map((note) => note + shift);
}

export const D4_HZ = 293.66;

export function semitoneToHz(semitone: number, baseHz = D4_HZ): number {
  return Math.round(baseHz * Math.pow(2, semitone / 12) * 100) / 100;
}

export function motifFrequencies(seed: number, motif: readonly number[]): number[] {
  return motifNotes(seed, motif).map((note) => semitoneToHz(note));
}

/** 相遇 / 对话 / 门口播动机的音色。 */
export type MotifVoice = 'accordion' | 'harmonica' | 'harmonica_door' | 'whisper';

export const MOTIF_VOICES: Record<MotifVoice, { wave: 'sine' | 'square' | 'triangle'; gain: number }> = {
  accordion: { wave: 'triangle', gain: 0.16 },
  harmonica: { wave: 'square', gain: 0.1 },
  harmonica_door: { wave: 'sine', gain: 0.08 },
  whisper: { wave: 'sine', gain: 0.05 },
};
