// 面板（背包 / 对话 / 告示板 / 商店 / 帮助）的键盘逻辑。纯函数式操作 uiState 与 SimBridge。

import { CROPS } from '../sim/constants';
import {
  DIALOG_OPTION_COUNT,
  npcName,
  optionResponse,
} from '../ui/dialogueData';
import { SHOP_SEEDS, type SimBridge } from '../ui/simBridge';
import { bumpUi, closePanel, showToast, uiState } from '../ui/uiState';

export type PanelAction = 'up' | 'down' | 'confirm' | 'cancel' | 'backpack';

export const SHOP_ROW_COUNT = SHOP_SEEDS.length + 1;
export const BOARD_ROW_COUNT = 2;

export function panelRowCount(panel: string): number {
  switch (panel) {
    case 'dialog':
      return DIALOG_OPTION_COUNT;
    case 'shop':
      return SHOP_ROW_COUNT;
    case 'board':
      return BOARD_ROW_COUNT;
    default:
      return 1;
  }
}

function moveCursor(delta: number): void {
  const count = panelRowCount(uiState.panel);
  uiState.cursor = (uiState.cursor + delta + count) % count;
  bumpUi();
}

function confirmDialog(bridge: SimBridge, now: number): void {
  const dialog = uiState.dialog;
  if (!dialog) {
    closePanel();
    return;
  }
  if (uiState.inputMode) {
    const text = uiState.inputText.trim();
    dialog.line = `（自由输入占位）「${text || '……'}」`;
    uiState.inputMode = false;
    uiState.inputText = '';
    uiState.cursor = DIALOG_OPTION_COUNT - 1;
    bridge.state.flags['last_free_input'] = 1;
    bumpUi();
    return;
  }
  const cursor = uiState.cursor;
  if (cursor === DIALOG_OPTION_COUNT - 1) {
    uiState.inputMode = true;
    uiState.inputText = '';
    bumpUi();
    return;
  }
  if (cursor === 2) {
    closePanel();
    return;
  }
  if (cursor === 0) {
    const rumor = bridge.rumors()[0];
    dialog.line = rumor
      ? bridge.npcLine(dialog.npcId, 'inform', {
          rumor: {
            subject: rumor.subject,
            claim: rumor.claim,
            confidence: rumor.confidence,
          },
        })
      : optionResponse(dialog.npcId, cursor, bridge.state);
  } else {
    dialog.line = optionResponse(dialog.npcId, cursor, bridge.state);
  }
  uiState.cursor = 0;
  bumpUi();
  if (cursor === 1) {
    showToast(`${npcName(dialog.npcId)}收下了礼物（占位）`, now);
  }
}

function confirmShop(bridge: SimBridge, now: number): void {
  const cursor = uiState.cursor;
  if (cursor >= SHOP_SEEDS.length) {
    closePanel();
    return;
  }
  const crop = SHOP_SEEDS[cursor];
  const result = bridge.buySeed(crop);
  showToast(result.message, now);
}

function confirmBoard(bridge: SimBridge, now: number): void {
  if (uiState.cursor === 1) {
    closePanel();
    return;
  }
  const result = bridge.acceptBoardQuest('board_1');
  showToast(result.message, now);
}

export function handlePanelKey(
  action: PanelAction,
  bridge: SimBridge,
  now: number,
): void {
  if (uiState.panel === 'none') return;
  if (action === 'cancel') {
    if (uiState.inputMode) {
      uiState.inputMode = false;
      uiState.inputText = '';
      bumpUi();
      return;
    }
    closePanel();
    return;
  }
  if (action === 'backpack') {
    if (uiState.panel === 'backpack' || uiState.panel === 'help') closePanel();
    return;
  }
  switch (uiState.panel) {
    case 'dialog':
      if (action === 'up') moveCursor(-1);
      else if (action === 'down') moveCursor(1);
      else if (action === 'confirm') confirmDialog(bridge, now);
      break;
    case 'shop':
      if (action === 'up') moveCursor(-1);
      else if (action === 'down') moveCursor(1);
      else if (action === 'confirm') confirmShop(bridge, now);
      break;
    case 'board':
      if (action === 'up') moveCursor(-1);
      else if (action === 'down') moveCursor(1);
      else if (action === 'confirm') confirmBoard(bridge, now);
      break;
    case 'backpack':
    case 'help':
      if (action === 'confirm') closePanel();
      break;
    default:
      closePanel();
  }
}

/** 自由输入模式下的字符输入（WorldScene 的 keydown 回调调用）。 */
export function handleTextKey(key: string): boolean {
  if (!uiState.inputMode) return false;
  if (key === 'Backspace') {
    uiState.inputText = uiState.inputText.slice(0, -1);
    bumpUi();
    return true;
  }
  if (key === 'Enter') {
    bumpUi();
    return true;
  }
  if (key.length === 1 && uiState.inputText.length < 40) {
    uiState.inputText += key;
    bumpUi();
    return true;
  }
  return false;
}

/** 商店行文案（UIScene 渲染用，也方便单测）。 */
export function shopRowText(index: number, bridge: SimBridge): string {
  if (index >= SHOP_SEEDS.length) return '离开商店';
  const crop = SHOP_SEEDS[index];
  const def = CROPS[crop];
  return `${def.name}种子  ${def.seedPrice} 金币（已有 ${bridge.countItem(`${crop}_seed`)}）`;
}
