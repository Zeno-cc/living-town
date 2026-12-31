// NPC 日程状态机（设计文档 §7.1 骨架层、§9.4 W3）。
// 输入是 schedules.json 里每人每天的有序节点，输出是某一分钟里该 NPC 的位置与动作。

import { DAY_END_MINUTES, DAY_START_MINUTES } from './constants';

export type ScheduleState = 'idle' | 'moveTo' | 'work' | 'social' | 'sleep' | 'eat';

export interface ScheduleNode {
  from: number;
  to: number;
  state: ScheduleState;
  place: string;
  x: number;
  y: number;
}

export interface NpcScheduleDef {
  npcId: string;
  days: Record<string, ScheduleNode[]>;
}

export interface ScheduleTable {
  moveMinutesPerTile: number;
  npcs: Record<string, NpcScheduleDef>;
}

export interface Position {
  x: number;
  y: number;
  state: ScheduleState;
  place: string;
  nodeIndex: number;
  arrived: boolean;
}

export interface ScheduleRunner {
  nodesForDay(day: number): ScheduleNode[];
  positionAt(day: number, minutes: number): Position;
  nextChangeAt(day: number, minutes: number): number;
}

export function dayOfWeek(day: number): number {
  return ((day - 1) % 7) + 1;
}

export function validateScheduleNodes(nodes: readonly ScheduleNode[]): string[] {
  const errors: string[] = [];
  if (nodes.length === 0) {
    errors.push('schedule needs at least one node');
    return errors;
  }
  if (nodes[0].from !== DAY_START_MINUTES) {
    errors.push(`first node must start at ${DAY_START_MINUTES}, got ${nodes[0].from}`);
  }
  if (nodes[nodes.length - 1].to !== DAY_END_MINUTES) {
    errors.push(`last node must end at ${DAY_END_MINUTES}, got ${nodes[nodes.length - 1].to}`);
  }
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (node.from >= node.to) {
      errors.push(`node ${i} must have from < to (${node.from}..${node.to})`);
    }
    if (i > 0 && node.from !== nodes[i - 1].to) {
      errors.push(`node ${i} starts at ${node.from}, previous ends at ${nodes[i - 1].to}`);
    }
    if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) {
      errors.push(`node ${i} has a non-finite position`);
    }
    if (node.place.length === 0) {
      errors.push(`node ${i} needs a place name`);
    }
  }
  return errors;
}

export function nodesForDay(def: NpcScheduleDef, day: number): ScheduleNode[] {
  const nodes = def.days[String(dayOfWeek(day))] ?? def.days.default;
  if (!nodes) {
    throw new RangeError(`no schedule for npc ${def.npcId} on day ${day}`);
  }
  return nodes;
}

export function nodeIndexAt(nodes: readonly ScheduleNode[], minutes: number): number {
  if (nodes.length === 0) {
    throw new RangeError('schedule has no nodes');
  }
  if (minutes <= nodes[0].from) return 0;
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    if (minutes >= nodes[i].from) return i;
  }
  return 0;
}

function walkTowards(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  steps: number,
): { x: number; y: number } {
  const dx = Math.sign(toX - fromX);
  const dy = Math.sign(toY - fromY);
  const usedX = Math.min(Math.abs(toX - fromX), steps);
  const remaining = steps - usedX;
  const usedY = Math.min(Math.abs(toY - fromY), remaining);
  return { x: fromX + dx * usedX, y: fromY + dy * usedY };
}

export function resolvePosition(
  nodes: readonly ScheduleNode[],
  minutes: number,
  moveMinutesPerTile: number,
): Position {
  const nodeIndex = nodeIndexAt(nodes, minutes);
  const node = nodes[nodeIndex];
  const prev = nodeIndex > 0 ? nodes[nodeIndex - 1] : null;
  const startX = prev ? prev.x : node.x;
  const startY = prev ? prev.y : node.y;
  const dist = Math.abs(node.x - startX) + Math.abs(node.y - startY);
  const elapsed = minutes - node.from;
  const travel = dist * moveMinutesPerTile;
  const moving = dist > 0 && elapsed < travel;

  if (moving) {
    const steps = Math.max(0, Math.floor(elapsed / moveMinutesPerTile));
    const spot = walkTowards(startX, startY, node.x, node.y, steps);
    return {
      x: spot.x,
      y: spot.y,
      state: 'moveTo',
      place: node.place,
      nodeIndex,
      arrived: false,
    };
  }

  return {
    x: node.x,
    y: node.y,
    state: node.state === 'moveTo' ? 'idle' : node.state,
    place: node.place,
    nodeIndex,
    arrived: true,
  };
}

/** 在当天日程上盖一段营业窗口：切掉重叠节点，插入窗口节点，保持首尾相接。 */
export function overlayNode(
  nodes: readonly ScheduleNode[],
  window: ScheduleNode,
): ScheduleNode[] {
  const out: ScheduleNode[] = [];
  for (const node of nodes) {
    if (node.to <= window.from || node.from >= window.to) {
      out.push(node);
      continue;
    }
    if (node.from < window.from) out.push({ ...node, to: window.from });
    if (node.to > window.to) out.push({ ...node, from: window.to });
  }
  out.push({ ...window });
  out.sort((a, b) => a.from - b.from);
  return out;
}

export function findNpcSchedule(
  table: ScheduleTable,
  npcId: string,
): NpcScheduleDef | undefined {
  return table.npcs[npcId];
}

export function createScheduleRunner(table: ScheduleTable, npcId: string): ScheduleRunner {
  const def = table.npcs[npcId];
  if (!def) {
    throw new RangeError(`unknown npc ${npcId}`);
  }
  return {
    nodesForDay(day: number): ScheduleNode[] {
      return nodesForDay(def, day);
    },
    positionAt(day: number, minutes: number): Position {
      return resolvePosition(nodesForDay(def, day), minutes, table.moveMinutesPerTile);
    },
    nextChangeAt(day: number, minutes: number): number {
      const nodes = nodesForDay(def, day);
      return nodes[nodeIndexAt(nodes, minutes)].to;
    },
  };
}
