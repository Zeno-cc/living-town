import { describe, expect, it } from 'vitest';
import {
  AFFECTS,
  DIALOG_INTENTS,
  DataError,
  crops,
  npcById,
  npcs,
  parseCrops,
  parseNpcs,
  parsePrices,
  parseQuests,
  parseSchedules,
  parseStrings,
  prices,
  questById,
  quests,
  schedules,
  strings,
} from '../../src/data';
import {
  BACKPACK,
  CROPS,
  CROP_IDS,
  DAY_END_MINUTES,
  DAY_START_MINUTES,
  GIFT,
  QUEST_REWARD,
  SHOP_DISCOUNT_10,
  SHOP_DISCOUNT_5,
  seasonOfDay,
} from '../../src/sim/constants';
import { validateScheduleNodes } from '../../src/sim/schedule';
import { GATHER_ITEMS } from '../../src/sim/gather';

describe('crops.json', () => {
  it('has one entry per CropId and matches the constants table', () => {
    expect(crops).toHaveLength(6);
    expect(crops.map((crop) => crop.id).sort()).toEqual([...CROP_IDS].sort());
    for (const crop of crops) {
      expect(crop).toEqual(CROPS[crop.id]);
      expect(crop.seasons).toContain(crop.season);
    }
  });

  it('rejects malformed crop tables', () => {
    expect(() => parseCrops(null)).toThrow(DataError);
    expect(() => parseCrops({ crops: [{ ...CROPS.parsnip, id: 'turnip' }] })).toThrow(
      /unknown crop id/,
    );
    expect(() =>
      parseCrops({ crops: CROP_IDS.map((id) => ({ ...CROPS[id], days: 0 })) }),
    ).toThrow(/days must be >= 1/);
    expect(() =>
      parseCrops({ crops: CROP_IDS.map((id) => ({ ...CROPS[id], seasons: [9] })) }),
    ).toThrow(/season must be 0..3/);
    expect(() =>
      parseCrops({ crops: CROP_IDS.map((id) => ({ ...CROPS[id], yield: 0 })) }),
    ).toThrow(/yield must be >= 1/);
    expect(() =>
      parseCrops({ crops: CROP_IDS.slice(0, 5).map((id) => ({ ...CROPS[id] })) }),
    ).toThrow(/missing crop id/);
    expect(() =>
      parseCrops({ crops: CROP_IDS.map((id) => ({ ...CROPS[id], id: 'parsnip' })) }),
    ).toThrow(/duplicate crop id/);
    expect(() =>
      parseCrops({ crops: CROP_IDS.map((id) => ({ ...CROPS[id], season: 9 })) }),
    ).toThrow(/season must be 0..3/);
    expect(() =>
      parseCrops({ crops: CROP_IDS.map((id) => ({ ...CROPS[id], season: 3 })) }),
    ).toThrow(/season must be listed in seasons/);
    expect(() =>
      parseCrops({ crops: CROP_IDS.map((id) => ({ ...CROPS[id] })) }),
    ).not.toThrow();
  });
});

describe('npcs.json', () => {
  it('ships the twelve residents with personality, tastes and a motif', () => {
    expect(npcs).toHaveLength(12);
    expect(npcs.map((npc) => npc.name)).toEqual([
      '阿岚',
      '苏禾',
      '周棠',
      '老麦',
      '阿潮',
      '林砚',
      '石三',
      '小满',
      '白芷',
      '阿迅',
      '闻远',
      '阿歌',
    ]);
    for (const npc of npcs) {
      expect(npc.personality.traits).toHaveLength(3);
      expect(npc.personality.flippable).toHaveLength(3);
      expect(npc.tastes.loves.length).toBeGreaterThan(0);
      expect(npc.tastes.dislikes.length).toBeGreaterThan(0);
      expect(npc.motif).toHaveLength(3);
      expect(npcById(npc.id)).toBe(npc);
    }
    expect(npcById('nobody')).toBeUndefined();
  });

  it('only mentions real crops in taste lists', () => {
    for (const npc of npcs) {
      for (const item of [...npc.tastes.loves, ...npc.tastes.likes, ...npc.tastes.dislikes]) {
        expect([...CROP_IDS, ...Object.keys(GATHER_ITEMS)]).toContain(item);
      }
    }
  });

  it('rejects malformed npc tables', () => {
    const base = { npcs: JSON.parse(JSON.stringify(npcs)) };
    expect(() => parseNpcs({})).toThrow(DataError);
    const badTraits = JSON.parse(JSON.stringify(base));
    badTraits.npcs[0].personality.traits = ['只有一条'];
    expect(() => parseNpcs(badTraits)).toThrow(/exactly 3 traits/);
    const badFlippable = JSON.parse(JSON.stringify(base));
    badFlippable.npcs[0].personality.flippable = [];
    expect(() => parseNpcs(badFlippable)).toThrow(/exactly 3 flippable/);
    const badMotif = JSON.parse(JSON.stringify(base));
    badMotif.npcs[0].motif = [0, 9, 1];
    expect(() => parseNpcs(badMotif)).toThrow(/5 semitones/);
    const badRole = JSON.parse(JSON.stringify(base));
    badRole.npcs[0].role = '';
    expect(() => parseNpcs(badRole)).toThrow(/non-empty string/);
  });
});

describe('schedules.json', () => {
  it('covers every resident with a valid default day', () => {
    expect(Object.keys(schedules.npcs).sort()).toEqual(npcs.map((npc) => npc.id).sort());
    expect(schedules.moveMinutesPerTile).toBeGreaterThan(0);
    for (const def of Object.values(schedules.npcs)) {
      expect(validateScheduleNodes(def.days.default)).toEqual([]);
    }
  });

  it('has valid per-weekday overrides ending at 1440', () => {
    for (const def of Object.values(schedules.npcs)) {
      for (const nodes of Object.values(def.days)) {
        expect(validateScheduleNodes(nodes)).toEqual([]);
        expect(nodes[0].from).toBe(DAY_START_MINUTES);
        expect(nodes[nodes.length - 1].to).toBe(DAY_END_MINUTES);
      }
      expect(def.days['7'].length).toBeGreaterThan(0);
    }
  });

  it('starts every resident asleep at home before 06:00 is over', () => {
    for (const npc of npcs) {
      const def = schedules.npcs[npc.id];
      const first = def.days.default[0];
      expect(first.state).toBe('sleep');
      expect(first.x).toBe(npc.home.x);
      expect(first.y).toBe(npc.home.y);
      expect(first.place).toBe(npc.home.place);
    }
  });

  it('keeps the shop keeper behind the counter during shop hours', () => {
    const shop = schedules.npcs.zhoutang.days.default;
    const counter = shop.find((node) => node.state === 'work');
    expect(counter?.place).toBe('杂货店');
    expect(counter?.from).toBe(9 * 60);
    expect(counter?.to).toBe(17 * 60);
  });

  it('rejects malformed schedule tables', () => {
    const good = JSON.parse(JSON.stringify(schedules));
    expect(() => parseSchedules({ moveMinutesPerTile: 0, npcs: {} })).toThrow(/must be > 0/);
    const badState = JSON.parse(JSON.stringify(good));
    badState.npcs.alan.days.default[0].state = 'dancing';
    expect(() => parseSchedules(badState)).toThrow(/unknown schedule state/);
    const gap = JSON.parse(JSON.stringify(good));
    gap.npcs.alan.days.default[0].to = 400;
    expect(() => parseSchedules(gap)).toThrow(/previous ends at/);
    const short = JSON.parse(JSON.stringify(good));
    short.npcs.alan.days.default[0].from = 361;
    expect(() => parseSchedules(short)).toThrow(/must start at/);
    const noDefault = JSON.parse(JSON.stringify(good));
    delete noDefault.npcs.alan.days.default;
    expect(() => parseSchedules(noDefault)).toThrow(/default day is required/);
    expect(() => parseSchedules(good)).not.toThrow();
  });
});

describe('quests.json', () => {
  it('has ten quests wired to real residents and crops', () => {
    expect(quests).toHaveLength(10);
    for (const quest of quests) {
      expect(npcById(quest.giver)).toBeDefined();
      expect(CROP_IDS).toContain(quest.item);
      expect(quest.rewardGold).toBeGreaterThanOrEqual(QUEST_REWARD.min);
      expect(quest.rewardGold).toBeLessThanOrEqual(QUEST_REWARD.max);
      expect(quest.count).toBeGreaterThan(0);
      expect(questById(quest.id)).toBe(quest);
    }
    expect(quests[0].unlock).toBe('tavern');
    expect(questById('missing')).toBeUndefined();
  });

  it('opens the tavern with a spring crop quest', () => {
    const first = quests[0];
    expect(first.item).toBe('parsnip');
    expect(first.count).toBe(2);
    expect(seasonOfDay(1)).toBe(0);
  });

  it('rejects malformed quest tables', () => {
    expect(() => parseQuests({ quests: 'nope' })).toThrow(DataError);
    expect(() =>
      parseQuests({ quests: [{ ...quests[0], count: 0 }] }),
    ).toThrow(/count must be >= 1/);
    expect(() =>
      parseQuests({ quests: [{ ...quests[0], rewardHearts: 99 }] }),
    ).toThrow(/rewardHearts/);
    expect(() =>
      parseQuests({ quests: [{ ...quests[0], rewardGold: -1 }] }),
    ).toThrow(/rewardGold/);
    expect(() =>
      parseQuests({ quests: [{ ...quests[0], requires: 'q_nowhere' }] }),
    ).toThrow(/unknown quest/);
    expect(() => parseQuests({ quests: [quests[0], quests[0]] })).toThrow(/duplicate quest id/);
  });
});

describe('prices.json', () => {
  it('matches the economy constants', () => {
    for (const crop of crops) {
      expect(prices.sell[crop.id]).toBe(CROPS[crop.id].price);
      expect(prices.seed[crop.id]).toBe(CROPS[crop.id].seedPrice);
    }
    expect(prices.goods.bread).toBe(15);
    expect(prices.goods.meal).toBe(40);
    expect(prices.goods.backpack_expansion).toBe(BACKPACK.expansionCost);
    expect(prices.discounts).toEqual([
      { hearts: 2, rate: SHOP_DISCOUNT_5 },
      { hearts: 6, rate: SHOP_DISCOUNT_10 },
    ]);
    expect(prices.gift).toEqual({
      correctHearts: GIFT.correctDelta,
      wrongHearts: GIFT.wrongDelta,
      repeatFrom: GIFT.repeatFrom,
      repeatHearts: GIFT.repeatDelta,
    });
  });

  it('rejects malformed price tables', () => {
    const good = JSON.parse(JSON.stringify(prices));
    expect(() => parsePrices(good)).not.toThrow();
    expect(() => parsePrices({})).toThrow(DataError);
    const badRate = JSON.parse(JSON.stringify(good));
    badRate.discounts[0].rate = 1.5;
    expect(() => parsePrices(badRate)).toThrow(/rate must be within 0..1/);
    const negative = JSON.parse(JSON.stringify(good));
    negative.sell.parsnip = -1;
    expect(() => parsePrices(negative)).toThrow(/price must be >= 0/);
  });
});

describe('strings.json', () => {
  it('covers every intent and affect with Chinese lines', () => {
    expect(strings.language).toBe('zh-CN');
    for (const intent of DIALOG_INTENTS) {
      const variants = strings.dialog[intent];
      expect(variants, intent).toBeDefined();
      for (const affect of AFFECTS) {
        expect(variants[affect]?.length ?? 0).toBeGreaterThan(0);
      }
      expect(variants.neutral?.length).toBeGreaterThan(1);
    }
    for (const line of Object.values(strings.ui)) {
      expect(line.length).toBeGreaterThan(0);
    }
    expect(strings.ui.town).toBe('春分镇');
  });

  it('rejects malformed string tables', () => {
    expect(() => parseStrings({ language: 'zh-CN', ui: {}, dialog: {} })).not.toThrow();
    expect(() => parseStrings({ language: 'zh-CN', ui: { x: 1 }, dialog: {} })).toThrow(
      /non-empty string/,
    );
    expect(() =>
      parseStrings({ language: 'zh-CN', ui: {}, dialog: { greet: { neutral: [] } } }),
    ).toThrow(/at least one line/);
  });
});
