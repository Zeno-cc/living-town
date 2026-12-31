// M12 玩家也被流言 + 镇民评价（设计文档 §4.1 M12）：
// 玩家在 rumors 里也是 subject。日切后计算 reputation 与 gap（流言求和 vs 真实行为分），
// 睡觉界面给一句由 gap 决定的判词（可以是假的，且是系统故意给的）。
// Tab 地图旁「镇民评价」只显示 3 条最流行的说法，不标真假。

import type { Rumor, ReputationState, WorldEventState } from './state';

export const VERDICT_THRESHOLDS = {
  beloved: -0.6,
  liked: -0.25,
  neutral: 0.25,
  disliked: 0.6,
} as const;

export const VERDICTS = {
  beloved: '镇上的人都念着你的好。',
  liked: '镇上觉得你还算个实在人。',
  neutral: '大家对你没什么话说。',
  disliked: '有人在背后议论你，只是没人当面说。',
  hated: '镇上的人都在说你靠不住。',
} as const;

export const EVALUATION_LIMIT = 3;

export function emptyReputation(): ReputationState {
  return { score: 0, truth: 0, gap: 0, verdict: VERDICTS.neutral, day: 0 };
}

function clampUnit(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

/** 流言求和：关于玩家的流言，valence × confidence 求和后归一到 [-1, 1]。 */
export function reputationScore(rumors: readonly Rumor[]): number {
  let sum = 0;
  for (const rumor of rumors) {
    if (rumor.subject !== 'player') continue;
    sum += rumor.valence * rumor.confidence;
  }
  return clampUnit(sum / 2);
}

/** 真实行为分：涉及玩家的事件，valence × importance 求和后归一到 [-1, 1]。 */
export function truthScore(events: readonly WorldEventState[]): number {
  let sum = 0;
  let weight = 0;
  for (const event of events) {
    if (!event.subjects.includes('player') && event.actor !== 'player') continue;
    sum += event.valence * event.importance;
    weight += event.importance;
  }
  if (weight === 0) return 0;
  return clampUnit(sum / weight);
}

export function verdictFor(gap: number): string {
  if (gap <= VERDICT_THRESHOLDS.beloved) return VERDICTS.beloved;
  if (gap <= VERDICT_THRESHOLDS.liked) return VERDICTS.liked;
  if (gap < VERDICT_THRESHOLDS.neutral) return VERDICTS.neutral;
  if (gap < VERDICT_THRESHOLDS.disliked) return VERDICTS.disliked;
  return VERDICTS.hated;
}

export function computeReputation(
  rumors: readonly Rumor[],
  events: readonly WorldEventState[],
  day: number,
): ReputationState {
  const score = reputationScore(rumors);
  const truth = truthScore(events);
  const gap = clampUnit(score - truth);
  return { score, truth, gap, verdict: verdictFor(gap), day };
}

export interface Evaluation {
  claim: string;
  confidence: number;
}

/** Tab 地图旁「镇民评价」：3 条最流行关于玩家的说法，不标真假。 */
export function townEvaluation(rumors: readonly Rumor[], limit = EVALUATION_LIMIT): Evaluation[] {
  return rumors
    .filter((rumor) => rumor.subject === 'player')
    .slice()
    .sort((a, b) => b.confidence - a.confidence || (a.id < b.id ? -1 : 1))
    .slice(0, limit)
    .map((rumor) => ({ claim: rumor.claim, confidence: rumor.confidence }));
}

export function evaluationLines(rumors: readonly Rumor[]): string[] {
  const list = townEvaluation(rumors);
  if (list.length === 0) return ['镇上还没人议论你'];
  return list.map((entry) => `「${entry.claim}」`);
}

export interface SleepVerdict {
  verdict: string;
  gap: number;
}

/** 睡前判词：由 gap 决定，可以是假的。 */
export function sleepVerdict(reputation: ReputationState): SleepVerdict {
  return { verdict: reputation.verdict, gap: reputation.gap };
}
