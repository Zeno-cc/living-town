import { beforeEach, describe, expect, it } from 'vitest';
import { boardRowText, dialogOptions, handlePanelKey } from '../../src/input/panelKeys';
import { SimBridge } from '../../src/ui/simBridge';
import { openPanel, resetUiState, uiState } from '../../src/ui/uiState';

function makeBridge(): SimBridge {
  return SimBridge.createNew(() => 1_700_000_000_000, { seed: 42, start: { x: 8, y: 52 } });
}

describe('对话与告示板 UI 动词', () => {
  let bridge: SimBridge;

  beforeEach(() => {
    resetUiState();
    bridge = makeBridge();
  });

  it('对话里送礼扣物品并加好感', () => {
    bridge.addItem('parsnip', 1);
    uiState.dialog = { npcId: 'alan', line: '' };
    openPanel('dialog');
    uiState.cursor = 1;
    handlePanelKey('confirm', bridge, 0);
    expect(bridge.countItem('parsnip')).toBe(0);
    expect(bridge.state.npcs.alan?.hearts).toBe(2);
    expect(uiState.dialog?.line).toContain('阿岚');
    expect(uiState.panel).toBe('dialog');
  });

  it('背包没东西时送礼给出失败提示', () => {
    uiState.dialog = { npcId: 'alan', line: '' };
    openPanel('dialog');
    uiState.cursor = 1;
    handlePanelKey('confirm', bridge, 0);
    expect(bridge.state.npcs.alan?.hearts ?? 0).toBe(0);
    expect(uiState.dialog?.line).toContain('没有');
  });

  it('告示板接取 → 交付，扣作物并给金币', () => {
    openPanel('board');
    expect(boardRowText(0, bridge)).toContain('接取委托');
    handlePanelKey('confirm', bridge, 0);
    expect(bridge.boardQuestInfo().status).toBe('active');
    expect(boardRowText(0, bridge)).toContain('进行中');

    bridge.addItem('parsnip', 2);
    expect(boardRowText(0, bridge)).toContain('交付委托');
    const gold = bridge.state.gold;
    handlePanelKey('confirm', bridge, 0);
    expect(bridge.boardQuestInfo().status).toBe('done');
    expect(bridge.countItem('parsnip')).toBe(0);
    expect(bridge.state.gold).toBe(gold + 80);
    expect(boardRowText(0, bridge)).toContain('已完成');
  });

  it('委托人对话里出现并执行交付委托', () => {
    openPanel('board');
    handlePanelKey('confirm', bridge, 0);
    bridge.addItem('parsnip', 2);
    uiState.dialog = { npcId: 'laomai', line: '' };
    openPanel('dialog');
    const options = dialogOptions(bridge, 'laomai');
    expect(options).toContain('交付委托');
    uiState.cursor = options.indexOf('交付委托');
    handlePanelKey('confirm', bridge, 0);
    expect(bridge.boardQuestInfo().status).toBe('done');
    expect(bridge.state.npcs.laomai?.hearts).toBe(1);
    expect(uiState.dialog?.line).toContain('交付了委托');
  });
});
