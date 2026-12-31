// 面板（背包 / 对话 / 告示板 / 商店 / 帮助）的键盘逻辑。纯函数式操作 uiState 与 SimBridge。

import { CROPS } from '../sim/constants';
import { RECIPES } from '../sim/gather';
import { VIGIL_PICK, VIGIL_WORDS } from '../sim/rituals';
import { RECORD_IDS } from '../sim/gramophone';
import { WINDOW_STATES } from '../sim/lights';
import { DIALOG_OPTION_COUNT, optionResponse } from '../ui/dialogueData';
import { itemName, SHOP_SEEDS, type SimBridge } from '../ui/simBridge';
import { bumpUi, closePanel, showToast, uiState } from '../ui/uiState';
import { copyShareCard, downloadShareCard } from '../ui/shareCard';
import { boardQuestionLabel, boardRows } from '../sim/board';

export type PanelAction = 'up' | 'down' | 'confirm' | 'cancel' | 'backpack';

export const SHOP_ROW_COUNT = SHOP_SEEDS.length + 1;
export const BOARD_ROW_COUNT = 3;
export const SLOT_ROW_COUNT = 3;
export const NEWSPAPER_ROW_COUNT = 3;
export const PORCH_ROW_COUNT = 2;

export const DEFENSE_OPTION = '辩解…';
export const ASK_OPTION = '问问镇上的事';
export const GIFT_OPTION = '送点东西';
export const LEAVE_OPTION = '先走了';
export const FREE_OPTION = '自由输入…';

/** 对话选项：委托 / 辩解 / 承诺 / 主线终局 / 无 LLM 时的 3 个承诺模板。 */
export function dialogOptions(bridge: SimBridge, npcId: string): string[] {
  const options: string[] = [ASK_OPTION, GIFT_OPTION];
  if (bridge.questForGiver(npcId)) options.push('交付委托');
  if (bridge.canDefend(npcId)) options.push(DEFENSE_OPTION);
  const due = bridge.dueCommitment(npcId);
  if (due) options.push(`履行承诺：${bridge.itemLabel(due.item)}`);
  const offer = bridge.storyOffer(npcId);
  if (offer) {
    if (offer.choices.length > 0) {
      for (const choice of offer.choices) options.push(`了结主线·${offer.title}：${choice}`);
    } else {
      options.push(`了结主线·${offer.title}`);
    }
  }
  if (!bridge.llmConfigured()) {
    bridge.templateCommitmentOptions().forEach((row) => {
      options.push(`承诺：${row.template.label}`);
    });
  }
  options.push(LEAVE_OPTION, FREE_OPTION);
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
    case 'testimony': {
      if (!bridge) return 1;
      return boardRows(bridge.state.board).length + bridge.boardQuestions().length + 1;
    }
    case 'newspaper':
      return NEWSPAPER_ROW_COUNT;
    case 'porch':
      return PORCH_ROW_COUNT;
    case 'offline':
      return 1;
    case 'story':
      return 1;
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

/** 口供板行文案：卡片在前，问号在后，最后一行关闭。 */
export function testimonyRowText(index: number, bridge: SimBridge): string {
  const cards = boardRows(bridge.state.board);
  if (index < cards.length) {
    const row = cards[index];
    const pinned = row.card.pinnedTo ?? '未钉';
    const action = row.card.delivered
      ? '已交付'
      : row.card.status === 'verified'
        ? row.card.pinnedTo
          ? '空格 交付'
          : '空格 钉到居民名下'
        : row.card.pinnedTo
          ? '空格 验证'
          : '空格 钉到来源居民名下';
    const versions = row.card.versions.length > 1 ? `（${row.card.versions.length} 个版本）` : '';
    return `${pinned} · ${row.label.split(' · ')[1] ?? row.card.claim}${versions} · ${action}`;
  }
  const questionIndex = index - cards.length;
  const questions = bridge.boardQuestions();
  if (questionIndex < questions.length) return boardQuestionLabel(questions[questionIndex]);
  return '关闭';
}

export function newspaperRowText(index: number, bridge: SimBridge): string {
  const page = bridge.newspaper();
  if (!page) return index === 2 ? '关闭' : `第 ${index === 0 ? '复制' : '下载'}（还没有镇报，睡一觉就有了）`;
  if (index === 0) return `复制分享卡：${page.title}`;
  if (index === 1) return `下载 PNG：${page.title}`;
  return '关闭';
}

export function offlineRowText(bridge: SimBridge): string {
  return bridge.state.offline.lines[0] ?? '回来就好。';
}

export function porchRowText(index: number): string {
  return index === 0 ? '听他说（拿一条流言和一张旧乐谱）' : '不听（门外留下一张纸片）';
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

function confirmTestimony(bridge: SimBridge, now: number): void {
  const cards = boardRows(bridge.state.board);
  if (uiState.cursor < cards.length) {
    const card = cards[uiState.cursor].card;
    if (card.delivered) {
      showToast('这张卡片已经交付过了', now);
      return;
    }
    if (card.status === 'verified' && card.pinnedTo) {
      showToast(bridge.deliverBoardCard(card.id).message, now);
      return;
    }
    if (!card.pinnedTo) {
      showToast(bridge.pinBoardCard(card.id, card.sourceNpc).message, now);
      return;
    }
    showToast(bridge.verifyBoardCard(card.id, card.pinnedTo).message, now);
    return;
  }
  const question = bridge.boardQuestions()[uiState.cursor - cards.length];
  if (question) {
    showToast(bridge.askBoardQuestion(question.id).message, now);
    return;
  }
  closePanel();
}

function confirmNewspaper(bridge: SimBridge, now: number): void {
  const page = bridge.newspaper();
  if (uiState.cursor === 2 || !page) {
    closePanel();
    return;
  }
  if (uiState.cursor === 0) {
    void copyShareCard(page).then((copied) => {
      showToast(copied ? '镇报已复制到剪贴板' : '复制失败，可以改用下载 PNG', now);
    });
    return;
  }
  const saved = downloadShareCard(page);
  showToast(saved ? '镇报已保存为 PNG' : '这台设备存不了图片', now);
}

function confirmOffline(bridge: SimBridge, now: number): void {
  bridge.acknowledgeOffline();
  showToast('回来就好。', now);
  closePanel();
}

function confirmPorch(bridge: SimBridge, now: number): void {
  const result = uiState.cursor === 0 ? bridge.porchListen() : bridge.porchIgnore();
  showToast(result.message, now);
  if (result.ok) {
    const slip = bridge.porchSlip();
    if (slip) showToast(slip.text, now);
    closePanel();
  }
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
  const npcId = dialog.npcId;
  if (uiState.inputMode) {
    const text = uiState.inputText.trim();
    const purpose = uiState.inputPurpose;
    uiState.inputMode = false;
    uiState.inputText = '';
    uiState.inputPurpose = 'free';
    uiState.cursor = 0;
    bumpUi();
    if (text.length === 0) {
      dialog.line = purpose === 'defense' ? '你什么也没说。' : '你把话咽了回去。';
      bumpUi();
      return;
    }
    dialog.line = purpose === 'defense' ? '你在心里掂量着怎么说……' : '你开口了……';
    bumpUi();
    const pending =
      purpose === 'defense'
        ? bridge.defendWithText(npcId, text).then((result) => result.message)
        : bridge.freeTalk(npcId, text).then((reply) => reply.say);
    void pending.then((line) => {
      if (uiState.dialog && uiState.dialog.npcId === npcId) {
        uiState.dialog.line = line;
        showToast(line, now);
        bumpUi();
      }
    });
    return;
  }
  const cursor = uiState.cursor;
  const labels = dialogOptions(bridge, npcId);
  const label = labels[cursor] ?? '';
  if (label === FREE_OPTION) {
    uiState.inputMode = true;
    uiState.inputPurpose = 'free';
    uiState.inputText = '';
    bumpUi();
    return;
  }
  if (label === DEFENSE_OPTION) {
    uiState.inputMode = true;
    uiState.inputPurpose = 'defense';
    uiState.inputText = '';
    bumpUi();
    return;
  }
  if (label === LEAVE_OPTION) {
    closePanel();
    return;
  }
  if (label === '交付委托') {
    const result = bridge.turnInFromGiver(npcId);
    dialog.line = result.message;
    showToast(result.message, now);
    uiState.cursor = 0;
    bumpUi();
    return;
  }
  if (label === GIFT_OPTION) {
    const result = bridge.giveGiftFromDialog(npcId);
    dialog.line = result.message;
    showToast(result.message, now);
    uiState.cursor = 0;
    bumpUi();
    return;
  }
  if (label.startsWith('履行承诺：')) {
    const result = bridge.fulfillCommitmentFor(npcId);
    dialog.line = result.message;
    showToast(result.message, now);
    uiState.cursor = 0;
    bumpUi();
    return;
  }
  if (label.startsWith('承诺：')) {
    const templates = bridge.templateCommitmentOptions();
    const templateIndex = templates.findIndex((row) => `承诺：${row.template.label}` === label);
    const result = bridge.makeTemplateCommitment(npcId, templateIndex);
    dialog.line = result.message;
    showToast(result.message, now);
    uiState.cursor = 0;
    bumpUi();
    return;
  }
  if (label.startsWith('了结主线·')) {
    const offer = bridge.storyOffer(npcId);
    if (!offer) {
      dialog.line = '这条主线已经结束了。';
    } else {
      const choiceIndex = offer.choices.findIndex((choice) => label.endsWith(`：${choice}`));
      const result = bridge.resolveStory(npcId, choiceIndex);
      dialog.line = result.message;
      showToast(result.message, now);
    }
    uiState.cursor = 0;
    bumpUi();
    return;
  }
  if (label === ASK_OPTION) {
    const result = bridge.askTown(npcId);
    dialog.line = result.message;
    uiState.cursor = 0;
    bumpUi();
    return;
  }
  const rumor = bridge.rumors()[0];
  dialog.line = rumor
    ? bridge.npcLine(npcId, 'inform', {
        rumor: {
          subject: rumor.subject,
          claim: rumor.claim,
          confidence: rumor.confidence,
        },
      })
    : optionResponse(npcId, 0, bridge.state);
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
    case 'testimony':
      if (action === 'up') moveCursor(-1, bridge);
      else if (action === 'down') moveCursor(1, bridge);
      else if (action === 'confirm') confirmTestimony(bridge, now);
      break;
    case 'newspaper':
      if (action === 'up') moveCursor(-1, bridge);
      else if (action === 'down') moveCursor(1, bridge);
      else if (action === 'confirm') confirmNewspaper(bridge, now);
      break;
    case 'offline':
      if (action === 'confirm') confirmOffline(bridge, now);
      break;
    case 'porch':
      if (action === 'up') moveCursor(-1, bridge);
      else if (action === 'down') moveCursor(1, bridge);
      else if (action === 'confirm') confirmPorch(bridge, now);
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
  if (key.length === 1 && uiState.inputText.length < 120) {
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
