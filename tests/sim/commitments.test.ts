import { describe, expect, it } from 'vitest';
import {
  COMMITMENT_BREAK_CLAIM,
  COMMITMENT_BREAK_CONFIDENCE,
  COMMITMENT_LIMIT,
  COMMITMENT_TEMPLATES,
  addCommitment,
  commitmentBreakRumor,
  commitmentForNpc,
  createCommitment,
  dueCommitmentLine,
  fulfillCommitment,
  pendingCommitments,
  settleOverdueCommitments,
  templateCommitments,
  validPromise,
} from '../../src/sim/commitments';
import type { Commitment } from '../../src/sim/state';

function pending(targetDay: number, npcId = 'alan'): Commitment {
  return createCommitment({ npcId, item: 'potato', targetDay, createdDay: 1 });
}

describe('承诺数据与校验', () => {
  it('creates deterministic ids and clips item names', () => {
    const a = createCommitment({ npcId: 'alan', item: 'x'.repeat(60), targetDay: 3, createdDay: 1 });
    const b = createCommitment({ npcId: 'alan', item: 'x'.repeat(60), targetDay: 3, createdDay: 1 });
    expect(a.id).toBe(b.id);
    expect(a.item).toHaveLength(40);
    expect(a.state).toBe('pending');
  });

  it('accepts only a future promise inside 14 days to the current npc', () => {
    expect(validPromise({ targetDay: 2, item: 'potato', toNpc: 'alan' }, 1, 'alan')).toBe(true);
    expect(validPromise({ targetDay: 1, item: 'potato', toNpc: 'alan' }, 1, 'alan')).toBe(false);
    expect(validPromise({ targetDay: 20, item: 'potato', toNpc: 'alan' }, 1, 'alan')).toBe(false);
    expect(validPromise({ targetDay: 2, item: 'potato', toNpc: 'suhe' }, 1, 'alan')).toBe(false);
    expect(validPromise({ targetDay: 2, item: '  ', toNpc: 'alan' }, 1, 'alan')).toBe(false);
    expect(validPromise({ targetDay: 2.5, item: 'potato', toNpc: 'alan' }, 1, 'alan')).toBe(false);
    expect(validPromise({ targetDay: 2, item: 'x'.repeat(41), toNpc: 'alan' }, 1, 'alan')).toBe(false);
  });

  it('caps the list and rejects duplicates', () => {
    const list: Commitment[] = [];
    for (let i = 0; i < COMMITMENT_LIMIT; i += 1) {
      expect(addCommitment(list, pending(2 + i))).not.toBeNull();
    }
    expect(addCommitment(list, pending(99))).toBeNull();
    const first = list[0];
    expect(addCommitment([first], { ...first })).toBeNull();
    expect(pendingCommitments(list)).toHaveLength(COMMITMENT_LIMIT);
  });

  it('picks the earliest pending commitment for an npc', () => {
    const list = [pending(5), pending(2), { ...pending(3), state: 'fulfilled' as const }];
    expect(commitmentForNpc(list, 'alan')?.targetDay).toBe(2);
    expect(commitmentForNpc(list, 'suhe')).toBeUndefined();
  });

  it('builds due lines for the target day and overdue days', () => {
    const entry = pending(3);
    expect(dueCommitmentLine(entry, 3, (item) => item)).toBe('你说过今天给我一个potato。');
    expect(dueCommitmentLine(entry, 4, (item) => item)).toBe('你说过要给我的potato，还没给呢。');
  });

  it('settles overdue commitments and honors fulfillment', () => {
    const list = [pending(2), pending(5)];
    const broken = settleOverdueCommitments(list, 3);
    expect(broken).toHaveLength(1);
    expect(list[0].state).toBe('broken');
    expect(list[0].settledDay).toBe(3);
    expect(settleOverdueCommitments(list, 3)).toHaveLength(0);
    expect(fulfillCommitment(list, list[0].id, 4)).toBeNull();
    expect(fulfillCommitment(list, list[1].id, 4)?.state).toBe('fulfilled');
  });

  it('exposes three template buttons and a break rumor', () => {
    expect(COMMITMENT_TEMPLATES).toHaveLength(3);
    const templates = templateCommitments(4);
    expect(templates[0].targetDay).toBe(5);
    const rumor = commitmentBreakRumor(6, 'suhe');
    expect(rumor.claim).toBe(COMMITMENT_BREAK_CLAIM);
    expect(rumor.valence).toBe(-1);
    expect(rumor.origin).toBe('inferred');
    expect(rumor.source).toBe('suhe');
    expect(rumor.confidence).toBe(COMMITMENT_BREAK_CONFIDENCE);
  });
});
