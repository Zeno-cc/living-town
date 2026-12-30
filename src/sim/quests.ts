// 委托状态机（设计文档 §2.2、§2.3、§8）：offered -> active -> done。

import type { ItemStack, QuestState, QuestStatus } from './state';

export interface QuestDef {
  id: string;
  title: string;
  summary: string;
  giver: string;
  item: string;
  count: number;
  rewardGold: number;
  rewardHearts: number;
  unlock?: string;
  requires?: string;
}

export const QUEST_TRANSITIONS: Record<QuestStatus, readonly QuestStatus[]> = {
  offered: ['active'],
  active: ['done'],
  done: [],
};

export function questStatus(log: readonly QuestState[], id: string): QuestStatus | undefined {
  return log.find((quest) => quest.id === id)?.state;
}

function transition(log: QuestState[], id: string, to: QuestStatus, from: QuestStatus): boolean {
  const quest = log.find((entry) => entry.id === id);
  if (!quest || quest.state !== from) return false;
  if (!QUEST_TRANSITIONS[quest.state].includes(to)) return false;
  quest.state = to;
  return true;
}

export function offerQuest(log: QuestState[], id: string): boolean {
  if (questStatus(log, id) !== undefined) return false;
  log.push({ id, state: 'offered' });
  return true;
}

export function isUnlocked(log: readonly QuestState[], def: QuestDef): boolean {
  if (def.requires === undefined) return true;
  return questStatus(log, def.requires) === 'done';
}

export function acceptQuest(log: QuestState[], def: QuestDef): boolean {
  if (!isUnlocked(log, def)) return false;
  return transition(log, def.id, 'active', 'offered');
}

export function completeQuest(log: QuestState[], id: string): boolean {
  return transition(log, id, 'done', 'active');
}

export function countItem(inventory: readonly ItemStack[], item: string): number {
  let total = 0;
  for (const stack of inventory) {
    if (stack.item === item) total += stack.count;
  }
  return total;
}

export function hasItems(
  inventory: readonly ItemStack[],
  item: string,
  count: number,
): boolean {
  return countItem(inventory, item) >= count;
}

export function removeItems(
  inventory: readonly ItemStack[],
  item: string,
  count: number,
): ItemStack[] {
  let remaining = count;
  const out: ItemStack[] = [];
  for (const stack of inventory) {
    if (stack.item !== item || remaining === 0) {
      out.push({ ...stack });
      continue;
    }
    const taken = Math.min(stack.count, remaining);
    remaining -= taken;
    if (stack.count - taken > 0) out.push({ item: stack.item, count: stack.count - taken });
  }
  return out;
}

export interface TurnInResult {
  ok: boolean;
  log: QuestState[];
  inventory: ItemStack[];
  rewardGold: number;
  rewardHearts: number;
}

export function canTurnIn(
  log: readonly QuestState[],
  def: QuestDef,
  inventory: readonly ItemStack[],
): boolean {
  return questStatus(log, def.id) === 'active' && hasItems(inventory, def.item, def.count);
}

export function turnIn(
  log: readonly QuestState[],
  def: QuestDef,
  inventory: readonly ItemStack[],
): TurnInResult {
  const copy = log.map((quest) => ({ ...quest }));
  if (!canTurnIn(copy, def, inventory)) {
    return {
      ok: false,
      log: copy,
      inventory: inventory.map((stack) => ({ ...stack })),
      rewardGold: 0,
      rewardHearts: 0,
    };
  }
  completeQuest(copy, def.id);
  return {
    ok: true,
    log: copy,
    inventory: removeItems(inventory, def.item, def.count),
    rewardGold: def.rewardGold,
    rewardHearts: def.rewardHearts,
  };
}

export function completedCount(log: readonly QuestState[]): number {
  return log.filter((quest) => quest.state === 'done').length;
}

export function unlocksFor(
  log: readonly QuestState[],
  defs: readonly QuestDef[],
): string[] {
  const unlocked: string[] = [];
  for (const def of defs) {
    if (def.unlock !== undefined && questStatus(log, def.id) === 'done') {
      unlocked.push(def.unlock);
    }
  }
  return unlocked;
}
