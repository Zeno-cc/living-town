import { describe, expect, it } from 'vitest';
import {
  QUEST_TRANSITIONS,
  acceptQuest,
  canTurnIn,
  completeQuest,
  completedCount,
  countItem,
  hasItems,
  isUnlocked,
  offerQuest,
  questStatus,
  removeItems,
  turnIn,
  unlocksFor,
} from '../../src/sim/quests';
import type { QuestDef } from '../../src/sim/quests';
import type { ItemStack, QuestState } from '../../src/sim/state';
import { quests } from '../../src/data';

const parsnipQuest: QuestDef = {
  id: 'q1',
  title: '给酒馆送 2 个防风草',
  summary: '老麦要做新菜',
  giver: 'laomai',
  item: 'parsnip',
  count: 2,
  rewardGold: 80,
  rewardHearts: 1,
};
const gatedQuest: QuestDef = { ...parsnipQuest, id: 'q2', requires: 'q1', unlock: 'tavern' };

describe('quest state machine', () => {
  it('goes offered -> active -> done and nowhere else', () => {
    expect(QUEST_TRANSITIONS).toEqual({ offered: ['active'], active: ['done'], done: [] });
    const log: QuestState[] = [];
    expect(offerQuest(log, 'q1')).toBe(true);
    expect(offerQuest(log, 'q1')).toBe(false);
    expect(questStatus(log, 'q1')).toBe('offered');
    expect(completeQuest(log, 'q1')).toBe(false);
    expect(acceptQuest(log, parsnipQuest)).toBe(true);
    expect(questStatus(log, 'q1')).toBe('active');
    expect(acceptQuest(log, parsnipQuest)).toBe(false);
    expect(completeQuest(log, 'q1')).toBe(true);
    expect(questStatus(log, 'q1')).toBe('done');
    expect(completeQuest(log, 'q1')).toBe(false);
    expect(acceptQuest(log, parsnipQuest)).toBe(false);
  });

  it('rejects unknown quests and unoffered transitions', () => {
    const log: QuestState[] = [];
    expect(acceptQuest(log, parsnipQuest)).toBe(false);
    expect(completeQuest(log, 'q1')).toBe(false);
    expect(questStatus(log, 'q1')).toBeUndefined();
  });

  it('keeps a gated quest locked until its prerequisite is done', () => {
    const log: QuestState[] = [];
    offerQuest(log, 'q1');
    offerQuest(log, 'q2');
    expect(isUnlocked(log, gatedQuest)).toBe(false);
    expect(acceptQuest(log, gatedQuest)).toBe(false);
    acceptQuest(log, parsnipQuest);
    completeQuest(log, 'q1');
    expect(isUnlocked(log, gatedQuest)).toBe(true);
    expect(acceptQuest(log, gatedQuest)).toBe(true);
    expect(isUnlocked(log, parsnipQuest)).toBe(true);
  });
});

describe('items and turn in', () => {
  const inventory: ItemStack[] = [
    { item: 'parsnip', count: 1 },
    { item: 'parsnip_seed', count: 4 },
    { item: 'parsnip', count: 2 },
  ];

  it('counts items across stacks without prefix matches', () => {
    expect(countItem(inventory, 'parsnip')).toBe(3);
    expect(countItem(inventory, 'parsnip_seed')).toBe(4);
    expect(countItem(inventory, 'corn')).toBe(0);
    expect(hasItems(inventory, 'parsnip', 3)).toBe(true);
    expect(hasItems(inventory, 'parsnip', 4)).toBe(false);
  });

  it('removes items across stacks and drops empty stacks', () => {
    expect(removeItems(inventory, 'parsnip', 3)).toEqual([
      { item: 'parsnip_seed', count: 4 },
    ]);
    expect(removeItems(inventory, 'parsnip', 2)).toEqual([
      { item: 'parsnip_seed', count: 4 },
      { item: 'parsnip', count: 1 },
    ]);
    expect(removeItems(inventory, 'corn', 1)).toEqual(inventory);
    expect(inventory[0].count).toBe(1);
  });

  it('turns an active quest in, paying gold, hearts and consuming items', () => {
    const log: QuestState[] = [{ id: 'q1', state: 'active' }];
    expect(canTurnIn(log, parsnipQuest, inventory)).toBe(true);
    const result = turnIn(log, parsnipQuest, inventory);
    expect(result.ok).toBe(true);
    expect(result.rewardGold).toBe(80);
    expect(result.rewardHearts).toBe(1);
    expect(result.log).toEqual([{ id: 'q1', state: 'done' }]);
    expect(result.inventory).toEqual([
      { item: 'parsnip_seed', count: 4 },
      { item: 'parsnip', count: 1 },
    ]);
    expect(log[0].state).toBe('active');
    expect(inventory).toHaveLength(3);
  });

  it('refuses turn in when the quest is not active or items are short', () => {
    const active: QuestState[] = [{ id: 'q1', state: 'active' }];
    const offered: QuestState[] = [{ id: 'q1', state: 'offered' }];
    expect(canTurnIn(offered, parsnipQuest, inventory)).toBe(false);
    expect(canTurnIn(active, parsnipQuest, [])).toBe(false);
    const short = turnIn(active, parsnipQuest, [{ item: 'parsnip', count: 1 }]);
    expect(short.ok).toBe(false);
    expect(short.rewardGold).toBe(0);
    expect(short.rewardHearts).toBe(0);
    expect(short.log).toEqual(active);
    expect(short.inventory).toEqual([{ item: 'parsnip', count: 1 }]);
    expect(short.log[0].state).toBe('active');
  });
});

describe('progress helpers', () => {
  it('counts completed quests and lists unlocks', () => {
    const defs: QuestDef[] = [parsnipQuest, gatedQuest];
    const log: QuestState[] = [
      { id: 'q1', state: 'done' },
      { id: 'q2', state: 'active' },
    ];
    expect(completedCount(log)).toBe(1);
    expect(unlocksFor(log, defs)).toEqual([]);
    log[1].state = 'done';
    expect(completedCount(log)).toBe(2);
    expect(unlocksFor(log, defs)).toEqual(['tavern']);
  });
});

describe('shipped quests.json', () => {
  it('supports the full offer -> accept -> turn in flow for the first quest', () => {
    const def = quests[0];
    const log: QuestState[] = [];
    expect(offerQuest(log, def.id)).toBe(true);
    expect(acceptQuest(log, def)).toBe(true);
    const bag: ItemStack[] = [{ item: def.item, count: def.count }];
    const result = turnIn(log, def, bag);
    expect(result.ok).toBe(true);
    expect(result.inventory).toEqual([]);
    expect(unlocksFor(result.log, quests)).toEqual(['tavern']);
  });
});
