import Phaser from 'phaser';
import { CROPS, MAX_ENERGY, SEASON_NAMES, seasonOfDay } from '../sim/constants';
import type { CropId } from '../sim/state';
import {
  boardRowText,
  craftRowText,
  dialogOptions,
  fundRowText,
  lanternChoices,
  mapRowText,
  recordRowText,
  testimonyRowText,
  newspaperRowText,
  offlineRowText,
  porchRowText,
  SHOP_ROW_COUNT,
  shopRowText,
  slotRowText,
  SLOT_ROW_COUNT,
} from '../input/panelKeys';
import { VIGIL_PICK, VIGIL_WORDS } from '../sim/rituals';
import { PALETTE, hex } from '../render/palette';
import { REGION_NAMES } from '../sim/regions';
import { WEATHER_NAMES } from '../sim/weather';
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
  private marketG!: Phaser.GameObjects.Graphics;
  private marketText!: Phaser.GameObjects.Text;
  private marketSig = '';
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
    this.energyLabel = this.add
      .text(
        6,
        255,
        '体力',
        textStyle({ fontSize: '8px', color: '#f4ecd8', backgroundColor: '#2b2320', padding: { x: 2, y: 1 } }),
      )
      .setDepth(11);
    this.hintText = this.add
      .text(
        474,
        257,
        'Tab 地图 · I 背包 · F1 帮助 · M 静音',
        textStyle({ fontSize: '7px', color: '#f4ecd8', backgroundColor: '#2b2320', padding: { x: 2, y: 1 } }),
      )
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
    this.marketG = this.add.graphics().setDepth(18);
    this.marketText = this.add
      .text(240, 14, '', textStyle({ fontSize: '8px', color: '#f4ecd8' }))
      .setOrigin(0.5, 0)
      .setDepth(19)
      .setVisible(false);
  }

  update(time: number): void {
    if (!this.bridge) return;
    const s = this.bridge.state;
    const sig = `${s.day}|${Math.floor(s.minutes)}|${Math.round(s.gold)}|${Math.round(s.energy)}|${this.bridge.selectedSeed ?? ''}|${this.bridge.region()}|${this.bridge.weather()}`;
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
    this.drawMarket();
    this.drawFishing();
    this.drawCalendar();
  }

  // ── 钓鱼进度条 ─────────────────────────────────────────

  private drawFishing(): void {
    const fishing = this.bridge.fishing;
    if (!fishing || !fishing.active) {
      if (this.marketSig.startsWith('fish')) {
        this.marketG.clear();
        this.marketText.setVisible(false);
      }
      return;
    }
    const g = this.marketG;
    g.clear();
    g.fillStyle(INK, 0.88);
    g.fillRect(140, 34, 200, 22);
    g.fillStyle(hex(PALETTE.seasonSpring), 1);
    g.fillRect(148 + fishing.zoneStart * 180, 44, fishing.zoneWidth * 180, 8);
    g.fillStyle(SEAL, 1);
    g.fillRect(148 + fishing.cursor * 180, 40, 2, 14);
    this.marketText
      .setText('F 收杆 · 光标落在绿区')
      .setPosition(240, 36)
      .setColor('#f4ecd8')
      .setVisible(true);
    this.marketSig = 'fish';
  }

  private drawCalendar(): void {
    const show = this.bridge.state.day === 1 && uiState.panel === 'none';
    if (!show) {
      if (this.marketSig === 'calendar') {
        this.marketSig = '';
        this.marketG.clear();
        this.marketText.setVisible(false);
      }
      return;
    }
    if (this.marketSig === 'calendar') return;
    this.marketSig = 'calendar';
    const lines = this.bridge.calendarLines().slice(0, 6);
    const g = this.marketG;
    g.clear();
    g.fillStyle(PAPER, 0.94);
    g.fillRect(300, 28, 172, 18 + lines.length * 12);
    g.lineStyle(1, INK, 1);
    g.strokeRect(300, 28, 172, 18 + lines.length * 12);
    this.marketText
      .setText(lines.join('\n'))
      .setPosition(386, 32)
      .setAlign('center')
      .setColor('#2b2320')
      .setVisible(true);
  }

  // ── 春分集市 HUD ───────────────────────────────────────

  private drawMarket(): void {
    const market = this.bridge.market;
    if (!market) {
      if (this.marketSig !== '') {
        this.marketSig = '';
        this.marketG.clear();
        this.marketText.setVisible(false);
      }
      return;
    }
    const order = this.bridge.marketOrder();
    const sig = `${this.bridge.marketProgress()}|${order?.crop ?? ''}|${Math.ceil(market.remainingMs / 100)}`;
    if (sig === this.marketSig) return;
    this.marketSig = sig;
    const g = this.marketG;
    g.clear();
    g.fillStyle(INK, 0.88);
    g.fillRect(120, 8, 240, 28);
    g.fillStyle(SEAL, 1);
    g.fillRect(120, 8, 3, 28);
    const remain = Math.max(0, Math.ceil(market.remainingMs / 1000));
    const ratio = Math.max(0, Math.min(1, market.remainingMs / 60000));
    g.fillStyle(hex(PALETTE.seasonSpring), 1);
    g.fillRect(126, 30, Math.round(228 * ratio), 3);
    const target = order ? CROPS[order.crop]?.name ?? order.crop : '全部完成';
    this.marketText
      .setText(`春分集市 ${remain}s · 订单 ${this.bridge.marketProgress()}/5 · 下一个：${target}`)
      .setPosition(240, 12)
      .setColor('#f4ecd8')
      .setVisible(true);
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
    const weather = WEATHER_NAMES[this.bridge.weather()];
    const region = REGION_NAMES[this.bridge.region()];
    this.dateText.setText(`${season} · 第 ${s.day} 天 · ${weather}`);
    this.timeText.setText(`${hh}:${mm} · ${region}`);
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
      case 'slots':
        this.drawSlots();
        break;
      case 'map':
        this.drawMap();
        break;
      case 'craft':
        this.drawCraft();
        break;
      case 'fund':
        this.drawFund();
        break;
      case 'lantern':
        this.drawLantern();
        break;
      case 'feast':
        this.drawFeast();
        break;
      case 'vigil':
        this.drawVigil();
        break;
      case 'record':
        this.drawRecord();
        break;
      case 'testimony':
        this.drawTestimony();
        break;
      case 'newspaper':
        this.drawNewspaper();
        break;
      case 'offline':
        this.drawOffline();
        break;
      case 'porch':
        this.drawPorch();
        break;
      case 'story':
        this.drawStory();
        break;
      default:
        break;
    }
  }

  private drawMap(): void {
    this.panelBox(100, 32, 280, 196);
    this.addPanelText(112, 40, '手绘地图 · 今天的窗灯', { fontStyle: 'bold' });
    const rows = mapRowText(this.bridge.seenWindows());
    rows.slice(0, 10).forEach((line, index) => {
      this.addPanelText(112, 60 + index * 14, line, { fontSize: '8px' });
    });
    this.addPanelText(112, 194, '镇民评价', { fontStyle: 'bold', fontSize: '8px' });
    this.bridge
      .evaluationLines()
      .slice(0, 3)
      .forEach((line, index) => {
        this.addPanelText(112, 208 + index * 9, line, { fontSize: '7px' });
      });
    this.addPanelText(112, 236, '走近居民家就能记下一扇窗 · Esc 关闭', {
      fontSize: '7px',
      color: '#7a4a3a',
    });
  }

  private drawTestimony(): void {
    this.panelBox(56, 22, 368, 226);
    this.addPanelText(68, 30, '口供板 · 软木板', { fontStyle: 'bold' });
    if (!this.bridge.boardOpen()) {
      this.addPanelText(68, 56, '这块木板第 3 天才挂出来。', { fontSize: '8px' });
      this.addPanelText(68, 222, 'Esc 关闭', { fontSize: '7px', color: '#7a4a3a' });
      return;
    }
    const cards = this.bridge.boardCardRows();
    const questions = this.bridge.boardQuestions();
    const total = cards.length + questions.length + 1;
    const start = Math.max(0, uiState.cursor - 10);
    for (let i = start; i < Math.min(total, start + 12); i += 1) {
      const y = 50 + (i - start) * 14;
      const active = uiState.cursor === i;
      this.rowHighlight(62, y - 2, 354, active);
      this.addPanelText(68, y, `${active ? '▶ ' : '  '}${testimonyRowText(i, this.bridge)}`, {
        fontSize: '7px',
      });
    }
    this.addPanelText(68, 222, '↑↓ 选卡 · 空格 钉/验证/交付 · Esc 关闭', {
      fontSize: '7px',
      color: '#7a4a3a',
    });
  }

  private drawNewspaper(): void {
    this.panelBox(70, 26, 340, 218);
    this.addPanelText(82, 34, '每日镇报', { fontStyle: 'bold' });
    const page = this.bridge.newspaper();
    if (page) {
      this.addPanelText(82, 52, page.title, { fontSize: '10px', fontStyle: 'bold' });
      this.addPanelText(82, 72, page.action, { fontSize: '8px', wordWrap: { width: 316 } });
      this.addPanelText(82, 102, page.rumor, { fontSize: '8px', wordWrap: { width: 316 } });
      this.addPanelText(82, 132, page.tomorrow, { fontSize: '8px', wordWrap: { width: 316 } });
      this.addPanelText(290, 170, `〔${page.seal}〕`, { fontSize: '9px', color: '#a8322a' });
    } else {
      this.addPanelText(82, 52, '还没有镇报，睡一觉就有了。', { fontSize: '8px' });
    }
    for (let i = 0; i < 3; i += 1) {
      const y = 160 + i * 16;
      const active = uiState.cursor === i;
      this.rowHighlight(76, y - 2, 328, active);
      this.addPanelText(82, y, `${active ? '▶ ' : '  '}${newspaperRowText(i, this.bridge)}`, {
        fontSize: '8px',
      });
    }
    this.addPanelText(82, 224, '480×270 PNG · ↑↓ 选择 · 空格 确认 · Esc 关闭', {
      fontSize: '7px',
      color: '#7a4a3a',
    });
  }

  private drawOffline(): void {
    this.panelBox(80, 50, 320, 170);
    this.addPanelText(92, 58, `你不在的时候（${this.bridge.offlineLog().days} 天）`, {
      fontStyle: 'bold',
    });
    const lines = this.bridge.offlineSummaryLines();
    lines.slice(0, 3).forEach((line, index) => {
      this.addPanelText(92, 86 + index * 24, line, { fontSize: '9px', wordWrap: { width: 296 } });
    });
    if (lines.length === 0) {
      this.addPanelText(92, 86, '镇上没什么变化。', { fontSize: '9px' });
    }
    this.addPanelText(92, 190, '作物没枯，高好感的邻居替你浇了水 · 空格 知道了', {
      fontSize: '7px',
      color: '#7a4a3a',
    });
  }

  private drawPorch(): void {
    this.panelBox(80, 50, 320, 170);
    this.addPanelText(92, 58, '门廊 · 23:00', { fontStyle: 'bold' });
    this.addPanelText(92, 78, '敲门声两下。阿歌的口琴动机在门外响起。', {
      fontSize: '8px',
      wordWrap: { width: 296 },
    });
    for (let i = 0; i < 2; i += 1) {
      const y = 124 + i * 22;
      const active = uiState.cursor === i;
      this.rowHighlight(86, y - 3, 308, active);
      this.addPanelText(92, y, `${active ? '▶ ' : '  '}${porchRowText(i)}`, { fontSize: '8px' });
    }
    this.addPanelText(92, 190, '↑↓ 选择 · 空格 确认', { fontSize: '7px', color: '#7a4a3a' });
  }

  private drawCraft(): void {
    this.panelBox(100, 44, 280, 172);
    this.addPanelText(112, 52, '制作 · 工作台', { fontStyle: 'bold' });
    for (let i = 0; i < this.bridge.recipes().length + 1; i += 1) {
      const y = 76 + i * 18;
      const active = uiState.cursor === i;
      this.rowHighlight(106, y - 3, 268, active);
      this.addPanelText(112, y, `${active ? '▶ ' : '  '}${craftRowText(i, this.bridge)}`, {
        fontSize: '8px',
      });
    }
    this.addPanelText(112, 196, '↑↓ 选择 · 空格 制作 · Esc 关闭', { fontSize: '7px', color: '#7a4a3a' });
  }

  private drawFund(): void {
    this.panelBox(80, 40, 320, 180);
    this.addPanelText(92, 48, '共建基金账本', { fontStyle: 'bold' });
    this.addPanelText(92, 62, `社区感 ${this.bridge.communityScore()}/100 · 金币 ${Math.round(this.bridge.state.gold)}`, {
      fontSize: '8px',
    });
    if (!this.bridge.ledgerOpen()) {
      this.addPanelText(92, 86, '账本只在每季最后一天（第 28 天）贴出来。', { fontSize: '8px' });
    }
    for (let i = 0; i < 4; i += 1) {
      const y = 96 + i * 18;
      const active = uiState.cursor === i;
      this.rowHighlight(86, y - 3, 308, active);
      this.addPanelText(92, y, `${active ? '▶ ' : '  '}${fundRowText(i, this.bridge)}`, {
        fontSize: '8px',
      });
    }
    this.addPanelText(92, 200, '空格 捐 50 金币 · Esc 关闭', { fontSize: '7px', color: '#7a4a3a' });
  }

  private drawLantern(): void {
    this.panelBox(100, 48, 280, 164);
    this.addPanelText(112, 56, '夏至河灯 · 接住三音动机', { fontStyle: 'bold' });
    const session = this.bridge.lantern;
    if (!session) {
      this.addPanelText(112, 84, '河灯还没点亮。', { fontSize: '8px' });
      return;
    }
    this.addPanelText(112, 76, `目标音：${session.notes.join(' → ')}`, { fontSize: '8px' });
    this.addPanelText(112, 90, `已接：${session.input.join(' → ') || '—'} · 剩余机会 ${session.attempts}`, {
      fontSize: '8px',
    });
    const choices = lanternChoices(this.bridge);
    choices.forEach((note, index) => {
      const y = 114 + index * 16;
      const active = uiState.cursor === index;
      this.rowHighlight(106, y - 3, 268, active);
      this.addPanelText(112, y, `${active ? '▶ ' : '  '}${note >= 0 ? '+' : ''}${note} 半音`, {
        fontSize: '8px',
      });
    });
    this.addPanelText(112, 196, '↑↓ 选音 · 空格 接上 · Esc 离开', { fontSize: '7px', color: '#7a4a3a' });
  }

  private drawFeast(): void {
    this.panelBox(100, 52, 280, 156);
    this.addPanelText(112, 60, '秋分丰收宴 · 按流言配席', { fontStyle: 'bold' });
    this.addPanelText(112, 78, '忌口与不和的流言都在告示板上，排错就冷场。', {
      fontSize: '8px',
      wordWrap: { width: 256 },
    });
    const rows = ['按流言排好 12 人的座位并开席', '关闭'];
    rows.forEach((label, index) => {
      const y = 112 + index * 20;
      const active = uiState.cursor === index;
      this.rowHighlight(106, y - 3, 268, active);
      this.addPanelText(112, y, `${active ? '▶ ' : '  '}${label}`, { fontSize: '8px' });
    });
    this.addPanelText(112, 190, '空格 确认 · Esc 关闭', { fontSize: '7px', color: '#7a4a3a' });
  }

  private drawVigil(): void {
    this.panelBox(80, 30, 320, 200);
    this.addPanelText(92, 38, '冬至守夜 · 选 3 个词回应', { fontStyle: 'bold' });
    const entries = this.bridge.vigil ?? [];
    entries.slice(0, 4).forEach((entry, index) => {
      this.addPanelText(92, 54 + index * 12, `${npcName(entry.npcId)}：${entry.entry.text}`.slice(0, 38), {
        fontSize: '7px',
      });
    });
    VIGIL_WORDS.forEach((word, index) => {
      const y = 108 + index * 13;
      const active = uiState.cursor === index;
      const picked = uiState.vigilPicked.includes(word) ? '● ' : '  ';
      this.rowHighlight(86, y - 2, 308, active);
      this.addPanelText(92, y, `${active ? '▶ ' : ' '}${picked}${word}`, { fontSize: '8px' });
    });
    this.addPanelText(240, 108, `已选 ${uiState.vigilPicked.length}/${VIGIL_PICK}`, { fontSize: '8px' });
    this.addPanelText(92, 212, '↑↓ 选词 · 空格 确认 · Esc 关闭', { fontSize: '7px', color: '#7a4a3a' });
  }

  private drawRecord(): void {
    this.panelBox(100, 48, 280, 164);
    this.addPanelText(112, 56, '酒馆留声机', { fontStyle: 'bold' });
    for (let i = 0; i < this.bridge.records().length + 1; i += 1) {
      const y = 80 + i * 18;
      const active = uiState.cursor === i;
      this.rowHighlight(106, y - 3, 268, active);
      this.addPanelText(112, y, `${active ? '▶ ' : '  '}${recordRowText(i, this.bridge)}`, {
        fontSize: '8px',
      });
    }
    const topics = this.bridge.recordTopics();
    this.addPanelText(112, 178, `流言话题：${topics.join('、')}`, { fontSize: '7px' });
    this.addPanelText(112, 194, '↑↓ 选择 · 空格 换唱片 · Esc 关闭', { fontSize: '7px', color: '#7a4a3a' });
  }

  private drawDialog(): void {
    const dialog = uiState.dialog;
    if (!dialog) return;
    this.panelBox(8, 102, 464, 162);
    this.addPanelText(20, 108, `${npcName(dialog.npcId)}  ·  ${npcTitle(dialog.npcId)}`, { fontStyle: 'bold' });
    const modeLabel = this.bridge.llmConfigured()
      ? `自由输入 剩余 ${this.bridge.llmRemaining()}/${this.bridge.llmLimit()}`
      : '模板模式（未配置 LLM）';
    this.addPanelText(462, 108, modeLabel, { fontSize: '7px', color: '#7a4a3a' }).setOrigin(1, 0);
    this.addPanelText(20, 122, dialog.line, { fontSize: '8px', wordWrap: { width: 440 } });
    const options = dialogOptions(this.bridge, dialog.npcId);
    const cols = options.length > 7 ? 2 : 1;
    const perCol = Math.ceil(options.length / cols);
    const startY = 166;
    const colW = cols === 2 ? 226 : 444;
    for (let i = 0; i < options.length; i += 1) {
      const col = Math.floor(i / perCol);
      const row = i % perCol;
      const x = 18 + col * 228;
      const y = startY + row * 13;
      const active = uiState.cursor === i;
      this.rowHighlight(x - 2, y - 2, colW, active);
      let label: string = options[i];
      if (i === options.length - 1 && uiState.inputMode) {
        const prefix = uiState.inputPurpose === 'defense' ? '辩解' : '自由输入';
        label = `${prefix}：${uiState.inputText}_`;
      }
      this.addPanelText(x + 4, y, `${active ? '▶ ' : '  '}${label}`.slice(0, cols === 2 ? 30 : 70), {
        fontSize: '7px',
      });
    }
    this.addPanelText(462, 250, '↑↓ 选择 · 空格 确认', { fontSize: '7px', color: '#7a4a3a' }).setOrigin(1, 0);
  }

  private drawStory(): void {
    this.panelBox(40, 16, 400, 238);
    this.addPanelText(52, 24, '镇史 · 主线与短链', { fontStyle: 'bold' });
    const rows = this.bridge.storyRows();
    rows.forEach((row, index) => {
      const y = 42 + index * 15;
      const mark = row.done ? '✓' : '·';
      const kind = row.kind === 'main' ? '主线' : '短链';
      const title = row.kind === 'main' ? row.title : row.title.replace('短链·', '');
      const hint = row.done ? row.ending || '已经说完了。' : row.hint;
      this.addPanelText(52, y, `${mark} ${kind} ${title} ${row.progress}`, { fontSize: '7px' });
      this.addPanelText(228, y, hint.slice(0, 44), { fontSize: '7px', color: '#7a4a3a' });
    });
    this.addPanelText(52, 226, '问问镇上的人、夜班、口供板、错投的信都会推进 · J 关闭', {
      fontSize: '7px',
      color: '#7a4a3a',
    });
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
    this.panelBox(80, 36, 320, 196);
    const slots = this.bridge.boardSlots();
    this.addPanelText(92, 44, '告示板', { fontStyle: 'bold' });
    const rows = slots.map((id) => this.bridge.boardQuestInfo(id));
    for (let i = 0; i < rows.length; i += 1) {
      const info = rows[i];
      const y = 62 + i * 66;
      const active = uiState.cursor === i;
      this.rowHighlight(86, y - 4, 308, active);
      this.addPanelText(92, y, `${active ? '▶ ' : '  '}${info.title}`, { fontSize: '8px' });
      this.addPanelText(100, y + 14, `奖励：${info.rewardGold} 金币 · 好感 +${info.rewardHearts}`, {
        fontSize: '7px',
      });
      const statusText =
        info.status === 'done'
          ? '已完成'
          : info.status === 'active'
            ? info.canTurnIn
              ? '可交付'
              : '进行中'
            : '未接取';
      const action = boardRowText(i, this.bridge);
      this.addPanelText(100, y + 28, `${statusText} · ${action}`, { fontSize: '7px', color: '#7a4a3a' });
    }
    const closeY = 62 + rows.length * 66;
    const closeActive = uiState.cursor === rows.length;
    this.rowHighlight(86, closeY - 4, 308, closeActive);
    this.addPanelText(92, closeY, `${closeActive ? '▶ ' : '  '}关闭`, { fontSize: '8px' });
    this.addPanelText(92, 212, '↑↓ 选择 · 空格 确认 · Esc 关闭', { fontSize: '7px', color: '#7a4a3a' });
  }

  private drawSlots(): void {
    this.panelBox(110, 48, 260, 160);
    this.addPanelText(122, 56, '存档槽', { fontStyle: 'bold' });
    for (let i = 0; i < SLOT_ROW_COUNT; i += 1) {
      const y = 86 + i * 22;
      const active = uiState.cursor === i;
      this.rowHighlight(116, y - 3, 248, active);
      this.addPanelText(122, y, `${active ? '▶ ' : '  '}${slotRowText(i, this.bridge)}`, {
        fontSize: '8px',
      });
    }
    this.addPanelText(122, 168, '空格 切换存档槽（自动保存当前进度）', { fontSize: '7px', color: '#7a4a3a' });
    this.addPanelText(122, 182, '↑↓ 选择 · Esc 关闭', { fontSize: '7px', color: '#7a4a3a' });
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
      'Tab              手绘地图（已见窗灯）',
      'I                背包',
      'C / B / G        制作 / 共建基金 / 留声机',
      'F                河边钓鱼（甩竿 / 收杆）',
      'V / N / J        口供板 / 每日镇报 / 镇史',
      'F2               存档槽',
      'F1               帮助 · M 静音开关',
      'Esc              关闭面板',
      '',
      '时间：一天 8 分钟，06:00–24:00',
      '天气：雨天自动浇水；季节末作物枯萎',
      '区域：站在路口按 E 切换（共 6 个区域）',
      '节日：第 7/35/63/91 天，广场交互点开始',
      '深夜：22:00 后 3 位居民上夜班（第 2 天起）',
      '睡觉：回到农舍门口按 E',
      '触控操作：v0 不支持',
    ];
    lines.forEach((line, index) => {
      this.addPanelText(56, 48 + index * 14, line, { fontSize: '8px' });
    });
    this.addPanelText(56, 228, '按 空格 / Esc 关闭', { fontSize: '7px', color: '#7a4a3a' });
  }
}
