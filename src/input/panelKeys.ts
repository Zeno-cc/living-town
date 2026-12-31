// 面板（背包 / 对话 / 告示板 / 商店 / 帮助）的键盘逻辑。纯函数式操作 uiState 与 SimBridge。

import { CROPS } from '../sim/constants';
import { RECIPES } from '../sim/gather';
import { VIGIL_PICK, VIGIL_WORDS } from '../sim/rituals';
import { RECORD_IDS } from '../sim/gramophone';
import { WINDOW_STATES } from '../sim/lights';
import { DIALOG_OPTION_COUNT, DIALOG_OPTIONS, optionResponse } from '../ui/dialogueData';
import { itemName, SHOP_SEEDS, type SimBridge } from '../ui/simBridge';
import { bumpUi, closePanel, showToast, uiState } from '../ui/uiState';

export type PanelAction = 'up' | 'down' | 'confirm' | 'cancel' | 'backpack';

export const SHOP_ROW_COUNT = SHOP_SEEDS.length + 1;
export const BOARD_ROW_COUNT = 3;
export const SLOT_ROW_COUNT = 3;

/** 对话选项：委托人身上有进行中的委托时多一行「交付委托」。 */
export function dialogOptions(bridge: SimBridge, npcId: string): string[] {
  const options: string[] = [...DIALOG_OPTIONS];
  if (bridge.questForGiver(npcId)) options.splice(2, 0, '交付委托');
  return options;
}

export function panelRowCount(panel: string, bridge?: SimBridge): number {
  switch (panel) {
    case 'dialog': {
      const npcId = uiState.dialog?.npcId;
      return bridge && npcId ? dialogOptions(bridge, npcId).length : DIALOG_OPTION_COUNT;
    }
    case 'shop':
      return SHOP_ROW_COUNT;
    case 'board':
      return BOARD_ROW_COUNT;
    case 'slots':
      return SLOT_ROW_COUNT;
    case 'craft':
      return RECIPES.length + 1;
    case 'fund':
      return 4;
    case 'lantern':
      return bridge?.lantern ? lanternChoices(bridge).length : 1;
    case 'feast':
      return 2;
    case 'vigil':
      return VIGIL_WORDS.length;
    case 'record':
      return RECORD_IDS.length + 1;
    default:
      return 1;
  }
}

/** 夏至河灯：候选音 = 动机里出现过的半音，升序排列。 */
export function lanternChoices(bridge: SimBridge): number[] {
  const notes = bridge.lantern?.notes ?? [];
  return Array.from(new Set(notes)).sort((a, b) => a - b);
}

export function mapRowText(map: ReturnType<SimBridge['seenWindows']>): string[] {
  if (map.length === 0) return ['今天还没看到谁家的窗灯'];
  return map.map((w) => `${w.npcId} · 窗灯：${WINDOW_STATES[w.state]?.name ?? '暗'}（${w.status}）`);
}

export function craftRowText(index: number, bridge: SimBridge): string {
  const recipe = RECIPES[index];
  if (!recipe) return '关闭';
  const need = recipe.inputs
    .map((input) => `${bridge.itemLabel(input.item)}×${input.count}`)
    .join(' + ');
  return `${recipe.name} = ${need}`;
}

export function fundRowText(index: number, bridge: SimBridge): string {
  const rows = bridge.ledger();
  const row = rows[index];
  if (!row) return '关闭';
  if (row.built) return `${row.name} · 已建成`;
  return `${row.name} ${row.donated}/${row.cost} · ${row.summary}`;
}

export function recordRowText(index: number, bridge: SimBridge): string {
  const id = RECORD_IDS[index];
  if (!id) return '关闭';
  const collected = bridge.collectedRecords().includes(id);
  const current = bridge.currentRecord().id === id;
  return `${bridge.records()[index].name} · ${collected ? '已收藏' : '未收藏'}${current ? ' · 正在放' : ''}`;
}

function confirmCraft(bridge: SimBridge, now: number): void {
  if (uiState.cursor >= RECIPES.length) {
    closePanel();
    return;
  }
  const result = bridge.craft(RECIPES[uiState.cursor].id);
  showToast(result.message, now);
}

function confirmFund(bridge: SimBridge, now: number): void {
  const row = bridge.ledger()[uiState.cursor];
  if (!row) {
    closePanel();
    return;
  }
  const result = bridge.donate(row.id, 50);
  showToast(result.message, now);
}

function confirmLantern(bridge: SimBridge, now: number): void {
  if (!bridge.lantern) {
    closePanel();
    return;
  }
  const choices = lanternChoices(bridge);
  const semitone = choices[uiState.cursor] ?? 0;
  const result = bridge.lanternPress(semitone);
  showToast(result.message, now);
  if (!bridge.lantern) {
    closePanel();
  }
}

function confirmFeast(bridge: SimBridge, now: number): void {
  if (uiState.cursor === 1) {
    closePanel();
    return;
  }
  const seated = bridge.autoSeatFeast();
  showToast(seated.message, now);
  if (seated.ok) {
    const result = bridge.settleFeast();
    showToast(result.message, now);
    closePanel();
  }
}

function confirmVigil(bridge: SimBridge, now: number): void {
  const word = VIGIL_WORDS[uiState.cursor];
  if (!word) return;
  if (!uiState.vigilPicked.includes(word) && uiState.vigilPicked.length < VIGIL_PICK) {
    uiState.vigilPicked.push(word);
  }
  bumpUi();
  if (uiState.vigilPicked.length < VIGIL_PICK) return;
  const outcome = bridge.answerVigil(uiState.vigilPicked.slice());
  showToast(outcome.message, now);
  if (outcome.ok) closePanel();
}

function confirmRecord(bridge: SimBridge, now: number): void {
  const id = RECORD_IDS[uiState.cursor];
  if (!id) {
    closePanel();
    return;
  }
  const result = bridge.switchRecord(id);
  showToast(result.message, now);
}

function moveCursor(delta: number, bridge?: SimBridge): void {
  const count = panelRowCount(uiState.panel, bridge);
  uiState.cursor = (uiState.cursor + delta + count) % count;
  bumpUi();
}

/** 告示板行文案：两槽委托（接取 → 进行中 → 可交付 → 已完成）+ 关闭。 */
export function boardRowText(index: number, bridge: SimBridge): string {
  const slots = bridge.boardSlots();
  if (index >= slots.length + 1 && index >= BOARD_ROW_COUNT - 1) return '关闭';
  const id = slots[index] ?? 'board_1';
  if (index >= slots.length) return '关闭';
  const info = bridge.boardQuestInfo(id);
  if (info.status === 'done') return `已完成：${info.title}`;
  const progress = `${itemName(info.item)} ${Math.min(info.have, info.count)}/${info.count}`;
  if (info.status === 'active') {
    return info.canTurnIn
      ? `交付委托：${info.title}（${progress}）`
      : `进行中：${info.title}（${progress}）`;
  }
  return `接取委托：${info.title}`;
}

export function slotRowText(index: number, bridge: SimBridge): string {
  const summary = bridge.slotSummaryAt(index);
  const current = bridge.slot === index ? '（当前）' : '';
  if (summary.day === null) return `存档槽 ${index + 1}${current} · 空`;
  return `存档槽 ${index + 1}${current} · 第 ${summary.day} 天 · ${summary.gold} 金币`;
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
  const labels = dialogOptions(bridge, dialog.npcId);
  const label = labels[cursor] ?? '';
  if (label === '自由输入…') {
    uiState.inputMode = true;
    uiState.inputText = '';
    bumpUi();
    return;
  }
  if (label === '先走了') {
    closePanel();
    return;
  }
  if (label === '交付委托') {
    const result = bridge.turnInFromGiver(dialog.npcId);
    dialog.line = result.message;
    showToast(result.message, now);
    uiState.cursor = 0;
    bumpUi();
    return;
  }
  if (label === '送点东西') {
    const result = bridge.giveGiftFromDialog(dialog.npcId);
    dialog.line = result.message;
    showToast(result.message, now);
    uiState.cursor = 0;
    bumpUi();
    return;
  }
  const rumor = bridge.rumors()[0];
  dialog.line = rumor
    ? bridge.npcLine(dialog.npcId, 'inform', {
        rumor: {
          subject: rumor.subject,
          claim: rumor.claim,
          confidence: rumor.confidence,
        },
      })
    : optionResponse(dialog.npcId, 0, bridge.state);
  uiState.cursor = 0;
  bumpUi();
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
  const slots = bridge.boardSlots();
  if (uiState.cursor >= slots.length) {
    closePanel();
    return;
  }
  const id = slots[uiState.cursor] ?? 'board_1';
  const info = bridge.boardQuestInfo(id);
  if (info.status === 'done') {
    showToast('这条委托已经完成了', now);
    return;
  }
  const result =
    info.status === 'active' ? bridge.turnInBoardQuest(id) : bridge.acceptBoardQuest(id);
  showToast(result.message, now);
}

function confirmSlots(bridge: SimBridge, now: number): void {
  const result = bridge.switchSlot(uiState.cursor);
  showToast(result.message, now);
  if (result.ok) {
    uiState.pendingReload = true;
    closePanel();
  }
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
    if (uiState.panel === 'backpack' || uiState.panel === 'help' || uiState.panel === 'slots') {
      closePanel();
    }
    return;
  }
  switch (uiState.panel) {
    case 'dialog':
      if (action === 'up') moveCursor(-1, bridge);
      else if (action === 'down') moveCursor(1, bridge);
      else if (action === 'confirm') confirmDialog(bridge, now);
      break;
    case 'shop':
      if (action === 'up') moveCursor(-1, bridge);
      else if (action === 'down') moveCursor(1, bridge);
      else if (action === 'confirm') confirmShop(bridge, now);
      break;
    case 'board':
      if (action === 'up') moveCursor(-1, bridge);
      else if (action === 'down') moveCursor(1, bridge);
      else if (action === 'confirm') confirmBoard(bridge, now);
      break;
    case 'slots':
      if (action === 'up') moveCursor(-1, bridge);
      else if (action === 'down') moveCursor(1, bridge);
      else if (action === 'confirm') confirmSlots(bridge, now);
      break;
    case 'map':
      if (action === 'confirm') closePanel();
      break;
    case 'craft':
      if (action === 'up') moveCursor(-1, bridge);
      else if (action === 'down') moveCursor(1, bridge);
      else if (action === 'confirm') confirmCraft(bridge, now);
      break;
    case 'fund':
      if (action === 'up') moveCursor(-1, bridge);
      else if (action === 'down') moveCursor(1, bridge);
      else if (action === 'confirm') confirmFund(bridge, now);
      break;
    case 'lantern':
      if (action === 'up') moveCursor(-1, bridge);
      else if (action === 'down') moveCursor(1, bridge);
      else if (action === 'confirm') confirmLantern(bridge, now);
      break;
    case 'feast':
      if (action === 'up') moveCursor(-1, bridge);
      else if (action === 'down') moveCursor(1, bridge);
      else if (action === 'confirm') confirmFeast(bridge, now);
      break;
    case 'vigil':
      if (action === 'up') moveCursor(-1, bridge);
      else if (action === 'down') moveCursor(1, bridge);
      else if (action === 'confirm') confirmVigil(bridge, now);
      break;
    case 'record':
      if (action === 'up') moveCursor(-1, bridge);
      else if (action === 'down') moveCursor(1, bridge);
      else if (action === 'confirm') confirmRecord(bridge, now);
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
