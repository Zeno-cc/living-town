import { describe, expect, it } from 'vitest';
import { CROPS, FESTIVAL, MAX_HEART } from '../../src/sim/constants';
import { weatherForDay } from '../../src/sim/weather';
import { regionTileKey } from '../../src/sim/regions';
import { SimBridge, type StorageLike } from '../../src/ui/simBridge';

function makeBridge(seed = 42, storage?: StorageLike): SimBridge {
  return SimBridge.createNew(() => 1_700_000_000_000, {
    seed,
    start: { x: 8, y: 52 },
    storage,
  });
}

function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function findRainyDay(seed: number, from = 2): number {
  for (let day = from; day < from + 200; day += 1) {
    if (weatherForDay(seed, day) === 'rainy') return day;
  }
  throw new Error('no rainy day');
}

function findSunnyDay(seed: number, from = 2): number {
  for (let day = from; day < from + 200; day += 1) {
    if (weatherForDay(seed, day) === 'sunny') return day;
  }
  throw new Error('no sunny day');
}

describe('SimBridge 区域', () => {
  it('默认在农场，切换区域会改 flag 与玩家位置', () => {
    const bridge = makeBridge();
    expect(bridge.region()).toBe('farm');
    const result = bridge.switchRegion('town', { x: 3, y: 32 });
    expect(result.ok).toBe(true);
    expect(bridge.region()).toBe('town');
    expect(bridge.state.player.x).toBe(3);
    expect(bridge.state.player.y).toBe(32);
    bridge.switchRegion('square');
    expect(bridge.region()).toBe('square');
    expect(result.message).toContain('镇中心');
  });

  it('每个区域的 tile 各自独立', () => {
    const bridge = makeBridge();
    bridge.state.energy = MAX_HEART * 10;
    expect(bridge.till(14, 47, 'soil').ok).toBe(true);
    expect(bridge.state.tiles[regionTileKey('farm', 14, 47)]?.tilled).toBe(true);

    bridge.switchRegion('town');
    expect(bridge.getTile(14, 47).tilled).toBeUndefined();
    expect(bridge.plant(14, 47).ok).toBe(false);
    bridge.switchRegion('farm');
    expect(bridge.getTile(14, 47).tilled).toBe(true);
  });

  it('砍树掉落在所属区域里拾取', () => {
    const bridge = makeBridge();
    bridge.switchRegion('town');
    expect(bridge.spaceAction(2, 2, 'tree').ok).toBe(true);
    expect(bridge.drops().some((drop) => drop.region === 'town')).toBe(true);
    expect(bridge.dropsAt(2, 2).some((drop) => drop.item === 'wood')).toBe(true);
    expect(bridge.pickup(2, 2).ok).toBe(true);
    expect(bridge.countItem('wood')).toBe(2);
    bridge.switchRegion('farm');
    expect(bridge.dropsAt(2, 2)).toEqual([]);
  });
});

describe('SimBridge 天气与季节', () => {
  it('雨天日切后自动浇水，晴天不浇', () => {
    const rainy = makeBridge();
    rainy.state.energy = 100;
    expect(rainy.till(14, 47, 'soil').ok).toBe(true);
    rainy.state.day = findRainyDay(42) - 1;
    rainy.sleep();
    expect(rainy.weather()).toBe('rainy');
    expect(rainy.getTile(14, 47).watered).toBe(true);
    expect(rainy.state.energy).toBe(100);

    const sunny = makeBridge();
    expect(sunny.till(14, 47, 'soil').ok).toBe(true);
    sunny.state.day = findSunnyDay(42) - 1;
    sunny.sleep();
    expect(sunny.weather()).toBe('sunny');
    expect(sunny.getTile(14, 47).watered).toBe(false);
  });

  it('季节末换季时枯萎非当季作物', () => {
    const bridge = makeBridge();
    bridge.switchRegion('farm');
    bridge.state.day = 28;
    bridge.state.tiles[regionTileKey('farm', 14, 47)] = {
      tilled: true,
      watered: true,
      crop: { crop: 'parsnip', stage: 3, daysGrown: 2 },
    };
    bridge.sleep();
    expect(bridge.state.day).toBe(29);
    expect(bridge.getTile(14, 47).crop).toBeUndefined();
  });

  it('情人节当天 10:00–16:00 暂停时钟', () => {
    const bridge = makeBridge();
    bridge.state.day = 7;
    bridge.state.minutes = FESTIVAL.startMinutes;
    expect(bridge.clockPaused()).toBe(true);
    bridge.tick(5000);
    expect(bridge.state.minutes).toBe(FESTIVAL.startMinutes);
    expect(bridge.festivalToday()).toBe(true);
  });
});

describe('SimBridge 春分集市', () => {
  it('非节日或不在时段内开不了集市', () => {
    const bridge = makeBridge();
    expect(bridge.startMarket().ok).toBe(false);
    bridge.state.day = 7;
    bridge.state.minutes = 8 * 60;
    expect(bridge.startMarket().ok).toBe(false);
    bridge.state.minutes = FESTIVAL.endMinutes;
    expect(bridge.startMarket().ok).toBe(false);
  });

  it('跑完订单给金币与全体好感', () => {
    const bridge = makeBridge();
    bridge.state.day = 7;
    bridge.state.minutes = FESTIVAL.startMinutes;
    expect(bridge.startMarket().ok).toBe(true);
    expect(bridge.market).not.toBeNull();
    expect(bridge.marketProgress()).toBe(0);
    expect(bridge.marketOrder()).not.toBeNull();

    const goldBefore = bridge.state.gold;
    for (let i = 0; i < 5; i += 1) {
      const order = bridge.marketOrder();
      expect(order).not.toBeNull();
      const result = bridge.marketDeliver(order!.stall);
      expect(result.ok).toBe(true);
    }
    expect(bridge.market).toBeNull();
    expect(bridge.state.gold).toBe(
      goldBefore + 5 * FESTIVAL.goldPerOrder + FESTIVAL.allOrdersBonus,
    );
    expect(bridge.festivalDoneToday()).toBe(true);
    for (const npc of Object.values(bridge.state.npcs)) {
      expect(npc.hearts).toBe(FESTIVAL.heartsReward);
    }
    expect(bridge.clockPaused()).toBe(false);
    expect(bridge.startMarket().ok).toBe(false);
  });

  it('交错的摊位拒绝，计时归零也结算', () => {
    const bridge = makeBridge();
    bridge.state.day = 7;
    bridge.state.minutes = FESTIVAL.startMinutes;
    bridge.startMarket();
    const order = bridge.marketOrder()!;
    const wrong = (['parsnip', 'potato', 'strawberry', 'blueberry', 'corn', 'pumpkin'] as const).find(
      (crop) => crop !== order.stall,
    )!;
    expect(bridge.marketDeliver(wrong).ok).toBe(false);
    expect(bridge.marketDeliver(order.stall).ok).toBe(true);
    expect(bridge.marketTick(1000)).toBeNull();
    const settled = bridge.marketTick(FESTIVAL.durationMs);
    expect(settled?.ok).toBe(true);
    expect(bridge.market).toBeNull();
    expect(bridge.festivalDoneToday()).toBe(true);
    expect(bridge.marketDeliver('parsnip').ok).toBe(false);
  });
});

describe('SimBridge 经济 v1', () => {
  it('好感折扣降低种子价', () => {
    const bridge = makeBridge();
    bridge.state.minutes = 10 * 60;
    bridge.state.gold = 500;
    expect(bridge.buySeed('parsnip').ok).toBe(true);
    expect(bridge.state.gold).toBe(500 - CROPS.parsnip.seedPrice);

    bridge.state.npcs.zhoutang = {
      id: 'zhoutang',
      x: 0,
      y: 0,
      facing: 'down',
      hearts: 6,
    };
    const before = bridge.state.gold;
    const result = bridge.buySeed('parsnip');
    expect(result.ok).toBe(true);
    expect(bridge.state.gold).toBe(before - Math.floor(CROPS.parsnip.seedPrice * 0.9));
    expect(result.message).toContain('好感折扣');
  });

  it('告示板每天有两条委托，第二条可接可交', () => {
    const bridge = makeBridge();
    const slots = bridge.boardSlots();
    expect(slots.length).toBe(2);
    expect(slots[0]).toBe('board_1');
    const dailyId = slots[1];
    expect(bridge.boardQuestInfo(dailyId).status).toBe('none');
    expect(bridge.acceptBoardQuest(dailyId).ok).toBe(true);
    expect(bridge.acceptBoardQuest(dailyId).ok).toBe(false);
    const info = bridge.boardQuestInfo(dailyId);
    bridge.addItem(info.item, info.count);
    const gold = bridge.state.gold;
    expect(bridge.turnInBoardQuest(dailyId).ok).toBe(true);
    expect(bridge.state.gold).toBe(gold + info.rewardGold);
    expect(bridge.boardQuestInfo(dailyId).status).toBe('done');
  });
});

describe('SimBridge 多存档槽', () => {
  it('切槽会保存当前进度并读取另一槽', () => {
    const storage = memoryStorage();
    const bridge = makeBridge(42, storage);
    bridge.state.gold = 321;
    bridge.save();

    const switched = bridge.switchSlot(1);
    expect(switched.ok).toBe(true);
    expect(bridge.slot).toBe(1);
    expect(bridge.state.gold).toBe(500);
    expect(bridge.state.day).toBe(1);
    bridge.state.gold = 777;
    bridge.save();

    expect(bridge.switchSlot(1).ok).toBe(false);
    expect(bridge.switchSlot(5).ok).toBe(false);
    const back = bridge.switchSlot(0);
    expect(back.ok).toBe(true);
    expect(bridge.state.gold).toBe(321);

    const loaded = SimBridge.loadOrDefault(storage, () => 1, {});
    expect(loaded.slot).toBe(0);
    expect(loaded.state.gold).toBe(321);
  });

  it('summary 反映每个槽的进度', () => {
    const storage = memoryStorage();
    const bridge = makeBridge(42, storage);
    bridge.state.gold = 123;
    bridge.save();
    const summaries = SimBridge.slotSummaries(storage);
    expect(summaries).toHaveLength(3);
    expect(summaries[0].gold).toBe(123);
    expect(summaries[1].day).toBeNull();
    expect(bridge.slotSummaryAt(2).day).toBeNull();
    expect(SimBridge.slotSummaries(null)).toHaveLength(3);
  });
});
