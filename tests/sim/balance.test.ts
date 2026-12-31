// 28 天 / 56 天平衡模拟（设计文档 §2.3 经济数值表、§2.2 好感口径、§2.4 节奏）。
// 用确定性内核跑一个「每天满勤劳作 + 每天送礼」的玩家，断言曲线落在文档目标内。

import { describe, expect, it } from 'vitest';
import { npcs } from '../../src/data';
import {
  CROPS,
  DAY_START_MINUTES,
  GIFT,
  HEART_UNLOCKS,
  MAX_HEART,
  STARTING_GOLD,
} from '../../src/sim/constants';
import { buySeed, shipItem } from '../../src/sim/economy';
import { harvest, plant, till, water } from '../../src/sim/farming';
import { createSim } from '../../src/sim/index';
import { sellPriceFor, yearPriceBias } from '../../src/sim/pricing';
import { createNewSave } from '../../src/sim/save';
import {
  createSocialState,
  giveGift,
  type SocialState,
  type Tastes,
} from '../../src/sim/npc';
import { tastesForCrop, type TraitNpcRef } from '../../src/sim/traits';
import { weatherOf } from '../../src/sim/weather';
import type { CropId, GameState } from '../../src/sim/state';

const TIMESTAMP = 1_700_000_000_000;
const PLOT_COUNT = 12;
const PLOTS = Array.from({ length: PLOT_COUNT }, (_, index) => 100 + index);

interface SeasonRun {
  goldByDay: number[];
  giftHeartsByDay: number[];
  firstShipPayout: number;
  parsnipPrices: number[];
}

function tastesOf(seed: number, npcId: string): Tastes {
  const def = npcs.find((npc) => npc.id === npcId);
  if (!def) throw new Error(`missing npc ${npcId}`);
  return tastesForCrop(seed, def as unknown as TraitNpcRef, def.tastes);
}

/** 模拟一个满勤劳作的玩家：12 块地种防风草、每天浇水、出货、给阿岚送礼。 */
function runSeason(seed: number, days: number, plots = PLOTS): SeasonRun {
  const state: GameState = createNewSave(seed, TIMESTAMP);
  const sim = createSim(state);
  const social: SocialState = createSocialState(0);
  const tastes = tastesOf(seed, 'alan');
  const giftItem = tastes.loves[0] as CropId;
  const goldByDay: number[] = [];
  const giftHeartsByDay: number[] = [];
  const parsnipPrices: number[] = [];
  let firstShipPayout = 0;

  for (let day = 1; day <= days; day += 1) {
    // 早上收菜
    for (const index of plots) {
      const tile = state.tiles[index];
      if (!tile?.crop) continue;
      if (tile.crop.stage === 4) harvest(state, index);
    }
    parsnipPrices.push(sellPriceFor(state, 'parsnip') ?? 0);

    // 补种：先锄地，再按空位买种子
    const empty = plots.filter((index) => {
      const tile = state.tiles[index];
      return !tile?.crop;
    });
    for (const index of empty) {
      const tile = state.tiles[index];
      if (!tile?.tilled) till(state, index);
    }
    state.minutes = 10 * 60;
    const seedCount = empty.filter((index) => state.tiles[index]?.tilled).length;
    if (seedCount > 0) buySeed(state, 'parsnip', seedCount);
    for (const index of empty) {
      if (state.tiles[index]?.tilled) plant(state, index, 'parsnip');
    }

    // 浇水（雨天自动浇过的跳过）
    for (const index of plots) {
      const tile = state.tiles[index];
      if (!tile?.crop) continue;
      if (tile.watered) continue;
      water(state, index);
    }

    // 给阿岚送最喜欢的作物：先攒够 1 个再送
    const giftStack = state.inventory.find((stack) => stack.item === giftItem);
    if (giftStack && giftStack.count >= 1) {
      const before = social.hearts;
      const result = giveGift(social, giftItem, state.day, tastes);
      if (result.ok) {
        const stack = state.inventory.find((item) => item.item === giftItem);
        if (stack) stack.count -= 1;
        expect(social.hearts).toBeGreaterThanOrEqual(before);
      }
    }

    // 出货：留 1 个防风草当明天的礼物，其余全部放出货箱
    state.minutes = 19 * 60;
    for (const stack of [...state.inventory]) {
      if (stack.item !== 'parsnip' || stack.count <= 0) continue;
      const keep = state.day < days ? 3 : 0;
      const amount = Math.max(0, stack.count - keep);
      if (amount > 0) shipItem(state, 'parsnip', amount);
    }
    const report = sim.sleep();
    if (day === 4) firstShipPayout = report.shippedGold;
    goldByDay.push(Math.round(state.gold));
    giftHeartsByDay.push(social.hearts);
    expect(weatherOf(state)).toMatch(/sunny|rainy/);
  }

  return { goldByDay, giftHeartsByDay, firstShipPayout, parsnipPrices };
}

describe('28 天平衡模拟：经济曲线', () => {
  it('单据价格齐落在文档口径内（基准价 ±20% 日波动 × ±20% 年度价差）', () => {
    for (const seed of [1, 42, 2024, 999]) {
      const bias = yearPriceBias(seed, 'parsnip');
      expect(bias).toBeGreaterThanOrEqual(0.8);
      expect(bias).toBeLessThanOrEqual(1.2);
      const run = runSeason(seed, 5);
      for (const price of run.parsnipPrices) {
        expect(price).toBeGreaterThanOrEqual(Math.floor(CROPS.parsnip.price * 0.8 * bias) - 1);
        expect(price).toBeLessThanOrEqual(Math.ceil(CROPS.parsnip.price * 1.2 * bias) + 1);
      }
    }
  });

  it('首季（28 天）12 块防风草累计收入量级合理，金币全程为正', () => {
    for (const seed of [1, 42, 2024]) {
      const run = runSeason(seed, 28);
      const income = run.goldByDay[27]! - STARTING_GOLD;
      // 文档口径：防风草净利 12 金/株，12 格日均 4 金/格 → 首季约 1300 毛净利。
      // 每天送出一份礼物（≈24 株）并叠加 ±20% 日价采样，收入落在这个量级即合理。
      expect(income).toBeGreaterThanOrEqual(250);
      expect(income).toBeLessThanOrEqual(4000);
      expect(Math.min(...run.goldByDay)).toBeGreaterThan(0);
    }
  });

  it('24 块地（6×4 农场）满种首季收入进入千元量级', () => {
    const plots = Array.from({ length: 24 }, (_, index) => 200 + index);
    for (const seed of [1, 42, 2024]) {
      const run = runSeason(seed, 28, plots);
      const income = run.goldByDay[27]! - STARTING_GOLD;
      expect(income).toBeGreaterThanOrEqual(600);
      expect(income).toBeLessThanOrEqual(6000);
    }
  });

  it('第 1 天 3 株防风草次日到账，量级与 60 金币锚点一致', () => {
    const seed = 42;
    const state = createNewSave(seed, TIMESTAMP);
    const sim = createSim(state);
    state.minutes = 9 * 60;
    for (const index of [0, 1, 2]) {
      expect(till(state, index)).toBe(true);
      expect(plant(state, index, 'parsnip')).toBe(true);
      expect(water(state, index)).toBe(true);
    }
    for (let i = 0; i < 3; i += 1) {
      for (const index of [0, 1, 2]) state.tiles[index]!.watered = true;
      sim.sleep();
    }
    for (const index of [0, 1, 2]) state.tiles[index]!.crop = undefined;
    state.inventory.push({ item: 'parsnip', count: 3 });
    state.minutes = 10 * 60;
    const unit = sellPriceFor(state, 'parsnip') as number;
    expect(shipItem(state, 'parsnip', 3)).toBe(true);
    const payout = sim.sleep().shippedGold;
    expect(payout).toBe(unit * 3);
    expect(payout).toBeGreaterThanOrEqual(13 * 3);
    expect(payout).toBeLessThanOrEqual(29 * 3);
  });
});

describe('28 天平衡模拟：好感曲线', () => {
  it('正确礼物前 3 次 +2 心，第 4 次起边际递减到 +0.5', () => {
    const social = createSocialState(0);
    const tastes = { loves: ['parsnip'], likes: [], dislikes: [] };
    const deltas: number[] = [];
    for (let day = 1; day <= 6; day += 1) {
      deltas.push(giveGift(social, 'parsnip', day, tastes).delta);
    }
    expect(deltas).toEqual([
      GIFT.correctDelta,
      GIFT.correctDelta,
      GIFT.correctDelta,
      GIFT.repeatDelta,
      GIFT.repeatDelta,
      GIFT.repeatDelta,
    ]);
    expect(social.hearts).toBe(6 + 3 * GIFT.repeatDelta);
  });

  it('首季第 7 天春分集市前好感 6 心已解锁，但 8 心节日邀请仍不可达（需下一季）', () => {
    const run = runSeason(42, 35);
    const day7 = run.giftHeartsByDay[6]!;
    const day28 = run.giftHeartsByDay[27]!;
    const day35 = run.giftHeartsByDay[34]!;
    expect(day7).toBeGreaterThanOrEqual(HEART_UNLOCKS.discount10);
    expect(day7).toBeLessThan(HEART_UNLOCKS.festivalInvite);
    expect(day28).toBe(MAX_HEART);
    expect(day35).toBeGreaterThanOrEqual(HEART_UNLOCKS.festivalInvite);
  });

  it('第 1–3 天还没有可送的作物，好感保持 0；第 4 天首次收获后才开始涨心', () => {
    const run = runSeason(42, 7);
    expect(run.giftHeartsByDay.slice(0, 3)).toEqual([0, 0, 0]);
    expect(run.giftHeartsByDay[3]).toBe(GIFT.correctDelta);
  });

  it('多个种子下首季曲线一致（不依赖年度价差运气）', () => {
    for (const seed of [3, 42, 2024, 7777]) {
      const run = runSeason(seed, 28);
      expect(run.giftHeartsByDay[27]).toBe(MAX_HEART);
      expect(run.giftHeartsByDay[6]).toBeLessThan(HEART_UNLOCKS.festivalInvite);
      expect(run.goldByDay[27]! - STARTING_GOLD).toBeGreaterThanOrEqual(250);
    }
  });

  it('白天 06:00 起步、雨天自动浇水不消耗玩家浇水次数', () => {
    const state = createNewSave(42, TIMESTAMP);
    expect(state.minutes).toBe(DAY_START_MINUTES);
    const sim = createSim(state);
    let rainyDay = 2;
    while (weatherOf(state) !== 'rainy') {
      sim.sleep();
      rainyDay += 1;
      if (rainyDay > 60) throw new Error('no rainy day found');
    }
    expect(till(state, 0)).toBe(true);
    expect(plant(state, 0, 'parsnip')).toBe(true);
    const before = state.energy;
    sim.sleep();
    expect(state.tiles[0]!.watered).toBe(true);
    expect(state.energy).toBeGreaterThanOrEqual(before - 4);
  });
});
