// 验收 #7：第 1 天触发出货事件，第 2 天另一位 NPC 的对话里出现这条流言。
import { describe, expect, it } from 'vitest';
import { schedules } from '../../src/data';
import { projectSchedulePosition } from '../../src/render/worldMap';
import { nodeIndexAt, nodesForDay } from '../../src/sim/schedule';
import { SimBridge } from '../../src/ui/simBridge';

const NOW = () => 1_700_000_000_000;

function makeBridge(seed = 42): SimBridge {
  return SimBridge.createNew(NOW, { seed, start: { x: 8, y: 52 } });
}

/** 把玩家放到某位居民当前日程节点上，让他看得见玩家做的事。 */
function standAtNode(bridge: SimBridge, npcId: string): void {
  const def = schedules.npcs[npcId];
  const nodes = nodesForDay(def, bridge.state.day);
  const node = nodes[nodeIndexAt(nodes, bridge.state.minutes)];
  const spot = projectSchedulePosition(node.place, node.x, node.y);
  bridge.state.minutes = node.from;
  bridge.switchRegion(spot.region as Parameters<SimBridge['switchRegion']>[0]);
  bridge.state.player.x = spot.x;
  bridge.state.player.y = spot.y;
}

describe('验收 #7 流言跨天', () => {
  it('turns a day-1 shipping event into day-2 dialogue from another resident', () => {
    const bridge = makeBridge(42);
    bridge.state.minutes = 500;
    standAtNode(bridge, 'alan');
    bridge.addItem('parsnip', 3);
    expect(bridge.shipAll().ok).toBe(true);

    const shipRumor = bridge.rumors().find((rumor) => rumor.claim.includes('出货'));
    expect(shipRumor).toBeDefined();
    expect(shipRumor?.claim).toBe('农场主出货出了一大车');
    expect(shipRumor?.source).toBe('alan');
    expect(shipRumor?.ttl).toBe(3);

    // 第 1 天先把主线 A 的第一拍问出来，免得第 2 天的对话被它抢走。
    expect(bridge.askTown('alan').message).toContain('石三反对修桥');
    bridge.sleep();
    expect(bridge.state.day).toBe(2);

    const spread = bridge.rumors().find((rumor) => rumor.id === shipRumor!.id);
    expect(spread).toBeDefined();
    expect(spread?.ttl).toBe(2);
    expect(spread?.path).toHaveLength(1);
    const listener = spread?.believers?.find((id) => id !== 'alan');
    expect(listener).toBeDefined();

    const answer = bridge.askTown(listener!);
    expect(answer.ok).toBe(true);
    expect(answer.message).toContain('农场主出货出了一大车');
    expect(bridge.rumors().some((rumor) => rumor.id === shipRumor!.id)).toBe(true);
  });
});
