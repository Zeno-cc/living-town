// compactState 组装（设计文档 §7.9）：按 world → persona → memory → relations → rumor 顺序拼，
// 各层按 token 预算截断，合计硬上限 800。中文按 1 字 ≈ 1 token 保守估算。

export const COMPACT_BUDGET = {
  world: 80,
  persona: 160,
  memory: 240,
  relations: 60,
  rumor: 80,
  hard: 800,
} as const;

export interface CompactState {
  world: string;
  persona: string;
  memory: string;
  relations: string;
  rumor: string;
}

export interface CompactRumorLine {
  claim: string;
  confidence: number;
  ttl: number;
}

export interface CompactStateInput {
  day: number;
  seasonName: string;
  weatherName: string;
  festival?: string;
  npcName: string;
  npcRole: string;
  traits: readonly string[];
  pinned: readonly string[];
  episodic: readonly string[];
  reflections: readonly string[];
  chronicle: readonly string[];
  hearts: number;
  trust: number;
  relationTag: string;
  rumor: CompactRumorLine | null;
}

/** 中文 1 字 1 token；ASCII 按 4 字符 1 token 向下取整。保守估计用于截断。 */
export function estimateTokens(text: string): number {
  if (text.length === 0) return 0;
  let ascii = 0;
  let other = 0;
  for (const ch of text) {
    if (ch.charCodeAt(0) < 128) ascii += 1;
    else other += 1;
  }
  return other + Math.ceil(ascii / 4);
}

export function clipToTokens(text: string, budget: number): string {
  if (estimateTokens(text) <= budget) return text;
  let used = 0;
  let out = '';
  for (const ch of text) {
    const cost = ch.charCodeAt(0) < 128 ? 0.25 : 1;
    if (used + cost > budget) break;
    used += cost;
    out += ch;
  }
  return out;
}

export function totalTokens(state: CompactState): number {
  return (
    estimateTokens(state.world) +
    estimateTokens(state.persona) +
    estimateTokens(state.memory) +
    estimateTokens(state.relations) +
    estimateTokens(state.rumor)
  );
}

/** 超硬上限时按 rumor → relations → memory → persona → world 顺序逐层砍。 */
export function fitCompactState(state: CompactState, hard = COMPACT_BUDGET.hard): CompactState {
  const out: CompactState = { ...state };
  const order: (keyof CompactState)[] = ['rumor', 'relations', 'memory', 'persona', 'world'];
  while (totalTokens(out) > hard) {
    let changed = false;
    for (const key of order) {
      if (out[key].length === 0) continue;
      const over = totalTokens(out) - hard;
      if (over <= 0) break;
      const keep = Math.max(0, estimateTokens(out[key]) - Math.max(1, over));
      out[key] = clipToTokens(out[key], keep);
      changed = true;
    }
    if (!changed) break;
  }
  return out;
}

function joinLines(lines: readonly string[], limit: number): string {
  return lines
    .filter((line) => line.length > 0)
    .slice(0, limit)
    .join('；');
}

export function buildCompactState(input: CompactStateInput): CompactState {
  const worldParts = [`春分镇 第${input.day}天`, input.seasonName, input.weatherName];
  if (input.festival) worldParts.push(input.festival);
  const world = clipToTokens(worldParts.join(' '), COMPACT_BUDGET.world);

  const pinned = joinLines(input.pinned.slice(-3), 3);
  const personaParts = [`${input.npcName}（${input.npcRole}）`];
  if (input.traits.length > 0) personaParts.push(`性格：${input.traits.join('、')}`);
  if (pinned.length > 0) personaParts.push(`最近记得：${pinned}`);
  const persona = clipToTokens(personaParts.join('；'), COMPACT_BUDGET.persona);

  const memoryParts: string[] = [];
  if (input.episodic.length > 0) memoryParts.push(`经历：${joinLines(input.episodic.slice(-3), 3)}`);
  if (input.reflections.length > 0) {
    memoryParts.push(`反思：${joinLines(input.reflections.slice(-2).map((r) => r), 2)}`);
  }
  if (input.chronicle.length > 0) memoryParts.push(`编年：${input.chronicle[input.chronicle.length - 1] ?? ''}`);
  const memory = clipToTokens(memoryParts.join('；'), COMPACT_BUDGET.memory);

  const relations = clipToTokens(
    `对玩家 affinity ${input.hearts} trust ${input.trust.toFixed(1)} ${input.relationTag}`,
    COMPACT_BUDGET.relations,
  );

  const rumor = clipToTokens(
    input.rumor
      ? `${input.rumor.claim}(${input.rumor.confidence.toFixed(1)}, ${input.rumor.ttl}跳)`
      : '暂时没听说什么',
    COMPACT_BUDGET.rumor,
  );

  return fitCompactState({ world, persona, memory, relations, rumor });
}
