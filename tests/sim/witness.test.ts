import { describe, expect, it } from 'vitest';
import {
  INFERRED_CLAIM,
  INFERRED_HEARTS,
  PLAYER_ACTIONS,
  SIGHT,
  buildObservedRumor,
  canObserve,
  chebyshev,
  inferredRumorInput,
  lineOfSight,
  observedRumorInput,
  observedRumorsFor,
  observersOf,
  shouldInfer,
  sightRadius,
} from '../../src/sim/witness';

const open = () => false;
const blockedAt = (bx: number, by: number) => (x: number, y: number) => x === bx && y === by;

describe('M03 witness sight', () => {
  it('uses an 8 tile radius by day and 4 by night', () => {
    expect(SIGHT.dayRadius).toBe(8);
    expect(SIGHT.nightRadius).toBe(4);
    expect(sightRadius(12 * 60)).toBe(8);
    expect(sightRadius(22 * 60)).toBe(4);
    expect(chebyshev(0, 0, 3, 4)).toBe(4);
  });

  it('requires the same region, range and an unblocked line of sight', () => {
    const me = { x: 10, y: 10, region: 'town' as const };
    expect(lineOfSight(0, 0, 1, 0, blockedAt(1, 0))).toBe(true);
    expect(lineOfSight(0, 0, 4, 0, open)).toBe(true);
    expect(lineOfSight(0, 0, 4, 0, blockedAt(2, 0))).toBe(false);

    expect(canObserve(me, { x: 10, y: 10, region: 'town' }, 12 * 60, open)).toBe(true);
    expect(canObserve(me, { x: 18, y: 10, region: 'town' }, 12 * 60, open)).toBe(true);
    expect(canObserve(me, { x: 19, y: 10, region: 'town' }, 12 * 60, open)).toBe(false);
    expect(canObserve(me, { x: 14, y: 10, region: 'town' }, 22 * 60, open)).toBe(true);
    expect(canObserve(me, { x: 15, y: 10, region: 'town' }, 22 * 60, open)).toBe(false);
    expect(canObserve(me, { x: 10, y: 10, region: 'farm' }, 12 * 60, open)).toBe(false);
    expect(canObserve(me, { x: 14, y: 10, region: 'town' }, 12 * 60, blockedAt(12, 10))).toBe(false);
    expect(canObserve(me, { x: 14, y: 10, region: 'town' }, 12 * 60, open)).toBe(true);
  });

  it('lists only observers who can actually see the player', () => {
    const player = { x: 10, y: 10, region: 'town' as const };
    const observers = [
      { id: 'alan', x: 12, y: 10, region: 'town' as const },
      { id: 'suhe', x: 30, y: 30, region: 'town' as const },
      { id: 'laomai', x: 10, y: 10, region: 'farm' as const },
    ];
    expect(observersOf(observers, player, 12 * 60, open)).toEqual(['alan']);
    expect(observersOf(observers, player, 22 * 60, open)).toEqual(['alan']);
    expect(observersOf(observers, player, 23 * 60, blockedAt(11, 10))).toEqual([]);
  });

  it('builds observed rumors per witness and infers only when ignored', () => {
    expect(INFERRED_HEARTS).toBe(6);
    expect(INFERRED_CLAIM).toBe('他是不是看不起我们');
    expect(shouldInfer(5, false)).toBe(false);
    expect(shouldInfer(6, true)).toBe(false);
    expect(shouldInfer(6, false)).toBe(true);
    expect(inferredRumorInput(4, 'alan').origin).toBe('inferred');

    const input = observedRumorInput({
      day: 2,
      witnessId: 'alan',
      kind: 'chop',
      claim: '农场主把镇边的树砍了',
      valence: -1,
      detail: { number: 2 },
    });
    expect(input.origin).toBe('observed');
    expect(input.id).toBe('obs_2_chop_alan');
    expect(buildObservedRumor({ day: 2, witnessId: 'alan', kind: 'chop', claim: '砍树' }).confidence).toBe(0.9);

    expect(PLAYER_ACTIONS.ship.kind).toBe('ship');
    const rumors = observedRumorsFor(2, ['alan', 'suhe'], 'gift');
    expect(rumors).toHaveLength(2);
    expect(rumors[0].claim).toBe(PLAYER_ACTIONS.gift.claim);
    expect(rumors[0].valence).toBe(1);
  });
});
