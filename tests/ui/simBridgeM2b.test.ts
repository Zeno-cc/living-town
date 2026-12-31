import { describe, expect, it } from 'vitest';
import { SimBridge } from '../../src/ui/simBridge';
import { npcs, schedules } from '../../src/data';
import { nodesForDay, nodeIndexAt, type ScheduleNode } from '../../src/sim/schedule';
import { projectSchedulePosition } from '../../src/render/worldMap';
import { mentionSpeakers } from '../../src/sim/chronicle';
import { OFFLINE_DAY_MS } from '../../src/sim/offline';

function makeBridge(seed = 42): SimBridge {
  return SimBridge.createNew(() => 1_700_000_000_000, { seed, start: { x: 8, y: 52 } });
}

function nodeFor(bridge: SimBridge, npcId: string): { node: ScheduleNode; spot: { region: string; x: number; y: number } } {
  const def = schedules.npcs[npcId];
  const nodes = nodesForDay(def, bridge.state.day);
  const node = nodes[nodeIndexAt(nodes, bridge.state.minutes)];
  return { node, spot: projectSchedulePosition(node.place, node.x, node.y) };
}

function standAtNode(bridge: SimBridge, npcId: string): void {
  const { node, spot } = nodeFor(bridge, npcId);
  bridge.state.minutes = node.from;
  bridge.state.player.x = spot.x;
  bridge.switchRegion(spot.region as Parameters<SimBridge['switchRegion']>[0]);
  bridge.state.player.x = spot.x;
  bridge.state.player.y = spot.y;
}

describe('M01 编年史接入', () => {
  it('writes a chronicle for every resident when day 28 rolls to 29', () => {
    const bridge = makeBridge();
    expect(bridge.chronicleAnchors()).toEqual([]);
    bridge.meetNpc('alan');
    bridge.state.day = 28;
    bridge.sleep();
    expect(bridge.state.day).toBe(29);
    expect(bridge.chronicleAnchors()).toHaveLength(npcs.length);
    expect(bridge.chronicleOf('nobody')).toBeNull();
  });

  it('lets three residents mention their chronicle anchor on first talk', () => {
    const bridge = makeBridge();
    bridge.state.day = 28;
    bridge.sleep();
    const ids = npcs.map((npc) => npc.id);
    const speakers = mentionSpeakers(bridge.state.seed, 29, ids);
    const quiet = ids.filter((id) => !speakers.includes(id));
    for (const id of speakers) {
      const anchor = bridge.chronicleOf(id)?.anchor ?? '';
      expect(anchor.length).toBeGreaterThan(0);
      const first = bridge.npcLine(id, 'greet');
      expect(first).toContain(anchor);
      const second = bridge.npcLine(id, 'greet');
      expect(second).not.toContain(anchor);
    }
    const silent = quiet.find((id) => bridge.npcLine(id, 'greet').includes('那天'));
    expect(silent).toBeUndefined();
  });
});

describe('M02 口供板接入', () => {
  it('gates the board at day 3 and syncs heard rumors as cards', () => {
    const bridge = makeBridge();
    expect(bridge.boardOpen()).toBe(false);
    expect(bridge.pinBoardCard('c_x', 'alan').ok).toBe(false);
    bridge.state.day = 3;
    expect(bridge.boardOpen()).toBe(true);
    bridge.seedRumor({
      id: 'r1',
      subject: 'alan',
      claim: 'alan 把桥卖了',
      detail: { number: 2 },
      valence: -1,
      origin: 'observed',
      source: 'suhe',
    });
    bridge.observeAction('chop');
    expect(bridge.boardCardRows().length).toBeGreaterThanOrEqual(1);
    const row = bridge.boardCardRows().find((entry) => entry.card.rumorId === 'r1');
    expect(row?.card.claim).toBe('alan 把桥卖了');
    expect(bridge.pinBoardCard(row!.card.id, 'alan').ok).toBe(true);
    expect(bridge.boardCardRows()[0].card.pinnedTo).toBe('alan');
    expect(bridge.pinBoardCard('missing', 'alan').ok).toBe(false);
    expect(bridge.linkBoardCards(row!.card.id, 'missing').ok).toBe(false);
    expect(bridge.askBoardQuestion('missing').ok).toBe(false);
  });

  it('verifies a card at the NPC schedule node and fails outside it', () => {
    const bridge = makeBridge();
    bridge.state.day = 3;
    bridge.state.minutes = 10 * 60;
    bridge.seedRumor({
      id: 'r1',
      subject: 'alan',
      claim: 'alan 把桥卖了',
      detail: {},
      valence: -1,
      origin: 'observed',
      source: 'suhe',
    });
    const card = bridge.boardCardRows().find((entry) => entry.card.rumorId === 'r1')!.card;
    expect(bridge.verifyBoardCard(card.id, 'nobody').ok).toBe(false);
    expect(bridge.verifyBoardCard('missing', 'alan').ok).toBe(false);

    standAtNode(bridge, 'alan');
    const ok = bridge.verifyBoardCard(card.id, 'alan');
    expect(ok.ok).toBe(true);
    expect(ok.message).toContain('验证通过');
    expect(bridge.boardCardRows()[0].card.status).toBe('verified');
    expect(bridge.verifyBoardCard(card.id, 'alan').ok).toBe(false);

    expect(bridge.pinBoardCard(card.id, 'alan').ok).toBe(true);
    expect(bridge.deliverBoardCard(card.id).ok).toBe(true);
    expect(bridge.deliverBoardCard(card.id).ok).toBe(false);
    expect(bridge.deliverBoardCard('missing').ok).toBe(false);

    bridge.seedRumor({
      id: 'r2',
      subject: 'alan',
      claim: 'alan 修了桥',
      detail: {},
      valence: 1,
      origin: 'observed',
      source: 'laomai',
    });
    bridge.observeAction('chop');
    const stale = bridge.boardCardRows().find((entry) => entry.card.rumorId === 'r2')!.card;
    bridge.state.player.x = 60;
    bridge.state.player.y = 60;
    const failed = bridge.verifyBoardCard(stale.id, 'alan');
    expect(failed.ok).toBe(false);
    expect(failed.message).toContain('打上了问号');
    expect(bridge.boardCardRows().find((entry) => entry.card.rumorId === 'r2')!.card.status).toBe('stale');
  });

  it('links conflicting claims about the same subject into a question', () => {
    const bridge = makeBridge();
    bridge.state.day = 3;
    bridge.seedRumor({ id: 'a', subject: 'alan', claim: 'alan 把桥卖了', detail: {}, valence: -1, origin: 'observed', source: 'suhe' });
    bridge.seedRumor({ id: 'b', subject: 'alan', claim: 'alan 修了桥', detail: {}, valence: 1, origin: 'observed', source: 'laomai' });
    bridge.observeAction('chop');
    const rows = bridge.boardCardRows();
    const a = rows.find((entry) => entry.card.rumorId === 'a')!.card;
    const b = rows.find((entry) => entry.card.rumorId === 'b')!.card;
    expect(bridge.linkBoardCards(a.id, b.id).ok).toBe(true);
    expect(bridge.boardQuestions()).toHaveLength(1);
    expect(bridge.askBoardQuestion(bridge.boardQuestions()[0].id).ok).toBe(true);
    expect(bridge.boardQuestions()[0].asked).toBe(true);
  });
});

describe('M03 见证视野接入', () => {
  it('only records observed rumors when a resident can see the player', () => {
    const bridge = makeBridge();
    bridge.state.day = 2;
    bridge.state.minutes = 10 * 60;
    bridge.switchRegion('farm');
    bridge.state.player.x = 2;
    bridge.state.player.y = 2;
    expect(bridge.observeAction('chop')).toEqual([]);

    standAtNode(bridge, 'alan');
    const witnesses = bridge.observeAction('chop');
    expect(witnesses).toContain('alan');
    expect(bridge.rumors().some((rumor) => rumor.claim.includes('砍'))).toBe(true);
  });
});

describe('M05 错投的信接入', () => {
  it('lists three letters on day 5 and branches on deliver or open', () => {
    const bridge = makeBridge();
    expect(bridge.lettersToday()).toHaveLength(0);
    bridge.state.day = 5;
    const letters = bridge.lettersToday();
    expect(letters).toHaveLength(3);
    expect(bridge.pendingLetters()).toHaveLength(3);

    const toDeliver = letters[0];
    const delivered = bridge.deliverLetter(toDeliver.id);
    expect(delivered.ok).toBe(true);
    expect(bridge.state.npcs[toDeliver.to].hearts).toBe(1);
    expect(bridge.memory()[toDeliver.to].pinned.some((event) => event.text.includes('错投的信'))).toBe(true);
    expect(bridge.deliverLetter(toDeliver.id).ok).toBe(false);
    expect(bridge.deliverLetter('missing').ok).toBe(false);

    const toOpen = letters[1];
    const opened = bridge.openLetter(toOpen.id);
    expect(opened.ok).toBe(true);
    expect(opened.message).toContain(toOpen.secret);
    expect(bridge.rumors().some((rumor) => rumor.id === `letter_rumor_${toOpen.id}`)).toBe(true);
    expect(bridge.openLetter(toOpen.id).ok).toBe(false);
    expect(bridge.openLetter('missing').ok).toBe(false);
    expect(bridge.pendingLetters()).toHaveLength(1);
  });
});

describe('M12 / M13 / M16 日切接入', () => {
  it('computes reputation, verdict and newspaper on sleep', () => {
    const bridge = makeBridge();
    bridge.seedRumor({
      id: 'r1',
      subject: 'player',
      claim: '你把桥卖了',
      detail: {},
      valence: -1,
      origin: 'observed',
      source: 'alan',
      confidence: 0.9,
    });
    bridge.remember('alan', 'gift_correct', '农场主送了阿岚一份礼', ['player'], 1);
    const report = bridge.sleep();
    expect(report.verdict.length).toBeGreaterThan(0);
    expect(report.verdict).toBe(bridge.sleepVerdictLine());
    expect(bridge.reputation().day).toBe(2);
    expect(bridge.evaluation().length).toBe(1);
    expect(bridge.evaluationLines()[0]).toContain('你把桥卖了');
    expect(bridge.reputation().truth).toBeGreaterThan(0);

    const page = bridge.newspaper();
    expect(page).not.toBeNull();
    expect(page?.title).toContain('镇报');
    expect(page?.rumor).toContain('你把桥卖了');
    expect(bridge.newspaperText().split('\n')).toHaveLength(4);
  });

  it('keeps both mutated versions visible on the board', () => {
    const bridge = makeBridge();
    bridge.seedRumor({
      id: 'r1',
      subject: 'alan',
      claim: 'alan 赚了一点',
      detail: { degree: '一点' },
      valence: 1,
      origin: 'observed',
      source: 'suhe',
    });
    bridge.observeAction('chop');
    expect(bridge.boardCardRows()[0].card.versions).toHaveLength(1);
    bridge.spreadRumor('r1', 'suhe', 'laomai');
    bridge.sleep();
    const card = bridge.boardCardRows().find((row) => row.card.rumorId === 'r1')!.card;
    expect(card.versions.length).toBeGreaterThanOrEqual(2);
  });
});

describe('M15 离线编年史接入', () => {
  it('summarises missed days on load and marks the log as shown', () => {
    const now = 1_700_000_000_000;
    const bridge = makeBridge();
    bridge.state.savedAt = now - OFFLINE_DAY_MS * 2 - 10;
    const loaded = new SimBridge(JSON.parse(JSON.stringify(bridge.state)), { now: () => now });
    expect(loaded.offlineDays()).toBe(2);
    expect(loaded.offlineLog().days).toBe(2);
    expect(loaded.offlineSummaryLines()).toHaveLength(3);
    expect(loaded.offlineLog().shown).toBe(false);
    loaded.acknowledgeOffline();
    expect(loaded.offlineLog().shown).toBe(true);

    const fresh = new SimBridge(JSON.parse(JSON.stringify(bridge.state)), { now: () => now });
    expect(fresh.offlineDays()).toBe(2);
  });
});

describe('M17 第一夜门廊访客接入', () => {
  it('knocks at 23:00 and branches on listen', () => {
    const bridge = makeBridge();
    expect(bridge.porchWaiting()).toBe(false);
    bridge.state.minutes = 23 * 60;
    expect(bridge.porchWaiting()).toBe(true);
    expect(bridge.porchKnock()).toBe(true);
    expect(bridge.porchKnock()).toBe(false);
    const listened = bridge.porchListen();
    expect(listened.ok).toBe(true);
    expect(bridge.countItem('old_score')).toBe(1);
    expect(bridge.boardTutorial()).toBe(true);
    expect(bridge.rumors().some((rumor) => rumor.id === 'porch_1')).toBe(true);
    expect(bridge.rumors().find((rumor) => rumor.id === 'porch_1')?.confidence).toBe(0.6);
    expect(bridge.porchListen().ok).toBe(false);
    expect(bridge.porchSlip()).toBeNull();
  });

  it('leaves a slip when ignored or when the player sleeps early', () => {
    const ignored = makeBridge();
    ignored.state.minutes = 23 * 60;
    expect(ignored.porchIgnore().ok).toBe(true);
    expect(ignored.porchSlip()?.notes).toHaveLength(3);
    expect(ignored.porchSlip()?.text).toContain('三个音');
    expect(ignored.porchIgnore().ok).toBe(false);
    expect(ignored.boardTutorial()).toBe(false);

    const asleep = makeBridge();
    asleep.sleep();
    expect(asleep.state.day).toBe(2);
    expect(asleep.state.porch.choice).toBe('slept');
    expect(asleep.porchSlip()).not.toBeNull();
  });
});
