import Phaser from 'phaser';
import { facingDelta, resolveDirection } from '../input/keyMap';
import type { Facing } from '../sim/state';
import { handlePanelKey, handleTextKey } from '../input/panelKeys';
import {
  drawCropsLayer,
  drawDropsLayer,
  drawGround,
  drawNightOverlay,
  drawWaterFrame,
} from '../render/draw';
import { playerTextureKey, TREE_TEXTURE, NPC_TEXTURE_PREFIX } from '../render/textures';
import {
  buildWorldMap,
  effectiveKindAt,
  inBounds,
  isSolidAt,
  mapIndex,
  projectSchedulePosition,
  stateTileKey,
  TILE,
  WORLD_PX,
  type Interactable,
  type NpcPlacement,
  type WorldMapData,
} from '../render/worldMap';
import { syncDom } from '../ui/domState';
import { SimBridge, type StorageLike } from '../ui/simBridge';
import {
  openPanel,
  resetUiState,
  showToast,
  uiState,
} from '../ui/uiState';

const PLAYER_SPEED = 64; // px/s = 4 tile/s

type KeyMap = Record<string, Phaser.Input.Keyboard.Key>;

function safeStorage(): StorageLike | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // 隐私模式或禁用存储
  }
  return null;
}

export class WorldScene extends Phaser.Scene {
  private bridge!: SimBridge;
  private map!: WorldMapData;
  private keys!: KeyMap;
  private player!: Phaser.GameObjects.Image;
  private groundG!: Phaser.GameObjects.Graphics;
  private waterG!: Phaser.GameObjects.Graphics;
  private cropG!: Phaser.GameObjects.Graphics;
  private dropsG!: Phaser.GameObjects.Graphics;
  private targetG!: Phaser.GameObjects.Graphics;
  private treeSprites = new Map<number, Phaser.GameObjects.Image>();
  private npcSprites: Record<
    string,
    { sprite: Phaser.GameObjects.Image; label: Phaser.GameObjects.Text }
  > = {};
  private npcPositions: Record<string, { x: number; y: number }> = {};
  private lastVersion = -1;
  private nightOverlay!: Phaser.GameObjects.Rectangle;
  private promptText!: Phaser.GameObjects.Text;

  private px = 0;
  private py = 0;
  private facing: Facing = 'down';
  private walkClock = 0;
  private walkFrame = 0;
  private waterFrame = 0;
  private lastTargetKey = -1;
  private reducedMotion = false;

  constructor() {
    super('World');
  }

  create(): void {
    this.map = buildWorldMap();
    const storage = safeStorage();
    this.bridge = SimBridge.loadOrDefault(storage, () => Date.now(), {
      start: this.map.start,
    });
    this.registry.set('bridge', this.bridge);
    resetUiState();

    // 地面与建筑（砍树/清石后按存档覆盖重画）
    this.groundG = this.add.graphics().setDepth(0);
    drawGround(this.groundG, this.map, this.bridge.state);

    // 树（带 y 排序深度）
    for (const tree of this.map.trees) {
      const sprite = this.add
        .image(tree.x * TILE + 8, tree.y * TILE + 16, TREE_TEXTURE)
        .setOrigin(0.5, 1)
        .setDepth(tree.y * TILE + 15);
      this.treeSprites.set(mapIndex(tree.x, tree.y), sprite);
    }

    // 建筑招牌
    for (const building of this.map.buildings) {
      this.add
        .text(building.x * TILE + (building.w * TILE) / 2, building.y * TILE - 3, building.label, {
          fontFamily: 'monospace',
          fontSize: '8px',
          color: '#f4f1d0',
          backgroundColor: '#2b2320',
          padding: { x: 2, y: 1 },
        })
        .setOrigin(0.5, 1)
        .setDepth(2);
    }

    this.waterG = this.add.graphics().setDepth(1);
    this.cropG = this.add.graphics().setDepth(5);
    this.dropsG = this.add.graphics().setDepth(5);
    this.targetG = this.add.graphics().setDepth(6);

    // 玩家
    this.px = this.bridge.state.player.x * TILE + TILE / 2;
    this.py = this.bridge.state.player.y * TILE + TILE - 1;
    this.facing = this.bridge.state.player.facing;
    this.player = this.add
      .image(this.px, this.py, playerTextureKey(this.bridge.state.player.facing, 0))
      .setOrigin(0.5, 1)
      .setDepth(this.py);

    // NPC：初始放在地图标记点，随后按日程投影更新
    for (const npc of this.map.npcs) {
      const sprite = this.add
        .image(npc.x * TILE + TILE / 2, npc.y * TILE + TILE - 1, `${NPC_TEXTURE_PREFIX}-${npc.id}`)
        .setOrigin(0.5, 1)
        .setDepth(npc.y * TILE + TILE - 1);
      const label = this.add
        .text(npc.x * TILE + 8, npc.y * TILE - 2, npc.name, {
          fontFamily: 'monospace',
          fontSize: '8px',
          color: '#f4f1d0',
          backgroundColor: '#2b2320',
          padding: { x: 1, y: 0 },
        })
        .setOrigin(0.5, 1)
        .setDepth(30);
      this.npcSprites[npc.id] = { sprite, label };
      this.npcPositions[npc.id] = { x: npc.x, y: npc.y };
    }
    this.updateNpcs();

    // 相机
    const camera = this.cameras.main;
    camera.setBounds(0, 0, WORLD_PX, WORLD_PX);
    camera.startFollow(this.player, true, 0.12, 0.12);
    camera.setDeadzone(32, 32);
    camera.roundPixels = true;
    camera.setBackgroundColor('#1e3a2a');

    // 夜光遮罩
    this.nightOverlay = this.add
      .rectangle(0, 0, 480, 270, 0x1b2a4a, 1)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(60)
      .setAlpha(0);

    // 交互提示（跟随目标格）
    this.promptText = this.add
      .text(0, 0, '', {
        fontFamily: 'monospace',
        fontSize: '8px',
        color: '#f4f1d0',
        backgroundColor: '#2b2320',
        padding: { x: 2, y: 1 },
      })
      .setOrigin(0.5, 1)
      .setDepth(40)
      .setVisible(false);

    // reduced-motion
    if (typeof matchMedia === 'function') {
      this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    this.redrawCrops();
    drawWaterFrame(this.waterG, this.map, 0);
    if (!this.reducedMotion) {
      this.time.addEvent({
        delay: 600,
        loop: true,
        callback: () => {
          this.waterFrame = 1 - this.waterFrame;
          drawWaterFrame(this.waterG, this.map, this.waterFrame);
        },
      });
    }

    // 键盘
    const keyboard = this.input.keyboard!;
    this.keys = keyboard.addKeys(
      'W,A,S,D,UP,DOWN,LEFT,RIGHT,SPACE,E,ONE,TWO,TAB,I,ESC,ENTER,F1',
    ) as KeyMap;
    keyboard.on('keydown', (event: KeyboardEvent) => {
      if (uiState.inputMode) {
        if (event.key === 'Enter') {
          event.preventDefault();
          handlePanelKey('confirm', this.bridge, this.time.now);
          return;
        }
        handleTextKey(event.key);
        if (event.key === ' ' || event.key === 'Backspace' || event.key === 'Tab') {
          event.preventDefault();
        }
        return;
      }
      if (
        event.key === 'Tab' ||
        event.key === ' ' ||
        event.key === 'F1' ||
        event.key.startsWith('Arrow')
      ) {
        event.preventDefault();
      }
    });

    // UI 场景
    this.scene.launch('UI');

    this.lastVersion = this.bridge.version;
    this.syncDom();
  }

  update(_time: number, delta: number): void {
    const safeDelta = Math.min(delta, 100);
    if (this.bridge.version !== this.lastVersion) {
      this.lastVersion = this.bridge.version;
      this.refreshWorld();
    }

    if (uiState.panel === 'none') {
      const rolled = this.bridge.tick(safeDelta).dayRolled;
      if (rolled) {
        this.redrawCrops();
        showToast(`第 ${this.bridge.state.day} 天`, this.time.now);
      }
      this.handleMovement(safeDelta);
      this.handleGameplayKeys();
    } else {
      this.handlePanelKeys();
      this.setIdlePose();
    }

    drawNightOverlay(this.nightOverlay, this.bridge.state.minutes);
    this.updateNpcs();
    this.updateTarget();
    this.syncDom();
  }

  // ── 移动与动画 ─────────────────────────────────────────

  private handleMovement(delta: number): void {
    const k = this.keys;
    const dir = resolveDirection({
      up: k.W.isDown || k.UP.isDown,
      down: k.S.isDown || k.DOWN.isDown,
      left: k.A.isDown || k.LEFT.isDown,
      right: k.D.isDown || k.RIGHT.isDown,
    });
    const moving = dir.dx !== 0 || dir.dy !== 0;
    if (!moving) {
      this.setIdlePose();
      return;
    }

    if (dir.facing) {
      this.facing = dir.facing;
      this.bridge.state.player.facing = dir.facing;
    }
    const norm = dir.dx !== 0 && dir.dy !== 0 ? Math.SQRT1_2 : 1;
    const step = (PLAYER_SPEED * delta) / 1000;
    const nextX = this.px + dir.dx * step * norm;
    if (!this.collides(nextX, this.py)) this.px = nextX;
    const nextY = this.py + dir.dy * step * norm;
    if (!this.collides(this.px, nextY)) this.py = nextY;

    this.bridge.state.player.x = Math.floor(this.px / TILE);
    this.bridge.state.player.y = Math.floor((this.py - 1) / TILE);
    this.bridge.markMoved();

    this.walkClock += delta;
    if (this.walkClock >= 140) {
      this.walkClock = 0;
      this.walkFrame = this.walkFrame === 0 ? 1 : 0;
    }
    this.player.setTexture(playerTextureKey(this.facing, this.walkFrame));
    const bob = !this.reducedMotion && this.walkFrame === 1 ? 1 : 0;
    this.player.setPosition(Math.round(this.px), Math.round(this.py) - bob);
    this.player.setDepth(this.py);
  }

  private setIdlePose(): void {
    this.walkClock = 0;
    this.walkFrame = 0;
    this.player.setTexture(playerTextureKey(this.facing, 0));
    this.player.setPosition(Math.round(this.px), Math.round(this.py));
    this.player.setDepth(this.py);
  }

  private collides(px: number, py: number): boolean {
    const half = 5;
    const left = px - half;
    const right = px + half - 1;
    const top = py - 8;
    const bottom = py - 1;
    if (left < 0 || top < 0 || right >= WORLD_PX || bottom >= WORLD_PX) return true;
    const x0 = Math.floor(left / TILE);
    const x1 = Math.floor(right / TILE);
    const y0 = Math.floor(top / TILE);
    const y1 = Math.floor(bottom / TILE);
    for (let ty = y0; ty <= y1; ty += 1) {
      for (let tx = x0; tx <= x1; tx += 1) {
        if (isSolidAt(this.map, this.bridge.state, tx, ty)) return true;
      }
    }
    return false;
  }

  // ── 目标格与提示 ───────────────────────────────────────

  private playerTile(): { x: number; y: number } {
    return {
      x: Math.floor(this.px / TILE),
      y: Math.floor((this.py - 1) / TILE),
    };
  }

  private targetTile(): { x: number; y: number } {
    const tile = this.playerTile();
    const d = facingDelta(this.facing);
    return { x: tile.x + d.dx, y: tile.y + d.dy };
  }

  private interactableAt(x: number, y: number): Interactable | undefined {
    return this.map.interactables.find((it) => it.x === x && it.y === y);
  }

  private npcAt(x: number, y: number): NpcPlacement | undefined {
    return this.map.npcs.find((npc) => {
      const pos = this.npcPositions[npc.id];
      return pos && pos.x === x && pos.y === y;
    });
  }

  /** 按 sim 日程把 NPC 投影到 v0 地图并更新精灵位置。 */
  private updateNpcs(): void {
    const state = this.bridge.state;
    for (const npc of this.map.npcs) {
      const sched = this.bridge.npcPosition(npc.id);
      if (!sched) continue;
      const spot = projectSchedulePosition(sched.place, sched.x, sched.y);
      const cur = this.npcPositions[npc.id];
      if (cur && cur.x === spot.x && cur.y === spot.y) continue;
      this.npcPositions[npc.id] = { x: spot.x, y: spot.y };
      const entry = this.npcSprites[npc.id];
      if (!entry) continue;
      entry.sprite
        .setPosition(spot.x * TILE + TILE / 2, spot.y * TILE + TILE - 1)
        .setDepth(spot.y * TILE + TILE - 1);
      entry.label
        .setPosition(spot.x * TILE + 8, spot.y * TILE - 2)
        .setDepth(30);
    }
  }

  private promptFor(x: number, y: number): string | null {
    const interactable = this.interactableAt(x, y);
    if (interactable) return `[E] ${interactable.label}`;
    const npc = this.npcAt(x, y);
    if (npc) return `[E] 和${npc.name}说话`;
    const tile = this.bridge.getTile(x, y);
    if (tile.tilled && !tile.watered) return '[E] 浇水';
    if (tile.crop) return '[空格] 收获';
    if (tile.tilled && !tile.crop) return '[空格] 播种';
    if (this.bridge.dropsAt(x, y).length > 0) return '[空格] 拾取';
    const kind = effectiveKindAt(this.map, this.bridge.state, x, y);
    if (kind === 'tree') return '[空格] 砍树';
    if (kind === 'stone') return '[空格] 清石头';
    if (kind === 'soil' && !tile.tilled) return '[空格] 锄地';
    return null;
  }

  private updateTarget(): void {
    const { x, y } = this.targetTile();
    const key = this.bridge.version * 100000 + (inBounds(x, y) ? y * 100 + x : -1);
    if (key === this.lastTargetKey) return;
    this.lastTargetKey = key;
    this.targetG.clear();
    if (inBounds(x, y)) {
      this.targetG.lineStyle(1, 0xf4f1d0, 0.85);
      this.targetG.strokeRect(x * TILE, y * TILE, TILE, TILE);
    }
    if (uiState.panel !== 'none') {
      this.promptText.setVisible(false);
      return;
    }
    const prompt = inBounds(x, y) ? this.promptFor(x, y) : null;
    if (prompt) {
      this.promptText.setText(prompt).setPosition(x * TILE + 8, y * TILE - 2).setVisible(true);
    } else {
      this.promptText.setVisible(false);
    }
  }

  private redrawCrops(): void {
    drawCropsLayer(this.cropG, this.bridge);
    drawDropsLayer(this.dropsG, this.bridge);
    this.lastTargetKey = -1;
  }

  /** 存档覆盖变化后重画地面、树、作物、掉落。 */
  private refreshWorld(): void {
    drawGround(this.groundG, this.map, this.bridge.state);
    for (const [index, sprite] of this.treeSprites) {
      const y = Math.floor(index / this.map.size);
      const x = index - y * this.map.size;
      const tile = this.bridge.state.tiles[stateTileKey(x, y)];
      sprite.setVisible(tile?.kind !== 'grass');
    }
    this.redrawCrops();
  }

  private syncDom(): void {
    syncDom(this.bridge, uiState, {
      playerX: Math.round(this.px),
      playerY: Math.round(this.py),
      npcs: this.npcPositions,
    });
  }

  // ── 离散按键 ───────────────────────────────────────────

  private justDown(...names: string[]): boolean {
    let pressed = false;
    for (const name of names) {
      const key = this.keys[name];
      if (key && Phaser.Input.Keyboard.JustDown(key)) pressed = true;
    }
    return pressed;
  }

  private handleGameplayKeys(): void {
    if (this.justDown('SPACE')) this.doSpaceAction();
    if (this.justDown('E')) this.doInteract();
    if (this.justDown('ONE')) this.selectSeed(0);
    if (this.justDown('TWO')) this.selectSeed(1);
    if (this.justDown('TAB', 'I')) openPanel('backpack');
    if (this.justDown('F1')) openPanel('help');
  }

  private handlePanelKeys(): void {
    if (uiState.inputMode) {
      if (this.justDown('ESC')) handlePanelKey('cancel', this.bridge, this.time.now);
      return;
    }
    if (this.justDown('UP', 'W')) handlePanelKey('up', this.bridge, this.time.now);
    if (this.justDown('DOWN', 'S')) handlePanelKey('down', this.bridge, this.time.now);
    if (this.justDown('SPACE', 'E', 'ENTER')) {
      handlePanelKey('confirm', this.bridge, this.time.now);
    }
    if (this.justDown('ESC')) handlePanelKey('cancel', this.bridge, this.time.now);
    if (this.justDown('TAB', 'I')) handlePanelKey('backpack', this.bridge, this.time.now);
  }

  private selectSeed(slot: number): void {
    const result = this.bridge.selectSeedSlot(slot);
    showToast(result.message, this.time.now);
  }

  private doSpaceAction(): void {
    const { x, y } = this.targetTile();
    const kind = effectiveKindAt(this.map, this.bridge.state, x, y);
    const result = this.bridge.spaceAction(x, y, kind);
    showToast(result.message, this.time.now);
    this.redrawCrops();
  }

  private doInteract(): void {
    const { x, y } = this.targetTile();
    const water = this.bridge.waterIfPossible(x, y);
    if (water) {
      showToast(water.message, this.time.now);
      this.redrawCrops();
      return;
    }
    const interactable = this.interactableAt(x, y);
    if (interactable) {
      this.useInteractable(interactable);
      return;
    }
    const npc = this.npcAt(x, y);
    if (npc) {
      this.openDialog(npc.id);
      return;
    }
    showToast('这里没有什么可以交互的', this.time.now);
  }

  private useInteractable(interactable: Interactable): void {
    switch (interactable.kind) {
      case 'bed': {
        const report = this.bridge.sleep();
        this.redrawCrops();
        showToast(
          report.payout > 0
            ? `第 ${report.day} 天 · 出货入账 ${report.payout} 金币`
            : `第 ${report.day} 天 · 体力恢复了`,
          this.time.now,
        );
        break;
      }
      case 'shop':
        openPanel('shop');
        break;
      case 'board':
        openPanel('board');
        break;
      case 'shipbox': {
        const result = this.bridge.shipAll();
        showToast(result.message, this.time.now);
        break;
      }
      default:
        break;
    }
  }

  private openDialog(npcId: string): void {
    this.bridge.meetNpc(npcId);
    uiState.dialog = { npcId, line: this.bridge.npcLine(npcId, 'greet') };
    openPanel('dialog');
    // openPanel 会把 cursor 归零；dialog 在 openPanel 之前赋值，保持引用
  }
}
