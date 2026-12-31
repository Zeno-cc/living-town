// 商店营业时间、出货箱与报价（设计文档 §2.2、§2.3）。

import { CROPS, SHIP_BOX, SHOP } from './constants';
import { addItem, removeItem } from './inventory';
import { seedPriceFor, sellPriceFor } from './pricing';
import type { CropId, GameState, ItemStack } from './state';

export const SHIP_FLAG_PREFIX = 'ship:';

export interface ShipSettlement {
  items: ItemStack[];
  gold: number;
}

export function isShopOpen(minutes: number): boolean {
  return minutes >= SHOP.openMinutes && minutes < SHOP.closeMinutes;
}

export function isShipBoxOpen(minutes: number): boolean {
  return minutes >= 0 && minutes < SHIP_BOX.deadlineMinutes;
}

/** 基准价（不含当日波动与好感折扣）。 */
export function quotePrice(item: string): number | null {
  if (Object.prototype.hasOwnProperty.call(CROPS, item)) {
    return CROPS[item as CropId].price;
  }
  if (item.endsWith('_seed')) {
    const base = item.slice(0, -'_seed'.length);
    if (Object.prototype.hasOwnProperty.call(CROPS, base)) {
      return CROPS[base as CropId].seedPrice;
    }
  }
  return null;
}

export function shipItem(state: GameState, item: string, count: number): boolean {
  if (!Number.isInteger(count) || count < 1) return false;
  if (!isShipBoxOpen(state.minutes)) return false;
  if (sellPriceFor(state, item) === null || item.endsWith('_seed')) return false;
  const removed = removeItem(state, item, count);
  if (removed < count) {
    if (removed > 0) addItem(state, item, removed);
    return false;
  }
  const key = `${SHIP_FLAG_PREFIX}${item}`;
  state.flags[key] = (state.flags[key] ?? 0) + count;
  return true;
}

export function shipBoxPreview(state: GameState): ShipSettlement {
  const items: ItemStack[] = [];
  let gold = 0;
  const keys = Object.keys(state.flags)
    .filter((key) => key.startsWith(SHIP_FLAG_PREFIX))
    .sort();
  for (const key of keys) {
    const item = key.slice(SHIP_FLAG_PREFIX.length);
    const count = state.flags[key];
    if (count <= 0) continue;
    const price = sellPriceFor(state, item);
    if (price === null || item.endsWith('_seed')) continue;
    items.push({ item, count });
    gold += price * count;
  }
  return { items, gold };
}

export function settleShipBox(state: GameState): ShipSettlement {
  const settlement = shipBoxPreview(state);
  for (const key of Object.keys(state.flags)) {
    if (key.startsWith(SHIP_FLAG_PREFIX)) delete state.flags[key];
  }
  state.gold += settlement.gold;
  return settlement;
}

export function buySeed(state: GameState, cropId: CropId, quantity: number): number | null {
  if (!Number.isInteger(quantity) || quantity < 1) return null;
  if (!isShopOpen(state.minutes)) return null;
  const def = CROPS[cropId];
  if (!def) return null;
  const cost = seedPriceFor(state, cropId) * quantity;
  if (state.gold < cost) return null;
  const seed = `${cropId}_seed`;
  const leftover = addItem(state, seed, quantity);
  if (leftover > 0) {
    removeItem(state, seed, quantity - leftover);
    return null;
  }
  state.gold -= cost;
  return cost;
}
