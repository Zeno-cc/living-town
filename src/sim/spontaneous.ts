// 居民自发事件（设计文档 §7.7）：日切时按种子掷骰。
// 吵架 0.15/天、开店 0.08/天、离镇 0.05/天；结婚 affinity ≥ 8 且 friend 且 day ≥ 40；
// 生日与节日前日走固定日程。全部纯函数，不读时间、不用 Math.random。

import { festivalOfDay } from './festival';
import { FRIEND_THRESHOLD } from './npc';
import { RITUAL_NAMES } from './rituals';
import { createRng, deriveSeed, fnv1a32 } from './rng';

export const SPONTANEOUS = {
  quarrel: 0.15,
  shopOpen: 0.08,
  leaveTown: 0.05,
  weddingDay: 40,
  weddingAffinity: 8,
  birthdayCycle: 112,
} as const;

export const SPONTANEOUS_PLACES = ['广场', '酒馆门口', '河边', '杂货店门口', '告示板前'] as const;

export type SpontaneousKind =
  | 'quarrel'
  | 'wedding'
  | 'shop_open'
  | 'leave_town'
  | 'birthday'
  | 'festival_eve';

export interface SpontaneousResident {
  id: string;
  name: string;
}

export interface SpontaneousEvent {
  kind: SpontaneousKind;
  day: number;
  /** 事件涉及的全部居民；第一位是发起者。 */
  residents: string[];
  text: string;
  valence: -1 | 0 | 1;
}

export interface SpontaneousOptions {
  /** 已办过的事：居民对 / 居民 / 居民，由调用方用存档 flag 维持。 */
  marriedPairs?: readonly string[];
  openedShops?: readonly string[];
  leftTown?: readonly string[];
}

export function dayOfYear(day: number): number {
  return ((day - 1) % SPONTANEOUS.birthdayCycle) + 1;
}

/** 生日固定日程：按 id 哈希落在 1..112 的一年里。 */
export function birthdayOf(id: string): number {
  return (fnv1a32(`birthday:${id}`) % SPONTANEOUS.birthdayCycle) + 1;
}

export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** 居民之间的关系初值：每对按种子确定一个 affinity（-2..9）。 */
export function pairAffinity(seed: number, a: string, b: string): number {
  const rng = createRng(deriveSeed(seed, `resident-pair:${pairKey(a, b)}`), 'resident-pair');
  return rng.int(-2, 9);
}

export function pairIsFriend(seed: number, a: string, b: string): boolean {
  return pairAffinity(seed, a, b) >= FRIEND_THRESHOLD;
}

export function pairCanWed(seed: number, a: string, b: string): boolean {
  return pairAffinity(seed, a, b) >= SPONTANEOUS.weddingAffinity && pairIsFriend(seed, a, b);
}

function everyPair(residents: readonly SpontaneousResident[]): [SpontaneousResident, SpontaneousResident][] {
  const out: [SpontaneousResident, SpontaneousResident][] = [];
  for (let i = 0; i < residents.length; i += 1) {
    for (let j = i + 1; j < residents.length; j += 1) {
      out.push([residents[i], residents[j]]);
    }
  }
  return out;
}

export function rollSpontaneousEvents(
  seed: number,
  day: number,
  residents: readonly SpontaneousResident[],
  options: SpontaneousOptions = {},
): SpontaneousEvent[] {
  if (residents.length === 0) return [];
  const rng = createRng(deriveSeed(seed, `spontaneous:${day}`), 'spontaneous');
  const opened = new Set(options.openedShops ?? []);
  const left = new Set(options.leftTown ?? []);
  const married = new Set(options.marriedPairs ?? []);
  const active = residents.filter((resident) => !left.has(resident.id));
  if (active.length === 0) return [];

  const events: SpontaneousEvent[] = [];

  // 生日：固定日程。
  const today = dayOfYear(day);
  for (const resident of active) {
    if (birthdayOf(resident.id) !== today) continue;
    events.push({
      kind: 'birthday',
      day,
      residents: [resident.id],
      text: `今天是${resident.name}的生日`,
      valence: 1,
    });
  }

  // 节日前日：固定日程，下一天是四季仪式日。
  const nextFestival = festivalOfDay(day + 1);
  if (nextFestival) {
    const host = active[rng.int(0, active.length - 1)];
    events.push({
      kind: 'festival_eve',
      day,
      residents: [host.id],
      text: `明天就是${RITUAL_NAMES[nextFestival]}，${host.name}在广场上张罗开了`,
      valence: 1,
    });
  }

  // 吵架：0.15 / 天，两位居民。
  if (active.length >= 2 && rng.chance(SPONTANEOUS.quarrel)) {
    const first = rng.int(0, active.length - 1);
    let second = rng.int(0, active.length - 2);
    if (second >= first) second += 1;
    const place = rng.pick(SPONTANEOUS_PLACES);
    events.push({
      kind: 'quarrel',
      day,
      residents: [active[first].id, active[second].id],
      text: `${active[first].name}和${active[second].name}在${place}吵了一架`,
      valence: -1,
    });
  }

  // 开店：0.08 / 天，一人一生只开一次。
  if (rng.chance(SPONTANEOUS.shopOpen)) {
    const who = active[rng.int(0, active.length - 1)];
    if (!opened.has(who.id)) {
      events.push({
        kind: 'shop_open',
        day,
        residents: [who.id],
        text: `${who.name}在镇上开了家新铺子`,
        valence: 1,
      });
    }
  }

  // 离镇：0.05 / 天，一人一生只离一次；留下的人继续过他们的日子。
  if (active.length > 1 && rng.chance(SPONTANEOUS.leaveTown)) {
    const who = active[rng.int(0, active.length - 1)];
    events.push({
      kind: 'leave_town',
      day,
      residents: [who.id],
      text: `${who.name}收拾行李离开了春分镇`,
      valence: -1,
    });
  }

  // 结婚：day ≥ 40 且 affinity ≥ 8 且 friend。
  if (day >= SPONTANEOUS.weddingDay && active.length >= 2) {
    const pool = everyPair(active).filter(
      ([a, b]) => !married.has(pairKey(a.id, b.id)) && pairCanWed(seed, a.id, b.id),
    );
    if (pool.length > 0) {
      const [a, b] = rng.pick(pool);
      events.push({
        kind: 'wedding',
        day,
        residents: [a.id, b.id],
        text: `${a.name}和${b.name}成亲了`,
        valence: 1,
      });
    }
  }

  return events;
}

/** 事件写进存档 flag 的键，用来避免重复办同一件事。 */
export function spontaneousFlagKey(event: SpontaneousEvent): string | null {
  if (event.kind === 'wedding') return `spontaneous:married:${pairKey(event.residents[0], event.residents[1])}`;
  if (event.kind === 'shop_open') return `spontaneous:shop:${event.residents[0]}`;
  if (event.kind === 'leave_town') return `spontaneous:left:${event.residents[0]}`;
  return null;
}

/** 存档 flag 查询：要么按事件算键，要么按居民查是否已发生。 */
export function spontaneousFlagged(
  flags: Record<string, number>,
  key: string,
): boolean {
  return (flags[key] ?? 0) > 0;
}

export function hasLeftTown(flags: Record<string, number>, npcId: string): boolean {
  return spontaneousFlagged(flags, `spontaneous:left:${npcId}`);
}

export function hasOpenedShop(flags: Record<string, number>, npcId: string): boolean {
  return spontaneousFlagged(flags, `spontaneous:shop:${npcId}`);
}

/** 新铺子的营业窗口：每天 10:00–15:00 在自家门口支摊。 */
export const SHOP_WINDOW = { from: 600, to: 900, state: 'work' } as const;

/** 新铺子即新营业点：按居民家位置固定落脚。 */
export function shopSpot(home: { place: string; x: number; y: number }): {
  place: string;
  x: number;
  y: number;
} {
  return { place: home.place, x: home.x, y: home.y };
}
