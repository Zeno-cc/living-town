// M11 辩解（设计文档 §4.1 M11）：玩家被 confidence > 0.5 的坏流言缠身时，
// 可对当事人辩解。LLM 只把自由输入归成 deny/admit/shift_blame/silence 四选一，
// 成败概率与后果全部在 sim 内用种子确定性掷骰。

import { createRng, deriveSeed } from './rng';
import type { DefenseAction, Rumor } from './state';

export const DEFENSE_CONFIDENCE_FLOOR = 0.5;
export const DEFENSE_ACTIONS: readonly DefenseAction[] = ['deny', 'admit', 'shift_blame', 'silence'];
export const DENY_FACTOR = 0.7;
export const SHIFT_FACTOR = 0.5;
export const SHIFT_SUCCESS_FACTOR = 0.4;
export const SHIFT_FAIL_HEARTS = 1;
export const DENY_FAIL_HEARTS = 1;
export const ADMIT_HEARTS = 1;
export const SILENCE_DROP = 0.1;
export const CONFIDENCE_MIN = 0.2;
export const CONFIDENCE_MAX = 0.9;

export const DEFENSE_LABELS: Record<DefenseAction, string> = {
  deny: '否认',
  admit: '承认',
  shift_blame: '推给别人',
  silence: '沉默',
};

export const DEFENSE_BUTTONS: readonly string[] = DEFENSE_ACTIONS.map(
  (action) => `${DEFENSE_LABELS[action]}（${action}）`,
);

export function isDefenseAction(value: unknown): value is DefenseAction {
  return typeof value === 'string' && (DEFENSE_ACTIONS as readonly string[]).includes(value);
}

export function isBadRumor(rumor: Rumor): boolean {
  return (
    rumor.subject === 'player' &&
    rumor.valence === -1 &&
    rumor.confidence > DEFENSE_CONFIDENCE_FLOOR
  );
}

/** 这条流言是否传到了这位居民手上（源头或传播路径经过他）。 */
export function rumorHeldBy(rumor: Rumor, npcId: string): boolean {
  if (rumor.source === npcId) return true;
  return rumor.path.some((hop) => hop.from === npcId || hop.to === npcId);
}

export function findDefensibleRumor(rumors: readonly Rumor[], npcId: string): Rumor | undefined {
  return rumors
    .filter((rumor) => isBadRumor(rumor) && rumorHeldBy(rumor, npcId))
    .slice()
    .sort((a, b) => b.confidence - a.confidence || (a.id < b.id ? -1 : 1))[0];
}

function clampConfidence(value: number): number {
  return Math.min(CONFIDENCE_MAX, Math.max(CONFIDENCE_MIN, value));
}

export function defenseChance(action: DefenseAction, confidence: number): number {
  switch (action) {
    case 'deny':
      return Math.min(1, Math.max(0, 1 - confidence * DENY_FACTOR));
    case 'admit':
      return 1;
    case 'shift_blame':
      return Math.min(1, Math.max(0, 1 - confidence * SHIFT_FACTOR));
    case 'silence':
      return 1;
    default:
      return 0;
  }
}

export interface DefenseRoll {
  success: boolean;
  chance: number;
  roll: number;
}

export function rollDefense(
  seed: number,
  day: number,
  rumorId: string,
  npcId: string,
  action: DefenseAction,
  confidence: number,
): DefenseRoll {
  const chance = defenseChance(action, confidence);
  const rng = createRng(
    deriveSeed(seed, `defense:${rumorId}:${day}:${npcId}:${action}`),
    'defense',
  );
  const roll = rng.next();
  return { success: roll < chance, chance, roll };
}

export interface DefenseRumorInput {
  id: string;
  subject: string;
  claim: string;
  valence: -1 | 0 | 1;
  origin: 'observed' | 'inferred' | 'player';
  source: string;
  confidence: number;
  refs: string[];
}

export interface DefenseResolution {
  action: DefenseAction;
  success: boolean;
  chance: number;
  roll: number;
  confidence: number;
  heartsDelta: number;
  fact: boolean;
  newRumor: DefenseRumorInput | null;
}

export interface ResolveDefenseInput {
  seed: number;
  day: number;
  npcId: string;
  action: DefenseAction;
  rumor: Rumor;
  otherNpcIds: readonly string[];
  otherNpcName: (id: string) => string;
}

function observedDeny(day: number, rumor: Rumor, npcId: string): DefenseRumorInput {
  return {
    id: `deny_${day}_${rumor.id}`,
    subject: 'player',
    claim: '他否认了',
    valence: 0,
    origin: 'observed',
    source: npcId,
    confidence: 0.9,
    refs: [rumor.id],
  };
}

function shiftRumor(
  day: number,
  rumor: Rumor,
  npcId: string,
  otherId: string,
  otherName: string,
): DefenseRumorInput {
  return {
    id: `shift_${day}_${rumor.id}_${otherId}`,
    subject: otherId,
    claim: `这件事是${otherName}干的`.slice(0, 60),
    valence: -1,
    origin: 'inferred',
    source: npcId,
    confidence: clampConfidence(rumor.confidence),
    refs: [rumor.id],
  };
}

/** 确定性掷骰并给出该动作的全部后果（不直接改存档，由 bridge 落到 state）。 */
export function resolveDefense(input: ResolveDefenseInput): DefenseResolution {
  const { seed, day, npcId, action, rumor } = input;
  const rolled = rollDefense(seed, day, rumor.id, npcId, action, rumor.confidence);
  const base = {
    action,
    success: rolled.success,
    chance: rolled.chance,
    roll: rolled.roll,
  };

  if (action === 'deny') {
    if (rolled.success) {
      return {
        ...base,
        confidence: 0,
        heartsDelta: 0,
        fact: false,
        newRumor: observedDeny(day, rumor, npcId),
      };
    }
    return {
      ...base,
      confidence: rumor.confidence,
      heartsDelta: -DENY_FAIL_HEARTS,
      fact: false,
      newRumor: null,
    };
  }

  if (action === 'admit') {
    return {
      ...base,
      success: true,
      confidence: 1,
      heartsDelta: ADMIT_HEARTS,
      fact: true,
      newRumor: null,
    };
  }

  if (action === 'shift_blame') {
    if (rolled.success) {
      const others = input.otherNpcIds.filter((id) => id !== npcId);
      const rng = createRng(
        deriveSeed(seed, `defense_shift:${rumor.id}:${day}:${npcId}`),
        'defense',
      );
      const otherId = others.length > 0 ? rng.pick(others) : '';
      return {
        ...base,
        confidence: Math.max(CONFIDENCE_MIN, rumor.confidence * SHIFT_SUCCESS_FACTOR),
        heartsDelta: 0,
        fact: false,
        newRumor: otherId
          ? shiftRumor(day, rumor, npcId, otherId, input.otherNpcName(otherId))
          : null,
      };
    }
    return {
      ...base,
      confidence: clampConfidence(rumor.confidence + 0.05),
      heartsDelta: -SHIFT_FAIL_HEARTS,
      fact: false,
      newRumor: null,
    };
  }

  return {
    ...base,
    success: true,
    confidence: Math.max(CONFIDENCE_MIN, rumor.confidence - SILENCE_DROP),
    heartsDelta: 0,
    fact: false,
    newRumor: null,
  };
}

/** 无 LLM 或 LLM 失败时，把自由输入粗分类成四个枚举（关键词兜底）。 */
export function classifyDefenseText(text: string): DefenseAction {
  const clean = text.trim();
  if (clean.length === 0) return 'silence';
  if (/沉默|不说|不想说|算了|……|\.\.\.|^……$/.test(clean)) return 'silence';
  if (/不是我|没有|冤枉|不关我的事/.test(clean)) return 'deny';
  if (/承认|是我|我做的|没错|对，是/.test(clean)) return 'admit';
  if (/是他|是她|都是|怪|他干的|她干的|推给/.test(clean)) return 'shift_blame';
  return 'deny';
}
