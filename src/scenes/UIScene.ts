import Phaser from 'phaser';
import { CROPS, MAX_ENERGY, SEASON_NAMES, seasonOfDay } from '../sim/constants';
import type { CropId } from '../sim/state';
import { boardRowText, dialogOptions, SHOP_ROW_COUNT, shopRowText } from '../input/panelKeys';
import { PALETTE, hex } from '../render/palette';
import { npcName, npcTitle } from '../ui/dialogueData';
import { isCropItem, isSeedItem, type SimBridge } from '../ui/simBridge';
import { uiState } from '../ui/uiState';

const W = 480;
const H = 270;

const INK = hex(PALETTE.ink);
const PAPER = hex(PALETTE.paper);
const SEAL = hex(PALETTE.seal);
const ACCENT = hex(PALETTE.earth[3]);
const TEXT = '#2b2320';

interface TextStyle {
  fontSize?: string;
  color?: string;
  fontStyle?: string;
  wordWrap?: { width: number };
  backgroundColor?: string;
  padding?: { x: number; y: number };
}

function textStyle(overrides: TextStyle = {}): Phaser.Types.GameObjects.Text.TextStyle {
  return {
    fontFamily: 'monospace',
    fontSize: overrides.fontSize ?? '9px',
    color: overrides.color ?? TEXT,
    ...(overrides.fontStyle ? { fontStyle: overrides.fontStyle } : {}),
    ...(overrides.wordWrap ? { wordWrap: overrides.wordWrap } : {}),
    ...(overrides.backgroundColor ? { backgroundColor: overrides.backgroundColor } : {}),
    ...(overrides.padding ? { padding: overrides.padding } : {}),
  };
}

function itemLabel(item: string): string {
  if (isSeedItem(item)) {
    const crop = item.slice(0, -5) as CropId;
    return `${CROPS[crop]?.name ?? crop}种子`;
  }
  if (isCropItem(item)) return CROPS[item]?.name ?? item;
  return item;
}

export class UIScene extends Phaser.Scene {
  private bridge!: SimBridge;
  private hudG!: Phaser.GameObjects.Graphics;
  private panelG!: Phaser.GameObjects.Graphics;
  private tutG!: Phaser.GameObjects.Graphics;
  private dateText!: Phaser.GameObjects.Text;
  private timeText!: Phaser.GameObjects.Text;
  private goldText!: Phaser.GameObjects.Text;
  private energyLabel!: Phaser.GameObjects.Text;
  private hintText!: Phaser.GameObjects.Text;
  private tutText!: Phaser.GameObjects.Text;
  private toastText!: Phaser.GameObjects.Text;
  private panelTexts: Phaser.GameObjects.Text[] = [];
  private hudSig = '';
  private panelVersion = -1;

  constructor() {
    super('UI');
  }

  create(): void {
    this.bridge = this.registry.get('bridge') as SimBridge;

    this.hudG = this.add.graphics().setDepth(10);
    this.dateText = this.add.text(9, 6, '', textStyle({ fontSize: '9px', fontStyle: 'bold' })).setDepth(11);
    this.timeText = this.add.text(9, 17, '', textStyle({ fontSize: '8px' })).setDepth(11);
    this.goldText = this.add
      .text(472, 8, '', textStyle({ fontSize: '8px' }))
      .setOrigin(1, 0)
      .setDepth(11);
    this.energyLabel = this.add.text(6, 255, '体力', textStyle({ fontSize: '8px', color: '#f4ecd8' })).setDepth(11);
    this.hintText = this.add
      .text(474, 257, 'Tab 背包 · F1 帮助', textStyle({ fontSize: '7px', color: '#f4ecd8' }))
      .setOrigin(1, 0)
      .setDepth(11);

    this.tutG = this.add.graphics().setDepth(15);
    this.tutText = this.add
      .text(240, 233, '', textStyle({ fontSize: '8px', color: '#f4ecd8' }))
      .setOrigin(0.5, 0.5)
      .setDepth(16)
      .setVisible(false);

    this.toastText = this.add
      .text(240, 208, '', textStyle({ fontSize: '8px', color: '#f4ecd8', backgroundColor: '#2b2320', padding: { x: 3, y: 2 } }))
      .setOrigin(0.5, 0.5)
      .setDepth(30)
      .setVisible(false);

    this.panelG = this.add.graphics().setDepth(20);
  }

  update(time: number): void {
    if (!this.bridge) return;
    const s = this.bridge.state;
    const sig = `${s.day}|${Math.floor(s.minutes)}|${Math.round(s.gold)}|${Math.round(s.energy)}|${this.bridge.selectedSeed ?? ''}`;
    if (sig !== this.hudSig) {
      this.hudSig = sig;
      this.drawHud();
    }
    this.hintText.setVisible(uiState.panel === 'none');
    if (uiState.version !== this.panelVersion) {
      this.panelVersion = uiState.version;
      this.drawPanel();
    }
    this.drawTutorial();
    this.drawToast(time);
  }

  // ── HUD ────────────────────────────────────────────────

  private drawHud(): void {
    const s = this.bridge.state;
    const g = this.hudG;
    g.clear();

    // 日期 / 时间
    g.fillStyle(PAPER, 0.94);
    g.fillRect(4, 4, 86, 27);
    g.fillStyle(SEAL, 1);
    g.fillRect(4, 4, 3, 27);
    g.lineStyle(1, INK, 1);
    g.strokeRect(4, 4, 86, 27);

    // 金币
    g.fillStyle(PAPER, 0.94);
    g.fillRect(392, 4, 84, 18);
    g.lineStyle(1, INK, 1);
    g.strokeRect(392, 4, 84, 18);

    // 体力条
    g.fillStyle(INK, 0.45);
    g.fillRect(34, 256, 86, 7);
    const ratio = Math.max(0, Math.min(1, s.energy / MAX_ENERGY));
    g.fillStyle(ratio < 0.25 ? 0xd94a4a : hex(PALETTE.grass[2]), 1);
    g.fillRect(35, 257, Math.round(84 * ratio), 5);
    g.lineStyle(1, INK, 1);
    g.strokeRect(34, 256, 86, 7);

    const season = SEASON_NAMES[seasonOfDay(s.day)];
    const minutes = Math.floor(s.minutes);
    const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
    const mm = String(minutes % 60).padStart(2, '0');
    this.dateText.setText(`${season} · 第 ${s.day} 天`);
    this.timeText.setText(`${hh}:${mm}`);
    this.goldText.setText(`金币 ${Math.round(s.gold)}`);
  }

  private drawTutorial(): void {
    const step = this.bridge.tutorial();
    const g = this.tutG;
    g.clear();
    if (!step || uiState.panel !== 'none') {
      this.tutText.setVisible(false);
      return;
    }
    const label = `[${step.step + 1}/${step.total}] ${step.hint}`;
    this.tutText.setText(label).setVisible(true);
    const width = Math.max(120, this.tutText.width + 22);
    const x = Math.round(240 - width / 2);
    g.fillStyle(INK, 0.9);
    g.fillRect(x, 224, width, 18);
    g.fillStyle(SEAL, 1);
    g.fillRect(x, 224, 2, 18);
  }

  private drawToast(time: number): void {
    if (!uiState.toast || time >= uiState.toastUntil) {
      this.toastText.setVisible(false);
      return;
    }
    if (this.toastText.text !== uiState.toast) this.toastText.setText(uiState.toast);
    this.toastText.setVisible(true);
  }

  // ── 面板 ───────────────────────────────────────────────

  private addPanelText(x: number, y: number, text: string, style: TextStyle = {}): Phaser.GameObjects.Text {
    const t = this.add.text(x, y, text, textStyle(style)).setDepth(22);
    this.panelTexts.push(t);
    return t;
  }

  private panelBox(x: number, y: number, w: number, h: number): void {
    const g = this.panelG;
    g.fillStyle(0x000000, 0.25);
    g.fillRect(0, 0, W, H);
    g.fillStyle(PAPER, 0.98);
    g.fillRect(x, y, w, h);
    g.fillStyle(SEAL, 1);
    g.fillRect(x, y, 4, h);
    g.lineStyle(1, INK, 1);
    g.strokeRect(x, y, w, h);
  }

  private rowHighlight(x: number, y: number, w: number, active: boolean): void {
    if (!active) return;
    this.panelG.fillStyle(SEAL, 0.18);
    this.panelG.fillRect(x, y, w, 13);
  }

  private drawPanel(): void {
    for (const t of this.panelTexts) t.destroy();
    this.panelTexts = [];
    this.panelG.clear();
    switch (uiState.panel) {
      case 'dialog':
        this.drawDialog();
        break;
      case 'backpack':
        this.drawBackpack();
        break;
      case 'shop':
        this.drawShop();
        break;
      case 'board':
        this.drawBoard();
        break;
      case 'help':
        this.drawHelp();
        break;
      default:
        break;
    }
  }

  private drawDialog(): void {
    const dialog = uiState.dialog;
    if (!dialog) return;
    this.panelBox(10, 146, 460, 116);
    this.addPanelText(22, 152, `${npcName(dialog.npcId)}  ·  ${npcTitle(dialog.npcId)}`, { fontStyle: 'bold' });
    this.addPanelText(22, 165, dialog.line, { wordWrap: { width: 438 } });
    const startY = 196;
    const options = dialogOptions(this.bridge, dialog.npcId);
    for (let i = 0; i < options.length; i += 1) {
      const y = startY + i * 14;
      const active = uiState.cursor === i;
      this.rowHighlight(16, y - 2, 448, active);
      let label: string = options[i];
      if (i === options.length - 1 && uiState.inputMode) {
        label = `自由输入：${uiState.inputText}_`;
      }
      this.addPanelText(22, y, `${active ? '▶ ' : '  '}${label}`, { fontSize: '8px' });
    }
    this.addPanelText(400, 252, '↑↓ 选择 · 空格 确认', { fontSize: '7px', color: '#7a4a3a' });
  }

  private drawBackpack(): void {
    this.panelBox(120, 40, 240, 172);
    this.addPanelText(132, 48, '背包', { fontStyle: 'bold' });
    const seed = this.bridge.selectedSeed;
    const seedText = seed ? `${CROPS[seed].name}种子` : '无';
    this.addPanelText(132, 62, `当前种子：${seedText}`, { fontSize: '8px' });
    this.addPanelText(132, 73, `金币 ${Math.round(this.bridge.state.gold)}`, { fontSize: '8px' });

    const slots = 12;
    const cols = 4;
    const cellW = 52;
    const cellH = 34;
    const x0 = 130;
    const y0 = 88;
    const items = this.bridge.state.inventory.slice(0, slots);
    for (let i = 0; i < slots; i += 1) {
      const cx = x0 + (i % cols) * (cellW + 2);
      const cy = y0 + Math.floor(i / cols) * (cellH + 2);
      this.panelG.fillStyle(ACCENT, 0.22);
      this.panelG.fillRect(cx, cy, cellW, cellH);
      this.panelG.lineStyle(1, INK, 0.45);
      this.panelG.strokeRect(cx, cy, cellW, cellH);
      const entry = items[i];
      if (!entry) continue;
      const isSelected = seed !== null && entry.item === `${seed}_seed`;
      this.addPanelText(cx + 3, cy + 4, itemLabel(entry.item).slice(0, 6), { fontSize: '7px' });
      this.addPanelText(cx + 3, cy + 18, `${isSelected ? '● ' : ''}×${entry.count}`, { fontSize: '7px' });
    }
    this.addPanelText(132, 196, 'Tab / Esc 关闭', { fontSize: '7px', color: '#7a4a3a' });
  }

  private drawShop(): void {
    this.panelBox(100, 48, 280, 164);
    this.addPanelText(112, 56, '种子店 · 周棠', { fontStyle: 'bold' });
    this.addPanelText(112, 70, `金币 ${Math.round(this.bridge.state.gold)}`, { fontSize: '8px' });
    for (let i = 0; i < SHOP_ROW_COUNT; i += 1) {
      const y = 92 + i * 18;
      const active = uiState.cursor === i;
      this.rowHighlight(106, y - 3, 268, active);
      this.addPanelText(112, y, `${active ? '▶ ' : '  '}${shopRowText(i, this.bridge)}`, { fontSize: '8px' });
    }
    this.addPanelText(112, 196, '↑↓ 选择 · 空格 购买 · Esc 离开', { fontSize: '7px', color: '#7a4a3a' });
  }

  private drawBoard(): void {
    this.panelBox(96, 44, 288, 176);
    const info = this.bridge.boardQuestInfo();
    this.addPanelText(108, 52, '告示板', { fontStyle: 'bold' });
    this.addPanelText(108, 68, `委托：${info.title}`, { fontSize: '8px' });
    this.addPanelText(108, 82, `奖励：${info.rewardGold} 金币`, { fontSize: '8px' });
    const statusText =
      info.status === 'done'
        ? '已完成'
        : info.status === 'active'
          ? info.canTurnIn
            ? '可交付'
            : '进行中'
          : '未接取';
    this.addPanelText(108, 98, `状态：${statusText}`, { fontSize: '8px', color: '#7a4a3a' });
    const rows = [0, 1].map((i) => boardRowText(i, this.bridge));
    for (let i = 0; i < rows.length; i += 1) {
      const y = 126 + i * 18;
      const active = uiState.cursor === i;
      this.rowHighlight(102, y - 3, 276, active);
      this.addPanelText(108, y, `${active ? '▶ ' : '  '}${rows[i]}`, { fontSize: '8px' });
    }
    this.addPanelText(108, 196, '↑↓ 选择 · 空格 确认 · Esc 关闭', { fontSize: '7px', color: '#7a4a3a' });
  }

  private drawHelp(): void {
    this.panelBox(40, 20, 400, 230);
    this.addPanelText(56, 28, '帮助 · 操作说明', { fontStyle: 'bold' });
    const lines = [
      'WASD / 方向键    移动',
      '空格             锄地 / 播种 / 收获',
      '1 / 2            切换种子',
      'E                浇水 / 对话 / 交互',
      '                 （商店、告示板、床、出货箱）',
      'Tab / I          背包',
      'F1               帮助',
      'Esc              关闭面板',
      '',
      '时间：一天 8 分钟，06:00–24:00',
      '睡觉：回到农舍门口按 E',
      '触控操作：v0 不支持',
    ];
    lines.forEach((line, index) => {
      this.addPanelText(56, 48 + index * 14, line, { fontSize: '8px' });
    });
    this.addPanelText(56, 228, '按 空格 / Esc 关闭', { fontSize: '7px', color: '#7a4a3a' });
  }
}
