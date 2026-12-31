// M01 钉选记忆 + 季末编年史（设计文档 §4.1 M01、§7.3）：
// 第 28/56/84/112 天日切时，按确定性规则为每位 NPC 压一条 chronicle，
// 取 pinned + 权重最高的易失事件 + 1 条高置信流言，带可回溯的 refs。

import { SEASON_NAMES, seasonOfDay } from './constants';
import {
  addChronicle,
  decayedWeight,
  type ChronicleEntry,
  type MemoryBank,
  type WorldEvent,
} from './npc';
import { createRng, deriveSeed } from './rng';
import type { Rumor } from './state';

export const CHRONICLE_DAYS = [28, 56, 84, 112] as const;
export const CHRONICLE_REFS_MIN = 3;
export const CHRONICLE_REFS_MAX = 4;
export const MENTION_SPEAKERS = 3;

export const CHRONICLE_ANCHORS = [
  '第一次赶集',
  '河灯那晚',
  '那场雨',
  '丰收宴的座位',
  '冬天第一场霜',
  '那封错投的信',
  '酒馆靠窗那桌',
  '广场上的灯',
  '第一茬防风草',
] as const;

export function isChronicleDay(day: number): boolean {
  return day > 0 && day % 28 === 0;
}

export function chronicleAnchor(seed: number, npcId: string, day: number): string {
  const rng = createRng(deriveSeed(seed, `chronicle:${npcId}:${day}`), 'chronicle');
  return rng.pick(CHRONICLE_ANCHORS);
}

function uniqueRefs(ids: readonly string[]): string[] {
  const out: string[] = [];
  for (const id of ids) {
    if (id.length > 0 && !out.includes(id)) out.push(id);
  }
  return out;
}

function topChronicleRumor(rumors: readonly Rumor[], npcId: string): Rumor | undefined {
  return rumors
    .filter((r) => r.subject === npcId || r.subject === 'player')
    .slice()
    .sort((a, b) => b.confidence - a.confidence || (a.id < b.id ? -1 : 1))[0];
}

export function chronicleRefs(
  bank: MemoryBank,
  rumors: readonly Rumor[],
  npcId: string,
  day: number,
): string[] {
  const pinned = bank.pinned
    .slice()
    .sort((a, b) => b.importance - a.importance || a.day - b.day)
    .map((e) => e.id);
  const episodic = bank.episodic
    .slice()
    .sort((a, b) => decayedWeight(b, day) - decayedWeight(a, day))
    .map((e) => e.id);
  const log = bank.eventLog
    .slice()
    .sort((a, b) => b.importance - a.importance || a.day - b.day)
    .map((e) => e.id);
  const rumor = topChronicleRumor(rumors, npcId);
  const rumorRefs = rumor ? [rumor.id, ...rumor.refs] : [];
  return uniqueRefs([...pinned, ...episodic, ...rumorRefs, ...log]).slice(0, CHRONICLE_REFS_MAX);
}

function topEvent(bank: MemoryBank, day: number): WorldEvent | undefined {
  // taint 事件只作字面量，不进编年史（编年史会进 system prompt）。
  const clean = (event: WorldEvent) => !event.taint;
  const pinned = bank.pinned
    .filter(clean)
    .slice()
    .sort((a, b) => b.importance - a.importance)[0];
  if (pinned) return pinned;
  const ephemeral = bank.episodic
    .filter(clean)
    .slice()
    .sort((a, b) => decayedWeight(b, day) - decayedWeight(a, day))[0];
  if (ephemeral) return ephemeral;
  return bank.eventLog
    .filter(clean)
    .slice()
    .sort((a, b) => b.importance - a.importance)[0];
}

export function chronicleText(
  name: string,
  anchor: string,
  day: number,
  event: WorldEvent | undefined,
  rumor: Rumor | undefined,
): string {
  const season = SEASON_NAMES[seasonOfDay(day)];
  const memory = event ? `记得「${event.text}」` : '还记得刚搬来的那个农场主';
  const heard = rumor ? `，也听说了「${rumor.claim}」` : '';
  return `${season} · 第 ${day} 天，${anchor}。${name}${memory}${heard}。`;
}

export function buildChronicle(
  seed: number,
  npcId: string,
  name: string,
  day: number,
  bank: MemoryBank,
  rumors: readonly Rumor[],
): ChronicleEntry {
  const anchor = chronicleAnchor(seed, npcId, day);
  const event = topEvent(bank, day);
  const rumor = topChronicleRumor(rumors, npcId);
  return {
    day,
    anchor,
    text: chronicleText(name, anchor, day, event, rumor),
    refs: chronicleRefs(bank, rumors, npcId, day),
  };
}

export function writeChronicle(bank: MemoryBank, entry: ChronicleEntry): boolean {
  if (bank.chronicle.some((existing) => existing.day === entry.day)) return false;
  addChronicle(bank, entry);
  return true;
}

export function latestChronicle(bank: MemoryBank | undefined): ChronicleEntry | undefined {
  if (!bank || bank.chronicle.length === 0) return undefined;
  return bank.chronicle[bank.chronicle.length - 1];
}

/** 第 29/57/85/113 天：确定性挑 3 位居民，首次对话必须提起上一季编年史。 */
export function mentionSpeakers(seed: number, day: number, npcIds: readonly string[]): string[] {
  if (npcIds.length === 0) return [];
  const rng = createRng(deriveSeed(seed, `mention:${day}`), 'mention');
  const pool = npcIds.slice();
  const picked: string[] = [];
  const count = Math.min(MENTION_SPEAKERS, pool.length);
  for (let i = 0; i < count; i += 1) {
    const index = rng.int(0, pool.length - 1);
    picked.push(pool[index]);
    pool.splice(index, 1);
  }
  return picked;
}

export function chronicleMentionLine(entry: ChronicleEntry, eventText: string | undefined): string {
  if (!eventText) return `「${entry.anchor}那天，我还记得。」`;
  return `「${entry.anchor}那天——${eventText}，我还记得。」`;
}

export function chronicleMentionId(day: number): string {
  return `chronicle:${day}`;
}

/** 第 29/57/85/113 天：给被挑中的 3 位居民排队一条「首次对话必提编年史」。 */
export function scheduleChronicleMentions(
  seed: number,
  day: number,
  npcIds: readonly string[],
  banks: Record<string, MemoryBank>,
): string[] {
  if (!isChronicleDayAfter(day)) return [];
  const chronicleDay = day - 1;
  const speakers = mentionSpeakers(seed, day, npcIds);
  for (const npcId of speakers) {
    const bank = banks[npcId];
    if (!bank || bank.chronicle.length === 0) continue;
    const id = chronicleMentionId(chronicleDay);
    if (!bank.pendingMention.includes(id)) bank.pendingMention.push(id);
  }
  return speakers;
}

export function pendingChronicleEntry(bank: MemoryBank): ChronicleEntry | undefined {
  for (const id of bank.pendingMention) {
    if (!id.startsWith('chronicle:')) continue;
    const day = Number(id.slice('chronicle:'.length));
    const entry = bank.chronicle.find((item) => item.day === day);
    if (entry) return entry;
  }
  return undefined;
}

/** 首次对话提起编年史：出队并返回那一条。 */
export function consumeChronicleMention(bank: MemoryBank): ChronicleEntry | undefined {
  const entry = pendingChronicleEntry(bank);
  if (!entry) return undefined;
  const id = chronicleMentionId(entry.day);
  const index = bank.pendingMention.indexOf(id);
  if (index !== -1) bank.pendingMention.splice(index, 1);
  return entry;
}

export function isChronicleDayAfter(day: number): boolean {
  return day > 1 && isChronicleDay(day - 1);
}
