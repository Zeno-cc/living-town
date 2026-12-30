// 背包含量、堆叠、增删与溢出（设计文档 §2.3、§2.5）。

import { BACKPACK } from './constants';
import type { GameState, ItemStack } from './state';

export const STACK_LIMIT = 99;
export const BACKPACK_CAPACITY_FLAG = 'backpack:capacity';

function assertCount(count: number): void {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError(`invalid item count: ${count}`);
  }
}

export function capacityOf(state: GameState): number {
  const stored = state.flags[BACKPACK_CAPACITY_FLAG];
  if (stored === undefined) return BACKPACK.start;
  return Math.max(BACKPACK.start, Math.min(BACKPACK.expanded, Math.floor(stored)));
}

export function usedSlots(state: GameState): number {
  return state.inventory.filter((stack) => stack.count > 0).length;
}

export function countItem(state: GameState, item: string): number {
  let total = 0;
  for (const stack of state.inventory) {
    if (stack.item === item) total += stack.count;
  }
  return total;
}

export function hasItem(state: GameState, item: string, count = 1): boolean {
  assertCount(count);
  return countItem(state, item) >= count;
}

function freeRoomInStacks(state: GameState, item: string): number {
  let room = 0;
  for (const stack of state.inventory) {
    if (stack.item === item && stack.count < STACK_LIMIT) {
      room += STACK_LIMIT - stack.count;
    }
  }
  return room;
}

export function canAdd(state: GameState, item: string, count: number): boolean {
  assertCount(count);
  if (count === 0) return true;
  const freeSlots = capacityOf(state) - usedSlots(state);
  return freeRoomInStacks(state, item) + freeSlots * STACK_LIMIT >= count;
}

export function addItem(state: GameState, item: string, count: number): number {
  assertCount(count);
  if (count === 0) return 0;
  let remaining = count;
  for (const stack of state.inventory) {
    if (remaining === 0) break;
    if (stack.item !== item || stack.count >= STACK_LIMIT) continue;
    const space = STACK_LIMIT - stack.count;
    const moved = Math.min(space, remaining);
    stack.count += moved;
    remaining -= moved;
  }
  while (remaining > 0) {
    if (usedSlots(state) >= capacityOf(state)) break;
    const moved = Math.min(STACK_LIMIT, remaining);
    const stack: ItemStack = { item, count: moved };
    state.inventory.push(stack);
    remaining -= moved;
  }
  return remaining;
}

export function removeItem(state: GameState, item: string, count: number): number {
  assertCount(count);
  if (count === 0) return 0;
  let remaining = count;
  let removed = 0;
  for (let i = 0; i < state.inventory.length && remaining > 0; i += 1) {
    const stack = state.inventory[i];
    if (stack.item !== item) continue;
    const taken = Math.min(stack.count, remaining);
    stack.count -= taken;
    remaining -= taken;
    removed += taken;
  }
  state.inventory = state.inventory.filter((stack) => stack.count > 0);
  return removed;
}

export function expandBackpack(state: GameState): boolean {
  if (capacityOf(state) >= BACKPACK.expanded) return false;
  if (state.gold < BACKPACK.expansionCost) return false;
  state.gold -= BACKPACK.expansionCost;
  state.flags[BACKPACK_CAPACITY_FLAG] = BACKPACK.expanded;
  return true;
}
