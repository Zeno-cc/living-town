// 价格波动与好感折扣（设计文档 §2.3、§8 v1 经济）。
// 卖出价按种子 + 日期 ±20% 波动；买种子价按店主好感打折。

import {
  CROPS,
  HEART_UNLOCKS,
  PRICE_SWING,
  SHOP_DISCOUNT_10,
  SHOP_DISCOUNT_5,
} from './constants';
import { createRng, deriveSeed } from './rng';
import { priceBiasFor, shopTraitFactor, type TraitNpcRef } from './traits';
import type { CropId, GameState } from './state';

export const SHOP_KEEPER_ID = 'zhoutang';

export function isCropId(value: string): value is CropId {
  return Object.prototype.hasOwnProperty.call(CROPS, value);
}

/** 0.8..1.2，按 seed + 作物 + 日期确定。 */
export function priceModifier(seed: number, day: number, crop: string): number {
  const roll = createRng(deriveSeed(seed, `price:${crop}:${day}`), 'price').next();
  return 1 - PRICE_SWING + roll * PRICE_SWING * 2;
}

/** M09：年历给每种作物的年度价差（±20%）。 */
export function yearPriceBias(seed: number, crop: CropId): number {
  return priceBiasFor(seed)[crop];
}

export function sellPriceFor(state: GameState, item: string): number | null {
  if (!isCropId(item)) return null;
  const base = CROPS[item].price;
  const year = yearPriceBias(state.seed, item);
  return Math.max(1, Math.round(base * priceModifier(state.seed, state.day, item) * year));
}

export function discountRate(hearts: number): number {
  if (hearts >= HEART_UNLOCKS.discount10) return SHOP_DISCOUNT_10;
  if (hearts >= HEART_UNLOCKS.discount5) return SHOP_DISCOUNT_5;
  return 0;
}

export function shopDiscount(state: GameState): number {
  return discountRate(state.npcs[SHOP_KEEPER_ID]?.hearts ?? 0);
}

export function seedPriceFor(
  state: GameState,
  crop: CropId,
  keeper?: TraitNpcRef,
): number {
  const base = CROPS[crop].seedPrice;
  const trait = keeper ? shopTraitFactor(state.seed, keeper) : 1;
  return Math.max(1, Math.floor(base * (1 - shopDiscount(state)) * trait));
}
