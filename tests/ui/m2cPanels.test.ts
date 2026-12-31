import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFENSE_OPTION,
  dialogOptions,
  handlePanelKey,
  panelRowCount,
} from '../../src/input/panelKeys';
import type { ClientChatRequest, ClientReply, LlmClientLike } from '../../src/ai/apiClient';
import { SimBridge } from '../../src/ui/simBridge';
import { openPanel, resetUiState, uiState } from '../../src/ui/uiState';

function makeBridge(llm?: LlmClientLike): SimBridge {
  return SimBridge.createNew(() => 1_700_000_000_000, {
    seed: 42,
    start: { x: 8, y: 52 },
    ...(llm ? { llm } : {}),
  });
}

const FAKE_REPLY: ClientReply = {
  say: '收到。',
  intent: 'greet',
  affect: 'warm',
  remember: [],
  rumor: null,
  promise: null,
  defense: null,
};

describe('M2c 对话面板', () => {
  let bridge: SimBridge;

  beforeEach(() => {
    resetUiState();
  });

  it('shows three template commitment buttons when no LLM is configured', () => {
    bridge = makeBridge();
    const options = dialogOptions(bridge, 'alan');
    expect(options.filter((option) => option.startsWith('承诺：'))).toHaveLength(3);
    uiState.dialog = { npcId: 'alan', line: '' };
    openPanel('dialog');
    uiState.cursor = options.findIndex((option) => option.startsWith('承诺：'));
    const before = bridge.pendingCommitments().length;
    handlePanelKey('confirm', bridge, 0);
    expect(bridge.pendingCommitments().length).toBe(before + 1);
    expect(uiState.dialog?.line).toContain('记下了');
  });

  it('offers fulfillment when a commitment is due and grants hearts', () => {
    bridge = makeBridge();
    bridge.makeTemplateCommitment('alan', 0);
    bridge.state.day = 2;
    bridge.addItem('potato', 1);
    uiState.dialog = { npcId: 'alan', line: bridge.commitmentDueLine('alan') ?? '' };
    openPanel('dialog');
    const options = dialogOptions(bridge, 'alan');
    const index = options.findIndex((option) => option.startsWith('履行承诺：'));
    expect(index).toBeGreaterThan(-1);
    uiState.cursor = index;
    handlePanelKey('confirm', bridge, 0);
    expect(bridge.state.commitments[0].state).toBe('fulfilled');
    expect(uiState.dialog?.line).toContain('交给了');
  });

  it('offers a story resolution option once three beats are done', () => {
    bridge = makeBridge();
    bridge.advanceStoryEvent({ type: 'rumor', claim: '石三反对修桥', day: 1 });
    bridge.advanceStoryEvent({ type: 'night_secret', npcId: 'baizhi', day: 2 });
    bridge.advanceStoryEvent({ type: 'talk', npcId: 'shisan', day: 3 });
    uiState.dialog = { npcId: 'shisan', line: '' };
    openPanel('dialog');
    const options = dialogOptions(bridge, 'shisan');
    const index = options.findIndex((option) => option.startsWith('了结主线·'));
    expect(index).toBeGreaterThan(-1);
    uiState.cursor = index;
    handlePanelKey('confirm', bridge, 0);
    expect(bridge.state.story.main.A.done).toBe(true);
  });

  it('asks town people and seeds the bridge rumor', () => {
    bridge = makeBridge();
    uiState.dialog = { npcId: 'alan', line: '' };
    openPanel('dialog');
    const options = dialogOptions(bridge, 'alan');
    uiState.cursor = options.indexOf('问问镇上的事');
    handlePanelKey('confirm', bridge, 0);
    expect(bridge.state.rumors.some((rumor) => rumor.claim.includes('修桥'))).toBe(true);
    expect(bridge.state.story.main.A.beats).toBe(1);
  });

  it('opens defense input only when a bad rumor is held and applies the result', async () => {
    bridge = makeBridge({ configured: false, chat: async () => ({ ok: false, reason: 'unconfigured' }) });
    bridge.seedRumor({
      id: 'bad_player',
      subject: 'player',
      claim: '农场主偷了大家的地',
      valence: -1,
      origin: 'inferred',
      source: 'alan',
      confidence: 0.8,
    });
    uiState.dialog = { npcId: 'alan', line: '' };
    openPanel('dialog');
    const options = dialogOptions(bridge, 'alan');
    const index = options.indexOf(DEFENSE_OPTION);
    expect(index).toBeGreaterThan(-1);
    uiState.cursor = index;
    handlePanelKey('confirm', bridge, 0);
    expect(uiState.inputMode).toBe(true);
    expect(uiState.inputPurpose).toBe('defense');
    uiState.inputText = '我没有';
    handlePanelKey('confirm', bridge, 0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(bridge.state.defense.log).toHaveLength(1);
    expect(uiState.inputMode).toBe(false);
  });

  it('runs free input through the LLM client and writes the reply back', async () => {
    const requests: ClientChatRequest[] = [];
    const llm: LlmClientLike = {
      configured: true,
      chat: async (request) => {
        requests.push(request);
        return { ok: true, reply: FAKE_REPLY, cacheHit: false };
      },
    };
    bridge = makeBridge(llm);
    uiState.dialog = { npcId: 'alan', line: '' };
    openPanel('dialog');
    const options = dialogOptions(bridge, 'alan');
    uiState.cursor = options.indexOf('自由输入…');
    handlePanelKey('confirm', bridge, 0);
    expect(uiState.inputMode).toBe(true);
    expect(uiState.inputPurpose).toBe('free');
    uiState.inputText = '你好';
    handlePanelKey('confirm', bridge, 0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(requests).toHaveLength(1);
    expect(bridge.llmUsed()).toBe(1);
    expect(uiState.dialog?.line).toBe('收到。');
  });

  it('draws story panel rows and closes on confirm', () => {
    bridge = makeBridge();
    openPanel('story');
    expect(panelRowCount('story', bridge)).toBe(1);
    handlePanelKey('confirm', bridge, 0);
    expect(uiState.panel).toBe('none');
  });
});
