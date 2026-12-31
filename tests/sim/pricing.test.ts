import { describe, expect, it } from 'vitest';
import { CROPS, PRICE_SWING, SHOP_DISCOUNT_10, SHOP_DISCOUNT_5 } from '../../src/sim/constants';
import {
  SHOP_KEEPER_ID,
  discountRate,
  isCropId,
  priceModifier,
  seedPriceFor,
  sellPriceFor,
  shopDiscount,
  yearPriceBias,
} from '../../src/sim/pricing';
import { createNewSave } from '../../src/sim/save';

describe('priceModifier', () => {
  it('stays within ±20% around the base price', () => {
    for (let day = 1; day <= 40; day += 1) {
      for (const crop of ['parsnip', 'potato', 'pumpkin']) {
        const mod = priceModifier(42, day, crop);
        expect(mod).toBeGreaterThanOrEqual(1 - PRICE_SWING);
        expect(mod).toBeLessThanOrEqual(1 + PRICE_SWING);
      }
    }
  });

  it('is deterministic and varies across days and seeds', () => {
    expect(priceModifier(42, 1, 'parsnip')).toBe(priceModifier(42, 1, 'parsnip'));
    const acrossDays = new Set(
      Array.from({ length: 14 }, (_, i) => priceModifier(42, i + 1, 'parsnip')),
    );
    expect(acrossDays.size).toBeGreaterThan(1);
    expect(priceModifier(1, 1, 'parsnip')).not.toBe(priceModifier(2, 1, 'parsnip'));
  });
});

describe('sellPriceFor', () => {
  it('fluctuates the crop sell price but rejects non-crops', () => {
    const state = createNewSave(42, 1);
    const price = sellPriceFor(state, 'parsnip') as number;
    expect(price).toBe(
      Math.round(CROPS.parsnip.price * priceModifier(42, 1, 'parsnip') * yearPriceBias(42, 'parsnip')),
    );
    expect(yearPriceBias(42, 'parsnip')).toBeGreaterThanOrEqual(0.8);
    expect(yearPriceBias(42, 'parsnip')).toBeLessThanOrEqual(1.2);
    expect(price).toBeGreaterThanOrEqual(13);
    expect(price).toBeLessThanOrEqual(29);
    expect(sellPriceFor(state, 'parsnip_seed')).toBeNull();
    expect(sellPriceFor(state, 'uranium')).toBeNull();
    expect(isCropId('parsnip')).toBe(true);
    expect(isCropId('toString')).toBe(false);
  });

  it('never drops below one gold', () => {
    const state = createNewSave(0, 1);
    state.day = 1;
    expect(sellPriceFor(state, 'blueberry')).toBeGreaterThanOrEqual(1);
  });
});

describe('hearts discount', () => {
  it('maps hearts to 0 / 5% / 10%', () => {
    expect(discountRate(0)).toBe(0);
    expect(discountRate(1)).toBe(0);
    expect(discountRate(2)).toBe(SHOP_DISCOUNT_5);
    expect(discountRate(5)).toBe(SHOP_DISCOUNT_5);
    expect(discountRate(6)).toBe(SHOP_DISCOUNT_10);
    expect(discountRate(10)).toBe(SHOP_DISCOUNT_10);
  });

  it('applies the shop keeper hearts to seed prices', () => {
    const state = createNewSave(42, 1);
    expect(shopDiscount(state)).toBe(0);
    expect(seedPriceFor(state, 'parsnip')).toBe(8);

    state.npcs[SHOP_KEEPER_ID] = { id: SHOP_KEEPER_ID, x: 0, y: 0, facing: 'down', hearts: 2 };
    expect(shopDiscount(state)).toBe(0.05);
    expect(seedPriceFor(state, 'parsnip')).toBe(7);
    expect(seedPriceFor(state, 'potato')).toBe(19);

    state.npcs[SHOP_KEEPER_ID].hearts = 6;
    expect(seedPriceFor(state, 'parsnip')).toBe(7);
    expect(seedPriceFor(state, 'pumpkin')).toBe(54);
  });
});
