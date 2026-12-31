import { describe, expect, it } from 'vitest';
import { CROPS, DAY_END_MINUTES, ENERGY_COST, GIFT, MAX_ENERGY } from '../../src/sim/constants';
import { SAVE_KEY, SimBridge, stageFor, tutorialStepOf, type StorageLike } from '../../src/ui/simBridge';
import { sellPriceFor } from '../../src/sim/pricing';
import { weatherForDay } from '../../src/sim/weather';

function makeBridge(seed = 42): SimBridge {
  return SimBridge.createNew(() => 1_700_000_000_000, { seed, start: { x: 8, y: 52 } });
}

function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

const SOIL = 'soil';

describe('SimBridge 时间与睡觉', () => {
  it('tick 按 8 分钟/天推进分钟', () => {
    const bridge = makeBridge();
    const before = bridge.state.minutes;
    bridge.tick(1000);
    expect(bridge.state.minutes).toBeCloseTo(before + 2.25, 5);
  });

  it('过了 24:00 强制昏倒并扣金币', () => {
    const bridge = makeBridge();
    bridge.state.minutes = DAY_END_MINUTES - 1;
    const goldBefore = bridge.state.gold;
    const result = bridge.tick(10_000);
    expect(result.dayRolled).toBe(true);
    expect(bridge.state.day).toBe(2);
    expect(bridge.state.minutes).toBe(360);
    expect(bridge.state.gold).toBe(goldBefore - 10);
  });

  it('sleep 推进天数、清空浇水、恢复体力', () => {
    const bridge = makeBridge();
    bridge.state.energy = 10;
    const report = bridge.sleep();
    expect(report.day).toBe(2);
    expect(bridge.state.day).toBe(2);
    expect(bridge.state.minutes).toBe(360);
    expect(bridge.state.energy).toBe(MAX_ENERGY);
  });
});

describe('SimBridge 耕种循环', () => {
  it('锄地 → 播种 → 浇水 → 成熟 → 收获', () => {
    const bridge = makeBridge();
    expect(bridge.till(14, 47, SOIL).ok).toBe(true);
    expect(bridge.state.energy).toBe(MAX_ENERGY - 2);
    expect(bridge.getTile(14, 47).tilled).toBe(true);
    expect(bridge.till(14, 47, SOIL).ok).toBe(false);

    expect(bridge.plant(14, 47).ok).toBe(true);
    expect(bridge.countItem('parsnip_seed')).toBe(5);
    expect(bridge.getTile(14, 47).crop?.crop).toBe('parsnip');

    for (let day = 0; day < CROPS.parsnip.days; day += 1) {
      const tile = bridge.getTile(14, 47);
      if (!tile.watered) {
        const water = bridge.waterIfPossible(14, 47);
        expect(water?.ok).toBe(true);
      }
      expect(bridge.waterIfPossible(14, 47)).toBeNull();
      bridge.sleep();
    }
    const tile = bridge.getTile(14, 47);
    expect(tile.crop?.stage).toBe(4);
    expect(bridge.harvest(14, 47).ok).toBe(true);
    expect(bridge.countItem('parsnip')).toBe(CROPS.parsnip.yield);
    expect(bridge.getTile(14, 47).crop).toBeUndefined();
  });

  it('未成熟不能收获，非耕地不能锄', () => {
    const bridge = makeBridge();
    expect(bridge.till(5, 5, 'grass').ok).toBe(false);
    bridge.till(14, 47, SOIL);
    bridge.plant(14, 47);
    expect(bridge.harvest(14, 47).ok).toBe(false);
  });

  it('体力不足时拒绝锄地', () => {
    const bridge = makeBridge();
    bridge.state.energy = 1;
    expect(bridge.till(14, 47, SOIL).ok).toBe(false);
    expect(bridge.state.energy).toBe(1);
  });

  it('spaceAction 按上下文分派 锄地/播种/收获', () => {
    const bridge = makeBridge();
    expect(bridge.spaceAction(14, 47, SOIL).message).toBe('锄好了地');
    expect(bridge.spaceAction(14, 47, SOIL).message).toContain('种下了');
    expect(bridge.spaceAction(14, 47, SOIL).ok).toBe(false);
  });

  it('stageFor 按成熟天数给 4 档', () => {
    expect(stageFor('parsnip', 0)).toBe(0);
    expect(stageFor('parsnip', 1)).toBe(1);
    expect(stageFor('parsnip', 2)).toBe(2);
    expect(stageFor('parsnip', 3)).toBe(4);
  });
});

describe('SimBridge 种子与经济', () => {
  it('1/2 切换种子并在缺货时失败', () => {
    const bridge = makeBridge();
    bridge.state.minutes = 10 * 60;
    expect(bridge.selectSeedSlot(0).ok).toBe(true);
    expect(bridge.selectedSeed).toBe('parsnip');
    expect(bridge.selectSeedSlot(1).ok).toBe(false);
    expect(bridge.buySeed('potato').ok).toBe(true);
    expect(bridge.selectSeedSlot(1).ok).toBe(true);
    expect(bridge.selectedSeed).toBe('potato');
  });

  it('买种子扣金币，钱不够失败', () => {
    const bridge = makeBridge();
    bridge.state.minutes = 10 * 60;
    const gold = bridge.state.gold;
    expect(bridge.buySeed('parsnip').ok).toBe(true);
    expect(bridge.state.gold).toBe(gold - CROPS.parsnip.seedPrice);
    expect(bridge.countItem('parsnip_seed')).toBe(7);
    bridge.state.gold = 0;
    expect(bridge.buySeed('parsnip').ok).toBe(false);
  });

  it('出货箱次日 06:00 结算', () => {
    const bridge = makeBridge();
    bridge.addItem('parsnip', 3);
    const unit = sellPriceFor(bridge.state, 'parsnip') as number;
    const result = bridge.shipAll();
    expect(result.ok).toBe(true);
    expect(result.message).toContain(String(unit * 3));
    expect(bridge.countItem('parsnip')).toBe(0);
    const goldBefore = bridge.state.gold;
    const report = bridge.sleep();
    expect(report.payout).toBe(3 * unit);
    expect(bridge.state.gold).toBe(goldBefore + 3 * unit);
  });

  it('出货箱没作物时失败', () => {
    const bridge = makeBridge();
    expect(bridge.shipAll().ok).toBe(false);
  });

  it('告示板委托只能接一次', () => {
    const bridge = makeBridge();
    expect(bridge.acceptBoardQuest('board_1').ok).toBe(true);
    expect(bridge.acceptBoardQuest('board_1').ok).toBe(false);
  });
});

describe('SimBridge 新手引导', () => {
  it('按 WASD → 锄地 → 切换种子 → 播种 → 浇水 逐级推进', () => {
    const bridge = makeBridge();
    expect(tutorialStepOf(bridge.state)?.step).toBe(0);
    bridge.markMoved();
    expect(bridge.tutorial()?.step).toBe(1);
    bridge.till(14, 47, SOIL);
    expect(bridge.tutorial()?.step).toBe(2);
    expect(bridge.tutorial()?.hint).toContain('1 / 2');
    bridge.selectSeedSlot(0);
    expect(bridge.tutorial()?.step).toBe(3);
    bridge.plant(14, 47);
    expect(bridge.tutorial()?.step).toBe(4);
    bridge.water(14, 47);
    expect(bridge.tutorial()).toBeNull();
  });
});

describe('SimBridge 存档', () => {
  it('save 后可 loadOrDefault 恢复', () => {
    const now = () => 1_700_000_000_000;
    const storage = memoryStorage();
    const bridge = SimBridge.createNew(now, { seed: 7, start: { x: 8, y: 52 }, storage });
    bridge.till(14, 47, SOIL);
    bridge.state.minutes = 10 * 60;
    bridge.buySeed('parsnip');
    bridge.save();
    expect(storage.data.has(SAVE_KEY)).toBe(true);

    const loaded = SimBridge.loadOrDefault(storage, now, { start: { x: 8, y: 52 } });
    expect(loaded.state.day).toBe(bridge.state.day);
    expect(loaded.state.gold).toBe(bridge.state.gold);
    expect(loaded.getTile(14, 47).tilled).toBe(true);
    expect(loaded.countItem('parsnip_seed')).toBe(7);
  });

  it('损坏存档回退到新档', () => {
    const now = () => 1_700_000_000_000;
    const storage = memoryStorage();
    storage.setItem(SAVE_KEY, '{not json');
    const bridge = SimBridge.loadOrDefault(storage, now, { start: { x: 8, y: 52 }, seed: 3 });
    expect(bridge.state.day).toBe(1);
    expect(bridge.state.gold).toBe(500);
  });
});

describe('SimBridge 营业时间', () => {
  it('种子店 09:00–17:00 之外买不了', () => {
    const bridge = makeBridge();
    bridge.state.minutes = 8 * 60;
    const closed = bridge.buySeed('parsnip');
    expect(closed.ok).toBe(false);
    expect(closed.message).toContain('09:00');
    bridge.state.minutes = 17 * 60;
    expect(bridge.buySeed('parsnip').ok).toBe(false);
    bridge.state.minutes = 16 * 60 + 59;
    expect(bridge.buySeed('parsnip').ok).toBe(true);
  });

  it('出货箱 20:00 后封箱', () => {
    const bridge = makeBridge();
    bridge.addItem('parsnip', 1);
    bridge.state.minutes = 20 * 60;
    const result = bridge.shipAll();
    expect(result.ok).toBe(false);
    expect(result.message).toContain('20:00');
    expect(bridge.countItem('parsnip')).toBe(1);
  });
});

describe('SimBridge 采集', () => {
  it('砍树掉木头、清石掉石头、空格拾取', () => {
    const bridge = makeBridge();
    const energy = bridge.state.energy;
    const chopped = bridge.spaceAction(20, 20, 'tree');
    expect(chopped.ok).toBe(true);
    expect(bridge.state.energy).toBe(energy - ENERGY_COST.chop);
    expect(bridge.cleared(20, 20)).toBe(true);
    expect(bridge.dropsAt(20, 20)[0]?.item).toBe('wood');
    expect(bridge.spaceAction(20, 20, 'grass').ok).toBe(true);
    expect(bridge.countItem('wood')).toBe(2);
    expect(bridge.dropsAt(20, 20)).toEqual([]);

    const cleared = bridge.clearStone(21, 20, 'stone');
    expect(cleared.ok).toBe(true);
    expect(bridge.pickup(21, 20).ok).toBe(true);
    expect(bridge.countItem('stone')).toBe(1);
    expect(bridge.pickup(21, 20).ok).toBe(false);
  });

  it('体力不足无法砍树', () => {
    const bridge = makeBridge();
    bridge.state.energy = 1;
    expect(bridge.chop(20, 20, 'tree').ok).toBe(false);
    expect(bridge.cleared(20, 20)).toBe(false);
  });
});

describe('SimBridge 送礼与委托', () => {
  it('送礼扣物品并加好感，每天只能送一次', () => {
    const bridge = makeBridge();
    bridge.addItem('parsnip', 1);
    const result = bridge.giveGift('alan', 'parsnip');
    expect(result.ok).toBe(true);
    expect(bridge.countItem('parsnip')).toBe(0);
    expect(bridge.state.npcs.alan?.hearts).toBe(GIFT.correctDelta);
    bridge.addItem('parsnip', 1);
    expect(bridge.giveGift('alan', 'parsnip').ok).toBe(false);
    expect(bridge.giveGiftFromDialog('alan').ok).toBe(false);
  });

  it('委托接取后交付，扣作物、给金币与好感', () => {
    const bridge = makeBridge();
    expect(bridge.acceptBoardQuest('board_1').ok).toBe(true);
    expect(bridge.turnInBoardQuest('board_1').ok).toBe(false);
    bridge.addItem('parsnip', 2);
    expect(bridge.boardQuestInfo().canTurnIn).toBe(true);
    const gold = bridge.state.gold;
    const result = bridge.turnInFromGiver('laomai');
    expect(result.ok).toBe(true);
    expect(bridge.countItem('parsnip')).toBe(0);
    expect(bridge.state.gold).toBe(gold + 80);
    expect(bridge.state.npcs.laomai?.hearts).toBe(1);
    expect(bridge.boardQuestInfo().status).toBe('done');
    expect(bridge.turnInBoardQuest('board_1').ok).toBe(false);
  });
});
