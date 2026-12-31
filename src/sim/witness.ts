// M03 见证视野（设计文档 §4.1 M03）：
// 只有 NPC 真实视野内的玩家行为才产生 observed 流言；视野半径白天 8 格、夜间 4 格，穿墙不算。
// inferred 只由好感与已有事实推导，公式写死：好感 ≥ 6 且当天被冷落 →「他是不是看不起我们」。

import { createRumor, type CreateRumorInput } from './rumor';
import type { RegionId } from './state';

export const SIGHT = {
  dayRadius: 8,
  nightRadius: 4,
  nightFromMinutes: 22 * 60,
} as const;

export const INFERRED_HEARTS = 6;
export const INFERRED_CLAIM = '他是不是看不起我们';

export interface SightPoint {
  x: number;
  y: number;
  region: RegionId;
}

export type BlockedFn = (x: number, y: number) => boolean;

export function sightRadius(minutes: number): number {
  return minutes >= SIGHT.nightFromMinutes ? SIGHT.nightRadius : SIGHT.dayRadius;
}

export function chebyshev(ax: number, ay: number, bx: number, by: number): number {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

export function lineOfSight(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  blocked: BlockedFn,
): boolean {
  const steps = Math.max(Math.abs(toX - fromX), Math.abs(toY - fromY));
  if (steps <= 1) return true;
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    const x = Math.round(fromX + (toX - fromX) * t);
    const y = Math.round(fromY + (toY - fromY) * t);
    if (blocked(x, y)) return false;
  }
  return true;
}

export function canObserve(
  observer: SightPoint,
  target: SightPoint,
  minutes: number,
  blocked: BlockedFn,
): boolean {
  if (observer.region !== target.region) return false;
  if (chebyshev(observer.x, observer.y, target.x, target.y) > sightRadius(minutes)) return false;
  return lineOfSight(observer.x, observer.y, target.x, target.y, blocked);
}

export function shouldInfer(hearts: number, visitedToday: boolean): boolean {
  return hearts >= INFERRED_HEARTS && !visitedToday;
}

export function inferredRumorInput(day: number, npcId: string): CreateRumorInput {
  return {
    id: `inf_${day}_${npcId}`,
    subject: 'player',
    claim: INFERRED_CLAIM,
    detail: { time: '今天' },
    valence: -1,
    origin: 'inferred',
    source: npcId,
    refs: [`e_${day}_0`],
  };
}

export interface ObservedRumorInput {
  day: number;
  witnessId: string;
  kind: string;
  claim: string;
  valence?: -1 | 0 | 1;
  detail?: CreateRumorInput['detail'];
}

export function observedRumorInput(input: ObservedRumorInput): CreateRumorInput {
  return {
    id: `obs_${input.day}_${input.kind}_${input.witnessId}`,
    subject: 'player',
    claim: input.claim,
    detail: input.detail ?? {},
    valence: input.valence ?? 0,
    origin: 'observed',
    source: input.witnessId,
    refs: [`e_${input.day}_${input.kind}`],
  };
}

export function buildObservedRumor(input: ObservedRumorInput) {
  return createRumor(observedRumorInput(input));
}
