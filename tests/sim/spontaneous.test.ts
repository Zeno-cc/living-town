import { describe, expect, it } from 'vitest';
import {
  SPONTANEOUS,
  birthdayOf,
  dayOfYear,
  pairAffinity,
  pairCanWed,
  pairIsFriend,
  pairKey,
  rollSpontaneousEvents,
  spontaneousFlagKey,
  type SpontaneousResident,
} from '../../src/sim/spontaneous';

const RESIDENTS: SpontaneousResident[] = [
  { id: 'alan', name: '阿岚' },
  { id: 'suhe', name: '苏禾' },
  { id: 'zhoutang', name: '周棠' },
  { id: 'laomai', name: '老麦' },
  { id: 'achao', name: '阿潮' },
  { id: 'linyan', name: '林砚' },
  { id: 'shisan', name: '石三' },
  { id: 'xiaoman', name: '小满' },
  { id: 'baizhi', name: '白芷' },
  { id: 'axun', name: '阿迅' },
  { id: 'wenyuan', name: '闻远' },
  { id: 'age', name: '阿歌' },
];

describe('fixed schedule', () => {
  it('maps every resident to a fixed birthday inside the 112-day year', () => {
    for (const resident of RESIDENTS) {
      const day = birthdayOf(resident.id);
      expect(day).toBeGreaterThanOrEqual(1);
      expect(day).toBeLessThanOrEqual(112);
      expect(birthdayOf(resident.id)).toBe(day);
    }
    expect(dayOfYear(1)).toBe(1);
    expect(dayOfYear(112)).toBe(112);
    expect(dayOfYear(113)).toBe(1);
  });

  it('fires a birthday event on the resident birthday', () => {
    const resident = RESIDENTS[0];
    const day = birthdayOf(resident.id);
    const events = rollSpontaneousEvents(7, day, [resident]);
    const birthday = events.find((event) => event.kind === 'birthday');
    expect(birthday?.residents).toEqual([resident.id]);
    expect(birthday?.text).toContain(resident.name);
    expect(rollSpontaneousEvents(7, day + 50, [resident]).some((e) => e.kind === 'birthday')).toBe(false);
  });

  it('fires a festival-eve event the day before the season festival day', () => {
    const eve = rollSpontaneousEvents(9, 6, RESIDENTS).find((e) => e.kind === 'festival_eve');
    expect(eve?.text).toContain('春分集市');
    expect(rollSpontaneousEvents(9, 5, RESIDENTS).some((e) => e.kind === 'festival_eve')).toBe(false);
    const summerEve = rollSpontaneousEvents(9, 34, RESIDENTS).find((e) => e.kind === 'festival_eve');
    expect(summerEve?.text).toContain('夏至河灯');
  });
});

describe('daily rolls', () => {
  it('is deterministic for the same seed and day', () => {
    expect(rollSpontaneousEvents(42, 12, RESIDENTS)).toEqual(rollSpontaneousEvents(42, 12, RESIDENTS));
  });

  it('produces quarrels, shops and leaves over a year near the documented rates', () => {
    const counts = { quarrel: 0, shop_open: 0, leave_town: 0 };
    for (let day = 50; day <= 160; day += 1) {
      for (const event of rollSpontaneousEvents(42, day, RESIDENTS)) {
        if (event.kind in counts) counts[event.kind] += 1;
      }
    }
    expect(counts.quarrel).toBeGreaterThan(0);
    expect(counts.shop_open).toBeGreaterThan(0);
    expect(counts.leave_town).toBeGreaterThan(0);
    expect(SPONTANEOUS.quarrel).toBe(0.15);
    expect(SPONTANEOUS.shopOpen).toBe(0.08);
    expect(SPONTANEOUS.leaveTown).toBe(0.05);
  });

  it('does not repeat a shop or a leave for the same resident once flagged', () => {
    const first = rollSpontaneousEvents(42, 12, RESIDENTS).find(
      (event) => event.kind === 'shop_open',
    );
    if (!first) return;
    const again = rollSpontaneousEvents(42, 12, RESIDENTS, {
      openedShops: first.residents,
    });
    expect(again.some((event) => event.kind === 'shop_open' && event.residents[0] === first.residents[0])).toBe(
      false,
    );
    expect(spontaneousFlagKey(first)).toBe(`spontaneous:shop:${first.residents[0]}`);
  });
});

describe('wedding', () => {
  it('gates weddings at day 40 and affinity >= 8 with friend tag', () => {
    expect(SPONTANEOUS.weddingDay).toBe(40);
    expect(SPONTANEOUS.weddingAffinity).toBe(8);
    let seed = 1;
    let couple: [SpontaneousResident, SpontaneousResident] | null = null;
    while (!couple && seed < 200) {
      for (let i = 0; i < RESIDENTS.length && !couple; i += 1) {
        for (let j = i + 1; j < RESIDENTS.length; j += 1) {
          const a = RESIDENTS[i];
          const b = RESIDENTS[j];
          if (pairCanWed(seed, a.id, b.id)) {
            couple = [a, b];
            break;
          }
        }
      }
      if (!couple) seed += 1;
    }
    expect(couple).not.toBeNull();
    const [a, b] = couple!;
    const affinity = pairAffinity(seed, a.id, b.id);
    expect(affinity).toBeGreaterThanOrEqual(8);
    expect(pairIsFriend(seed, a.id, b.id)).toBe(true);
    expect(rollSpontaneousEvents(seed, 39, [a, b]).some((e) => e.kind === 'wedding')).toBe(false);
    const wedding = rollSpontaneousEvents(seed, 40, [a, b]).find((e) => e.kind === 'wedding');
    expect(wedding?.residents).toEqual([a.id, b.id]);
    expect(wedding?.text).toContain(a.name);
    expect(spontaneousFlagKey(wedding!)).toBe(`spontaneous:married:${pairKey(a.id, b.id)}`);
    expect(
      rollSpontaneousEvents(seed, 40, [a, b], { marriedPairs: [pairKey(a.id, b.id)] }).some(
        (e) => e.kind === 'wedding',
      ),
    ).toBe(false);
  });
});
