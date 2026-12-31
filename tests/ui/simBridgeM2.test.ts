import { describe, expect, it } from 'vitest';
import { SimBridge } from '../../src/ui/simBridge';
import { gatherSpots } from '../../src/sim/gather';
import { VIGIL_WORDS } from '../../src/sim/rituals';

function makeBridge(seed = 42): SimBridge {
  return SimBridge.createNew(() => 1_700_000_000_000, { seed, start: { x: 8, y: 52 } });
}

describe('M09 年历与性格', () => {
  it('exposes the year calendar and trait-driven tastes and motifs', () => {
    const bridge = makeBridge();
    expect(bridge.calendarLines()[0]).toMatch(/今年：/);
    expect(bridge.npcTraits('zhoutang')).toHaveLength(3);
    expect(bridge.npcTraits('nobody')).toEqual([]);
    expect(bridge.npcTastes('alan')?.loves.length).toBeGreaterThan(0);
    expect(bridge.npcTastes('nobody')).toBeNull();
    expect(bridge.npcMotif('alan')).toHaveLength(3);
    expect(bridge.npcMotif('nobody')).toEqual([0, 4, 7]);
    expect(bridge.npcMotifHz('alan')).toHaveLength(3);
    expect(bridge.traitFlavor('alan')).toContain('阿岚');
    expect(bridge.traitFlavor('nobody')).toBe('');
  });

  it('uses flipped tastes in gifts', () => {
    const bridge = makeBridge();
    bridge.addItem('parsnip', 2);
    const result = bridge.giveGift('alan', 'parsnip');
    expect(result.ok).toBe(true);
    expect(bridge.state.npcs.alan.hearts).toBeGreaterThan(0);
  });
});

describe('采集 / 钓鱼 / 制作接线', () => {
  it('gathers from today spots and reports failures', () => {
    const bridge = makeBridge();
    const spot = bridge.gatherSpotsHere().find((s) => !s.night)!;
    expect(bridge.gatherAt(spot.x, spot.y).ok).toBe(true);
    expect(bridge.gatherAt(spot.x, spot.y).ok).toBe(false);
    expect(bridge.gatherAt(0, 0).ok).toBe(false);
    expect(bridge.itemLabel('wild_mint')).toBe('野薄荷');
    expect(bridge.itemLabel('parsnip_seed')).toBe('防风草种子');
    expect(bridge.itemLabel('parsnip')).toBe('防风草');
    expect(bridge.itemLabel('herb_salve')).toBe('草药膏');
    expect(bridge.itemLabel('moon_tea')).toBe('月光茶');
    expect(bridge.itemLabel('berry_jam')).toBe('果酱');
    expect(bridge.itemLabel('odd')).toBe('odd');
    expect(bridge.itemValue('wild_mint')).toBe(15);
  });

  it('fishes only at the river with enough energy', () => {
    const bridge = makeBridge();
    expect(bridge.startFishing().ok).toBe(false);
    bridge.switchRegion('river');
    expect(bridge.startFishing().ok).toBe(true);
    expect(bridge.startFishing().ok).toBe(false);
    bridge.fishingTick(100);
    expect(bridge.fishingInZone()).toBe(false);
    const session = bridge.fishing!;
    session.cursor = session.zoneStart + 0.01;
    expect(bridge.fishingReel().ok).toBe(true);
    expect(bridge.fishingReel().ok).toBe(false);
    bridge.state.energy = 0;
    expect(bridge.startFishing().ok).toBe(false);
  });

  it('crafts recipes through the bridge', () => {
    const bridge = makeBridge();
    expect(bridge.recipes().length).toBe(3);
    bridge.addItem('wild_mint', 2);
    bridge.addItem('resin', 1);
    expect(bridge.craft('herb_salve').ok).toBe(true);
    expect(bridge.craft('herb_salve').ok).toBe(false);
  });
});

describe('M04 深夜班次接线', () => {
  it('only offers night shifts after 22:00 on day 2', () => {
    const bridge = makeBridge();
    bridge.state.day = 2;
    bridge.state.minutes = 21 * 60;
    expect(bridge.nightActive()).toBe(false);
    expect(bridge.nightWorkers()).toEqual([]);
    bridge.state.minutes = 23 * 60;
    expect(bridge.nightActive()).toBe(true);
    expect(bridge.nightWorkers()).toEqual(['age', 'linyan', 'baizhi']);
    expect(bridge.isNightWorker('age')).toBe(true);
    expect(bridge.isNightWorker('alan')).toBe(false);
    expect(bridge.nightSecret('alan').ok).toBe(false);
    expect(bridge.nightSecret('age').ok).toBe(true);
    expect(bridge.nightSecret('age').ok).toBe(false);
  });
});

describe('M06 窗灯接线', () => {
  it('tracks the window state of every home the player has seen', () => {
    const bridge = makeBridge();
    expect(bridge.seenWindow('alan')).toBeNull();
    const code = bridge.seeWindow('alan');
    expect(code).toBe(bridge.windowState('alan'));
    expect(bridge.seenWindows()).toHaveLength(1);
    expect(bridge.windowLabel(code).length).toBeGreaterThan(0);
  });
});

describe('M07 共建基金接线', () => {
  it('donates on ledger day and reports community score', () => {
    const bridge = makeBridge();
    expect(bridge.ledgerOpen()).toBe(false);
    expect(bridge.ledger()).toHaveLength(3);
    expect(bridge.canDonate('lamps')).toBe(false);
    expect(bridge.donate('lamps', 50).ok).toBe(false);
    bridge.state.day = 28;
    bridge.state.gold = 500;
    expect(bridge.ledgerOpen()).toBe(true);
    expect(bridge.donate('lamps', 50).ok).toBe(true);
    expect(bridge.donate('lamps', 200).ok).toBe(true);
    expect(bridge.isBuilt('lamps')).toBe(true);
    expect(bridge.fundBuilt()).toEqual(['lamps']);
    expect(bridge.communityScore()).toBeGreaterThanOrEqual(0);
  });
});

describe('M08 四季仪式接线', () => {
  it('runs the summer lantern ritual', () => {
    const bridge = makeBridge();
    expect(bridge.festivalKind()).toBeNull();
    expect(bridge.startLantern('alan').ok).toBe(false);
    bridge.state.day = 35;
    bridge.state.minutes = 10 * 60;
    expect(bridge.festivalKind()).toBe('summer_lantern');
    expect(bridge.clockPaused()).toBe(true);
    expect(bridge.startLantern('alan').ok).toBe(true);
    const notes = bridge.lantern!.notes;
    expect(bridge.lanternPress(notes[0] + 99).ok).toBe(false);
    expect(bridge.lanternPress(notes[0]).ok).toBe(true);
    expect(bridge.lanternPress(notes[1]).ok).toBe(true);
    const done = bridge.lanternPress(notes[2]);
    expect(done.ok).toBe(true);
    expect(bridge.festivalDoneToday()).toBe(true);
  });

  it('runs the autumn feast ritual', () => {
    const bridge = makeBridge();
    expect(bridge.startFeast().ok).toBe(false);
    bridge.state.day = 63;
    bridge.state.minutes = 10 * 60;
    expect(bridge.startFeast().ok).toBe(true);
    expect(bridge.seatGuest('alan', 0).ok).toBe(true);
    expect(bridge.seatGuest('suhe', 0).ok).toBe(false);
    expect(bridge.seatGuest('suhe', 99).ok).toBe(false);
    expect(bridge.seatGuest('suhe', 1).ok).toBe(true);
    expect(bridge.feastCheck().ok).toBe(false);
    expect(bridge.autoSeatFeast().ok).toBe(true);
    expect(bridge.feastCheck().ok).toBe(true);
    const settled = bridge.settleFeast();
    expect(settled.ok).toBe(true);
    expect(bridge.festivalDoneToday()).toBe(true);
    expect(bridge.settleFeast().ok).toBe(false);
  });

  it('runs the winter vigil with three chosen words', () => {
    const bridge = makeBridge();
    expect(bridge.startVigil().ok).toBe(false);
    expect(bridge.answerVigil(['a', 'b', 'c']).ok).toBe(false);
    bridge.state.day = 91;
    bridge.state.minutes = 10 * 60;
    expect(bridge.startVigil().ok).toBe(true);
    expect(bridge.vigilWords()).toHaveLength(12);
    expect(bridge.vigilWords()[0].length).toBeGreaterThan(0);
    const bad = bridge.answerVigil(['记得']);
    expect(bad.ok).toBe(false);
    const ok = bridge.answerVigil([VIGIL_WORDS[0], VIGIL_WORDS[1], VIGIL_WORDS[2]]);
    expect(ok.ok).toBe(true);
    expect(bridge.festivalDoneToday()).toBe(true);
  });
});

describe('M14 留声机接线', () => {
  it('collects and switches records, and exposes the BGM layer', () => {
    const bridge = makeBridge();
    expect(bridge.records()).toHaveLength(4);
    expect(bridge.currentRecord().id).toBe('spring');
    expect(bridge.switchRecord('winter').ok).toBe(false);
    expect(bridge.collectRecord('winter')).toBe(true);
    expect(bridge.collectRecord('winter')).toBe(false);
    expect(bridge.switchRecord('winter').ok).toBe(true);
    expect(bridge.recordTopics()).toEqual(bridge.currentRecord().topics);
    expect(bridge.bgm().layer).toBe('bass');
  });
});

describe('节日时间暂停覆盖四季', () => {
  it('pauses summer, autumn and winter festivals between 10:00 and 16:00', () => {
    for (const day of [35, 63, 91]) {
      const bridge = makeBridge();
      bridge.state.day = day;
      bridge.state.minutes = 11 * 60;
      expect(bridge.clockPaused()).toBe(true);
      bridge.state.minutes = 17 * 60;
      expect(bridge.clockPaused()).toBe(false);
    }
  });

  it('keeps gather spots consistent with the sim module', () => {
    const bridge = makeBridge();
    expect(bridge.gatherSpotsHere()).toEqual(gatherSpots(42, 1, 'farm'));
  });
});
