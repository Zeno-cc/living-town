// M04 深夜班次（设计文档 §4 M04、§2.2）：22:00 后 3 位居民上夜班，
// 产出稀有采集物与秘密对话；每过 1 游戏小时次日体力上限 −5，最多 −20。

import { LATE_NIGHT } from './constants';
import { lateNightPenaltyFor } from './energy';
import { createRng, deriveSeed } from './rng';
import { gatherAt, NIGHT_GATHER_ITEMS } from './gather';
import type { GameState, RegionId } from './state';

export const NIGHT_START_MINUTES = LATE_NIGHT.fromMinutes;
export const NIGHT_UNLOCK_DAY = 2;

export interface NightShiftDef {
  npcId: string;
  place: string;
  region: RegionId;
  item: string;
}

export const NIGHT_SHIFTS: readonly NightShiftDef[] = [
  { npcId: 'age', place: '灯塔', region: 'river', item: 'dew_drop' },
  { npcId: 'linyan', place: '小学', region: 'town', item: 'moonlight_grass' },
  { npcId: 'baizhi', place: '后山', region: 'farm', item: 'moonlight_grass' },
];

export const NIGHT_SHIFT_IDS = NIGHT_SHIFTS.map((shift) => shift.npcId);

export const NIGHT_RARE_ITEMS = NIGHT_GATHER_ITEMS;

export function nightShiftActive(day: number, minutes: number): boolean {
  return day >= NIGHT_UNLOCK_DAY && minutes >= NIGHT_START_MINUTES;
}

export function nightShiftFor(npcId: string): NightShiftDef | undefined {
  return NIGHT_SHIFTS.find((shift) => shift.npcId === npcId);
}

export function nightShiftsAt(day: number, minutes: number): NightShiftDef[] {
  return nightShiftActive(day, minutes) ? [...NIGHT_SHIFTS] : [];
}

export function nightWorkerAt(day: number, minutes: number, npcId: string): boolean {
  return nightShiftsAt(day, minutes).some((shift) => shift.npcId === npcId);
}

export interface SecretLine {
  npcId: string;
  text: string;
}

const SECRET_LINES: Record<string, string[]> = {
  age: [
    '灯塔上的风今晚是往镇上吹的，有人在等一封不会到的信吧。',
    '我写歌从不写结尾，结尾都是别人替我想的。',
    '你别问那晚谁从桥上走过去了，我只听见两种脚步。',
  ],
  linyan: [
    '作业本里夹着一张没交的纸，上面只写了「我想留下」。',
    '晴天的夜里，教室里的灯比太阳还亮，你不信就来看。',
    '明天有人要转学，我今天才知道。',
  ],
  baizhi: [
    '月光草只在这个时辰采，早了没药性，晚了就谢了。',
    '药柜第三格别碰，那不是给活人用的。',
    '后山的土比镇上的话老实。',
  ],
};

export function nightSecretLine(seed: number, npcId: string, day: number): SecretLine {
  const lines = SECRET_LINES[npcId] ?? ['夜里没什么好说的。'];
  const rng = createRng(deriveSeed(seed, `night:${npcId}:${day}`), 'night');
  return { npcId, text: rng.pick(lines) };
}

export function nightSecretAvailable(state: GameState, npcId: string): boolean {
  return nightShiftActive(state.day, state.minutes) && nightShiftFor(npcId) !== undefined;
}

/** 玩家在夜班位置旁听秘密对话：一天一次，不计好感。 */
export function listenNightSecret(state: GameState, npcId: string): SecretLine | null {
  if (!nightSecretAvailable(state, npcId)) return null;
  const key = `night:secret:${npcId}:${state.day}`;
  if (state.flags[key] === 1) return null;
  state.flags[key] = 1;
  return nightSecretLine(state.seed, npcId, state.day);
}

/** 夜间稀有采集：必须 22:00 后且藏点是夜间点。 */
export function nightGather(
  state: GameState,
  region: RegionId,
  x: number,
  y: number,
): string | null {
  if (!nightShiftActive(state.day, state.minutes)) return null;
  return gatherAt(state, region, x, y);
}

/** 次日体力上限：22:00 后每过 1 小时 −5，最多 −20。 */
export function nextDayEnergyCap(minutes: number): number {
  return 100 - lateNightPenaltyFor(minutes);
}
