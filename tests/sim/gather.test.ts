import { describe, expect, it } from 'vitest';
import { createNewSave } from '../../src/sim/save';
import {
  CRAFTED_ITEMS,
  DAY_GATHER_ITEMS,
  FISH_REGIONS,
  GATHER_ITEMS,
  GATHER_REGIONS,
  NIGHT_GATHER_ITEMS,
  RECIPES,
  canCraft,
  catchFish,
  craft,
  fishingInZone,
  gatherAt,
  gatherItemName,
  gatherSpots,
  isGatherItem,
  itemPrice,
  recipeById,
  reelFishing,
  startFishing,
  tickFishing,
} from '../../src/sim/gather';
import { addItem, countItem } from '../../src/sim/inventory';

describe('gather spots', () => {
  it('lists ten collectibles with a price range of 15..80', () => {
    const items = Object.values(GATHER_ITEMS);
    expect(items).toHaveLength(10);
    for (const item of items) {
      expect(item.price).toBeGreaterThanOrEqual(15);
      expect(item.price).toBeLessThanOrEqual(80);
    }
    expect(DAY_GATHER_ITEMS).toHaveLength(8);
    expect(NIGHT_GATHER_ITEMS).toHaveLength(2);
    expect(isGatherItem('wild_mint')).toBe(true);
    expect(isGatherItem('nope')).toBe(false);
    expect(gatherItemName('resin')).toBe('树脂');
    expect(gatherItemName('nope')).toBe('nope');
  });

  it('is deterministic per seed, day and region', () => {
    const a = gatherSpots(42, 3, 'farm');
    expect(a).toEqual(gatherSpots(42, 3, 'farm'));
    expect(a).toHaveLength(4);
    expect(a[3].night).toBe(true);
    expect(gatherSpots(42, 3, 'shop')).toEqual([]);
    expect(GATHER_REGIONS).toContain('river');
    expect(FISH_REGIONS).toEqual(['river']);
    expect(gatherSpots(42, 3, 'river')).not.toEqual(a);
  });

  it('picks up a day spot once per day and blocks night spots before 22:00', () => {
    const state = createNewSave(42, 1);
    const spots = gatherSpots(42, 1, 'farm');
    const daySpot = spots.find((s) => !s.night)!;
    const nightSpot = spots.find((s) => s.night)!;
    expect(gatherAt(state, 'farm', daySpot.x, daySpot.y)).toBe(daySpot.item);
    expect(gatherAt(state, 'farm', daySpot.x, daySpot.y)).toBeNull();
    expect(gatherAt(state, 'farm', nightSpot.x, nightSpot.y)).toBeNull();
    expect(gatherAt(state, 'farm', 0, 0)).toBeNull();
    state.minutes = 23 * 60;
    expect(gatherAt(state, 'farm', nightSpot.x, nightSpot.y)).toBe(nightSpot.item);
    expect(countItem(state, daySpot.item)).toBe(1);
  });
});

describe('fishing progress bar', () => {
  it('moves the cursor and reels successfully inside the green zone', () => {
    const session = startFishing(42, 1, 600);
    expect(session.active).toBe(true);
    expect(session.zoneWidth).toBeGreaterThan(0);
    tickFishing(session, 0);
    tickFishing(session, Number.NaN);
    tickFishing(session, 0.2);
    expect(session.cursor).toBeCloseTo(0.18, 5);
    session.cursor = session.zoneStart + session.zoneWidth / 2;
    expect(fishingInZone(session)).toBe(true);
    const item = reelFishing(session, 42, 1);
    expect(item).not.toBeNull();
    expect(session.caught).toBe(item);
    expect(session.active).toBe(false);
    expect(reelFishing(session, 42, 1)).toBeNull();
  });

  it('fails when the cursor is outside the zone', () => {
    const session = startFishing(42, 1, 600);
    session.cursor = 0;
    expect(fishingInZone(session)).toBe(false);
    expect(reelFishing(session, 42, 1)).toBeNull();
    expect(session.failed).toBe(true);
  });

  it('adds the caught fish to the inventory and rejects junk', () => {
    const state = createNewSave(42, 1);
    const result = catchFish(state, 'silver_scale');
    expect(result.ok).toBe(true);
    expect(countItem(state, 'silver_scale')).toBe(1);
    expect(catchFish(state, 'nothing').ok).toBe(false);
    expect(catchFish(state, 'nothing').item).toBeNull();
  });
});

describe('crafting', () => {
  it('crafts recipes from gathered materials', () => {
    const state = createNewSave(42, 1);
    const recipe = recipeById('herb_salve')!;
    expect(recipe).toBeDefined();
    expect(canCraft(state, recipe)).toBe(false);
    expect(craft(state, 'herb_salve').ok).toBe(false);
    addItem(state, 'wild_mint', 2);
    addItem(state, 'resin', 1);
    expect(canCraft(state, recipe)).toBe(true);
    const result = craft(state, 'herb_salve');
    expect(result.ok).toBe(true);
    expect(countItem(state, 'herb_salve')).toBe(1);
    expect(countItem(state, 'wild_mint')).toBe(0);
    expect(recipeById('nope')).toBeUndefined();
    expect(craft(state, 'nope').ok).toBe(false);
  });

  it('prices gathered and crafted items', () => {
    expect(RECIPES).toHaveLength(3);
    expect(itemPrice('wild_mint')).toBe(15);
    expect(itemPrice('herb_salve')).toBe(CRAFTED_ITEMS.herb_salve.price);
    expect(itemPrice('nothing')).toBeNull();
  });
});
