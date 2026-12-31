import Phaser from 'phaser';
import { facingDelta, resolveDirection } from '../input/keyMap';
import { handlePanelKey, handleTextKey } from '../input/panelKeys';
import { npcs } from '../data';
import {
  drawCropsLayer,
  drawGround,
  drawNightOverlay,
  drawRain,
  drawWaterLayer,
  roofRowsFor,
  seasonTint,
} from '../render/draw';
import {
  CHARS_KEY,
  TILES_KEY,
  WALK_FRAMES,
  npcFacing,
  npcTextureKey,
  playerTextureKey,
  treeFrame,
} from '../render/textures';
import { playFootstep, playSfx, toggleSfxMuted } from '../audio/sfx';
import {
  effectiveKindAt,
  getRegionMap,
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
import { seasonOfDay } from '../sim/constants';
import { regionOfState, regionTiles } from '../sim/regions';
import { weatherForDay, weatherOf } from '../sim/weather';
import { WINDOW_STATES } from '../sim/lights';
import { playMotif, startBgm } from '../audio/synth';
import type { Facing, RegionId, Season } from '../sim/state';
import { syncDom } from '../ui/domState';
import { syncA11y } from '../ui/a11y';
import { SimBridge, type StorageLike } from '../ui/simBridge';
import { openPanel, resetUiState, showToast, uiState } from '../ui/uiState';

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
  private regionId: RegionId = 'farm';
  private keys!: KeyMap;
  private player!: Phaser.GameObjects.Image;
  private groundRT!: Phaser.GameObjects.RenderTexture;
  private waterRT!: Phaser.GameObjects.RenderTexture;
  private waterRT2!: Phaser.GameObjects.RenderTexture;
  private cropRT!: Phaser.GameObjects.RenderTexture;
  private targetG!: Phaser.GameObjects.Graphics;
  private rainG!: Phaser.GameObjects.Graphics;
  private windowG!: Phaser.GameObjects.Graphics;
  private treeSprites = new Map<number, Phaser.GameObjects.Image>();
  private buildingLabels: Phaser.GameObjects.Text[] = [];
  private npcSprites: Record<
    string,
    { sprite: Phaser.GameObjects.Image; label: Phaser.GameObjects.Text }
  > = {};
  private npcPositions: Record<string, { x: number; y: number; region: RegionId }> = {};
  private lastVersion = -1;
  private nightOverlay!: Phaser.GameObjects.Rectangle;
  private promptText!: Phaser.GameObjects.Text;

  private px = 0;
  private py = 0;
  private facing: Facing = 'down';
  private walkClock = 0;
  private walkFrame = 0;
  private waterFrame = 0;
  private rainFrame = 0;
  private lastTargetKey = -1;
  private reducedMotion = false;
  private lastSeason: Season | null = null;
  private transitioning = false;
  private lastPanel = 'none';
  private lastCursor = 0;
  private stepCount = 0;
  private cropSig = '';
  private perfFrames = 0;
  private perfSince = 0;

  constructor() {
    super('World');
  }

  create(): void {
    const storage = safeStorage();
    this.bridge = SimBridge.loadOrDefault(storage, () => Date.now(), {
      start: getRegionMap('farm').start,
    });
    this.registry.set('bridge', this.bridge);
    this.bridge.beginSession({ slot: this.bridge.slot });
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => this.bridge.endSession('pagehide'));
      window.addEventListener('beforeunload', () => this.bridge.track('quit'));
    }
    resetUiState();
    this.transitioning = false;
    this.treeSprites = new Map();
    this.buildingLabels = [];
    this.npcSprites = {};
    this.npcPositions = {};

    // 地面与水
    this.groundRT = this.add.renderTexture(0, 0, WORLD_PX, WORLD_PX).setOrigin(0, 0).setDepth(0);
    this.waterRT = this.add.renderTexture(0, 0, WORLD_PX, WORLD_PX).setOrigin(0, 0).setDepth(1);
    this.waterRT2 = this.add
      .renderTexture(0, 0, WORLD_PX, WORLD_PX)
      .setOrigin(0, 0)
      .setDepth(1)
      .setVisible(false);
    this.cropRT = this.add.renderTexture(0, 0, WORLD_PX, WORLD_PX).setOrigin(0, 0).setDepth(5);
    this.targetG = this.add.graphics().setDepth(6);
    this.windowG = this.add.graphics().setDepth(7);

    // 玩家
    this.px = this.bridge.state.player.x * TILE + TILE / 2;
    this.py = this.bridge.state.player.y * TILE + TILE - 1;
    this.facing = this.bridge.state.player.facing;
    this.player = this.add
      .image(this.px, this.py, CHARS_KEY, playerTextureKey(this.bridge.state.player.facing, 0))
      .setOrigin(0.5, 1)
      .setDepth(this.py);

    // NPC：8 位居民，精灵常驻，按日程投影所在区域显隐
    for (const npc of npcs) {
      const sprite = this.add
        .image(0, 0, CHARS_KEY, npcTextureKey(npc.id, npcFacing(npc.id), 0))
        .setOrigin(0.5, 1)
        .setVisible(false);
      const label = this.add
        .text(0, 0, npc.name, {
          fontFamily: 'monospace',
          fontSize: '8px',
          color: '#f4f1d0',
          backgroundColor: '#2b2320',
          padding: { x: 1, y: 0 },
        })
        .setOrigin(0.5, 1)
        .setDepth(30)
        .setVisible(false);
      this.npcSprites[npc.id] = { sprite, label };
    }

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

    // 雨
    this.rainG = this.add.graphics().setScrollFactor(0).setDepth(58);

    // 交互提示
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

    if (typeof matchMedia === 'function') {
      this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    this.loadRegion(this.bridge.region(), null, true);
    this.updateNpcs();

    this.time.addEvent({
      delay: 600,
      loop: true,
      callback: () => {
        if (this.reducedMotion) return;
        this.waterFrame = 1 - this.waterFrame;
        // 两帧水面在 loadRegion 时各画一次，这里只切可见性，不重画。
        this.waterRT.setVisible(this.waterFrame === 0);
        this.waterRT2.setVisible(this.waterFrame === 1);
        if (weatherOf(this.bridge.state) === 'rainy') {
          this.rainFrame = 1 - this.rainFrame;
          drawRain(this.rainG, this.rainFrame, 480, 270);
        }
      },
    });

    // 键盘
    const keyboard = this.input.keyboard!;
    this.keys = keyboard.addKeys(
      'W,A,S,D,UP,DOWN,LEFT,RIGHT,SPACE,E,ONE,TWO,TAB,I,ESC,ENTER,F1,F2,C,B,G,F,V,N,J,M',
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
        event.key === 'F2' ||
        event.key.startsWith('Arrow')
      ) {
        event.preventDefault();
      }
    });

    this.scene.launch('UI');

    if (typeof window !== 'undefined') {
      (window as unknown as { __town?: unknown }).__town = {
        bridge: this.bridge,
        weatherForDay,
        teleport: (x: number, y: number) => this.teleport(x, y),
        switchRegion: (target: RegionId, spawn?: { x: number; y: number }) => {
          const result = this.bridge.switchRegion(target, spawn);
          this.loadRegion(target, spawn ?? null, true);
          return result;
        },
      };
    }

    this.lastVersion = this.bridge.version;
    this.syncDom();
  }

  /** 载入一个区域：重建树木与招牌，重画地面，可选设置出生点。 */
  private loadRegion(region: RegionId, spawn: { x: number; y: number } | null, first = false): void {
    this.regionId = region;
    this.map = getRegionMap(region);

    for (const sprite of this.treeSprites.values()) sprite.destroy();
    this.treeSprites.clear();
    for (const tree of this.map.trees) {
      const sprite = this.add
        .image(tree.x * TILE + 8, tree.y * TILE + 16, TILES_KEY, treeFrame(tree.x, tree.y))
        .setOrigin(0.5, 1)
        .setDepth(tree.y * TILE + 15);
      this.treeSprites.set(mapIndex(tree.x, tree.y), sprite);
    }
    for (const label of this.buildingLabels) label.destroy();
    this.buildingLabels = [];
    for (const building of this.map.buildings) {
      const label = this.add
        .text(
          building.x * TILE + (building.w * TILE) / 2,
          building.y * TILE - 3,
          building.label,
          {
            fontFamily: 'monospace',
            fontSize: '8px',
            color: '#f4f1d0',
            backgroundColor: '#2b2320',
            padding: { x: 2, y: 1 },
          },
        )
        .setOrigin(0.5, 1)
        .setDepth(2);
      this.buildingLabels.push(label);
    }

    if (spawn) {
      this.bridge.state.player.x = spawn.x;
      this.bridge.state.player.y = spawn.y;
    }
    if (!first || spawn) {
      const pos = this.bridge.state.player;
      this.px = pos.x * TILE + TILE / 2;
      this.py = pos.y * TILE + TILE - 1;
      this.facing = pos.facing;
      this.player.setPosition(Math.round(this.px), Math.round(this.py)).setDepth(this.py);
    }

    this.lastSeason = seasonOfDay(this.bridge.state.day);
    this.cropSig = '';
    drawGround(this.groundRT, this.map, this.bridge.state, this.lastSeason, this.bridge.festivalToday());
    drawWaterLayer(this.waterRT, this.map, 0);
    drawWaterLayer(this.waterRT2, this.map, 1);
    this.waterRT.setVisible(this.waterFrame === 0);
    this.waterRT2.setVisible(this.waterFrame === 1);
    this.applySeasonTint();
    this.applyWeather();
    this.refreshWorld();
    this.updateNpcs();
    this.refreshWindows();
    this.lastTargetKey = -1;
  }

  /** M06：每户窗户按当天状态画 4 种样式；靠近时记进「已见窗灯」。 */
  private refreshWindows(): void {
    const g = this.windowG;
    g.clear();
    for (const npc of npcs) {
      const building = this.map.buildings.find(
        (b) => b.doorX === npc.home.x && b.doorY === npc.home.y,
      );
      if (!building) continue;
      const state = this.bridge.windowState(npc.id);
      const def = WINDOW_STATES[state];
      const roofRows = roofRowsFor(building);
      const wx = (building.x + building.w - 2) * TILE + 3;
      const wy = (building.y + roofRows) * TILE + 3;
      g.fillStyle(0x20141a, 1);
      g.fillRect(wx, wy, 10, 10);
      g.fillStyle(Number.parseInt(def.color.slice(1), 16), 1);
      g.fillRect(wx + 1, wy + 1, 8, 8);
      g.fillStyle(0x20141a, 1);
      g.fillRect(wx + 4, wy + 1, 1, 8);
      g.fillRect(wx + 1, wy + 4, 8, 1);
      if (state === 3) {
        g.fillStyle(0xc8c0b0, 0.8);
        g.fillRect(wx + 2, wy - 3, 5, 2);
      }
    }
    if (this.regionId === 'town' && this.bridge.isBuilt('lamps')) {
      const night = this.bridge.state.minutes >= 18 * 60;
      for (const [lx, ly] of [
        [32, 26],
        [9, 32],
        [43, 32],
        [52, 32],
      ]) {
        const px = lx * TILE + 6;
        const py = ly * TILE + 2;
        g.fillStyle(0x4a3324, 1);
        g.fillRect(px + 1, py, 2, 8);
        g.fillStyle(night ? 0xffd54a : 0x8a7a5a, 1);
        g.fillRect(px, py - 2, 4, 4);
      }
    }
  }

  private noteWindows(): void {
    for (const npc of npcs) {
      if (this.map.buildings.every((b) => !(b.doorX === npc.home.x && b.doorY === npc.home.y))) {
        continue;
      }
      const dx = Math.abs(npc.home.x - this.bridge.state.player.x);
      const dy = Math.abs(npc.home.y - this.bridge.state.player.y);
      if (Math.max(dx, dy) > 8) continue;
      const before = this.bridge.seenWindow(npc.id);
      const after = this.bridge.seeWindow(npc.id);
      if (before !== after) this.refreshWindows();
    }
  }

  private applySeasonTint(): void {
    const tint = seasonTint(seasonOfDay(this.bridge.state.day));
    this.groundRT.setTint(tint);
    for (const sprite of this.treeSprites.values()) sprite.setTint(tint);
  }

  private applyWeather(): void {
    const rainy = weatherOf(this.bridge.state) === 'rainy';
    this.rainG.clear();
    if (rainy) drawRain(this.rainG, this.rainFrame, 480, 270);
  }

  update(_time: number, delta: number): void {
    const safeDelta = Math.min(delta, 100);
    if (this.bridge.version !== this.lastVersion) {
      this.lastVersion = this.bridge.version;
      this.refreshWorld();
    }

    if (uiState.pendingReload) {
      uiState.pendingReload = false;
      this.reloadFromState();
    }

    if (uiState.panel === 'none') {
      if (this.bridge.porchWaiting()) {
        this.bridge.porchKnock();
        openPanel('porch');
        showToast('敲门声两下 · 门外是阿歌', this.time.now);
      } else if (this.bridge.state.offline.shown === false) {
        openPanel('offline');
      }
      const note = this.bridge.pollStoryNote();
      if (note) {
        showToast(note, this.time.now);
        playSfx('whisper', 0.45);
      }
      const rolled = this.bridge.tick(safeDelta).dayRolled;
      if (rolled) {
        this.onDayRolled();
      }
      if (this.bridge.market) {
        const settled = this.bridge.marketTick(safeDelta);
        if (settled) {
          showToast(settled.message, this.time.now);
          this.redrawCrops();
        }
      }
      this.handleMovement(safeDelta);
      this.handleGameplayKeys();
    } else {
      this.handlePanelKeys();
      this.setIdlePose();
    }

    if (this.bridge.fishing?.active) this.bridge.fishingTick(safeDelta);
    this.noteWindows();
    const bgm = this.bridge.bgm();
    if (bgm.layer) startBgm(bgm.layer, bgm.bpm);
    drawNightOverlay(this.nightOverlay, this.bridge.state.minutes);
    this.updateNpcs();
    this.updateTarget();
    this.panelSounds();
    this.samplePerf();
    this.syncDom();
    syncA11y(this.bridge, uiState);
  }

  /** 每 10 秒记一条 perf_sample（设计文档 §11.1 事件清单）。 */
  private samplePerf(): void {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.perfFrames += 1;
    if (this.perfSince === 0) {
      this.perfSince = nowMs;
      return;
    }
    const elapsed = nowMs - this.perfSince;
    if (elapsed < 10_000) return;
    const fps = (this.perfFrames * 1000) / elapsed;
    this.bridge.track('perf_sample', { fps: Math.round(fps * 10) / 10 });
    this.perfFrames = 0;
    this.perfSince = nowMs;
  }

  private panelSounds(): void {
    if (uiState.panel !== this.lastPanel) {
      if (uiState.panel === 'none') playSfx('page', 0.3, 0.85);
      else if (uiState.panel === 'dialog') playSfx('dialog', 0.45);
      else if (uiState.panel === 'record' || uiState.panel === 'testimony') playSfx('whisper', 0.5);
      else playSfx('page', 0.4);
      this.lastPanel = uiState.panel;
      this.lastCursor = uiState.cursor;
    } else if (uiState.cursor !== this.lastCursor) {
      this.lastCursor = uiState.cursor;
      playSfx('page', 0.22, 1.2);
    }
  }

  private onDayRolled(): void {
    this.redrawCrops();
    const state = this.bridge.state;
    const season = seasonOfDay(state.day);
    if (season !== this.lastSeason) {
      this.lastSeason = season;
      drawGround(this.groundRT, this.map, this.bridge.state, season, this.bridge.festivalToday());
      this.applySeasonTint();
      this.refreshTrees();
    }
    this.applyWeather();
    const weather = weatherOf(state) === 'rainy' ? '雨' : '晴';
    showToast(`第 ${state.day} 天 · ${weather}`, this.time.now);
  }

  /** 调试/测试用：把玩家放到指定格（不改变存档语义）。 */
  private teleport(x: number, y: number): void {
    this.px = x * TILE + TILE / 2;
    this.py = y * TILE + TILE - 1;
    this.bridge.state.player.x = x;
    this.bridge.state.player.y = y;
    this.player.setPosition(Math.round(this.px), Math.round(this.py)).setDepth(this.py);
    this.lastTargetKey = -1;
  }

  private reloadFromState(): void {
    this.bridge.state.player.facing = this.facing;
    this.loadRegion(regionOfState(this.bridge.state), null, true);
    const pos = this.bridge.state.player;
    this.px = pos.x * TILE + TILE / 2;
    this.py = pos.y * TILE + TILE - 1;
    this.player.setPosition(Math.round(this.px), Math.round(this.py)).setDepth(this.py);
    this.refreshWorld();
  }

  // ── 移动与动画 ─────────────────────────────────────────

  private handleMovement(delta: number): void {
    if (this.transitioning) {
      this.setIdlePose();
      return;
    }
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
      this.walkFrame = (this.walkFrame + 1) % WALK_FRAMES;
      if (this.walkFrame % 2 === 1) playFootstep(this.stepCount++);
    }
    this.player.setTexture(CHARS_KEY, playerTextureKey(this.facing, this.walkFrame));
    const bob = !this.reducedMotion && this.walkFrame % 2 === 1 ? 1 : 0;
    this.player.setPosition(Math.round(this.px), Math.round(this.py) - bob);
    this.player.setDepth(this.py);
  }

  private setIdlePose(): void {
    this.walkClock = 0;
    this.walkFrame = 0;
    this.player.setTexture(CHARS_KEY, playerTextureKey(this.facing, 0));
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

  private warpAt(x: number, y: number): Interactable | undefined {
    return this.map.interactables.find((it) => it.kind === 'warp' && it.x === x && it.y === y);
  }

  private npcAt(x: number, y: number): NpcPlacement | undefined {
    for (const npc of npcs) {
      const pos = this.npcPositions[npc.id];
      if (pos && pos.region === this.regionId && pos.x === x && pos.y === y) {
        return { id: npc.id, name: npc.name, x, y, facing: 'down' };
      }
    }
    return undefined;
  }

  /** 按 sim 日程把 NPC 投影到当前区域并更新精灵位置与显隐。 */
  private updateNpcs(): void {
    for (const npc of npcs) {
      const sched = this.bridge.npcPosition(npc.id);
      const entry = this.npcSprites[npc.id];
      if (!sched) {
        // 离镇的居民不在日程里：渲染消失，也不能再被搭话。
        delete this.npcPositions[npc.id];
        if (entry) {
          entry.sprite.setVisible(false);
          entry.label.setVisible(false);
        }
        continue;
      }
      const spot = projectSchedulePosition(sched.place, sched.x, sched.y);
      const cur = this.npcPositions[npc.id];
      if (!cur || cur.x !== spot.x || cur.y !== spot.y || cur.region !== spot.region) {
        this.npcPositions[npc.id] = { x: spot.x, y: spot.y, region: spot.region };
        if (entry) {
          entry.sprite
            .setPosition(spot.x * TILE + TILE / 2, spot.y * TILE + TILE - 1)
            .setDepth(spot.y * TILE + TILE - 1);
          entry.label.setPosition(spot.x * TILE + 8, spot.y * TILE - 2).setDepth(30);
        }
      }
      if (!entry) continue;
      const visible = spot.region === this.regionId;
      entry.sprite.setVisible(visible);
      entry.label.setVisible(visible);
    }
  }

  private promptFor(x: number, y: number): string | null {
    const interactable = this.interactableAt(x, y);
    if (this.bridge.market && interactable?.kind === 'stall' && interactable.crop) {
      return `[E] 交付 ${interactable.label}`;
    }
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
    const tile = this.playerTile();
    const warp = this.warpAt(tile.x, tile.y);
    const key = this.bridge.version * 100000 + (inBounds(x, y) ? y * 100 + x : -1);
    if (key !== this.lastTargetKey) {
      this.lastTargetKey = key;
      this.targetG.clear();
      if (inBounds(x, y)) {
        this.targetG.lineStyle(1, 0xf4f1d0, 0.85);
        this.targetG.strokeRect(x * TILE, y * TILE, TILE, TILE);
      }
    }
    if (uiState.panel !== 'none') {
      this.promptText.setVisible(false);
      return;
    }
    if (warp) {
      this.promptText
        .setText(`[E] ${warp.label}`)
        .setPosition(tile.x * TILE + 8, tile.y * TILE - 2)
        .setVisible(true);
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
    const parts: string[] = [];
    for (const { x, y, tile } of regionTiles(this.bridge.state, this.regionId)) {
      if (!tile.tilled && !tile.crop) continue;
      parts.push(`${x},${y},${tile.tilled ? 1 : 0}${tile.watered ? 1 : 0}${tile.crop ? `${tile.crop.crop}${tile.crop.stage}` : ''}`);
    }
    for (const drop of this.bridge.drops()) {
      if (drop.region === this.regionId) parts.push(`${drop.x},${drop.y},${drop.item}`);
    }
    const sig = parts.join('|');
    if (sig === this.cropSig) return;
    this.cropSig = sig;
    drawCropsLayer(this.cropRT, this.bridge, this.regionId);
    this.lastTargetKey = -1;
  }

  private refreshTrees(): void {
    for (const [index, sprite] of this.treeSprites) {
      const y = Math.floor(index / this.map.size);
      const x = index - y * this.map.size;
      const tile = this.bridge.state.tiles[stateTileKey(this.regionId, x, y)];
      sprite.setVisible(tile?.kind !== 'grass');
    }
  }

  /** 存档覆盖变化后重画地面、树、作物、掉落。 */
  private refreshWorld(): void {
    const season = seasonOfDay(this.bridge.state.day);
    if (season !== this.lastSeason) {
      this.lastSeason = season;
      drawGround(this.groundRT, this.map, this.bridge.state, season, this.bridge.festivalToday());
      this.applySeasonTint();
    }
    this.refreshTrees();
    this.redrawCrops();
  }

  private syncDom(): void {
    syncDom(this.bridge, uiState, {
      playerX: Math.round(this.px),
      playerY: Math.round(this.py),
      npcs: this.npcPositions,
      reducedMotion: this.reducedMotion,
      waterFrame: this.waterFrame,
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
    if (this.justDown('TAB')) openPanel('map');
    if (this.justDown('I')) openPanel('backpack');
    if (this.justDown('C')) openPanel('craft');
    if (this.justDown('B')) openPanel('fund');
    if (this.justDown('G')) openPanel('record');
    if (this.justDown('V')) openPanel('testimony');
    if (this.justDown('N')) openPanel('newspaper');
    if (this.justDown('J')) openPanel('story');
    if (this.justDown('M')) {
      const muting = toggleSfxMuted();
      showToast(muting ? '音效：关（按 M 开启）' : '音效：开', this.time.now);
    }
    if (this.justDown('F')) this.doFishing();
    if (this.justDown('F2')) openPanel('slots');
    if (this.justDown('F1')) openPanel('help');
  }

  private doFishing(): void {
    if (this.bridge.fishing?.active) {
      const result = this.bridge.fishingReel();
      showToast(result.message, this.time.now);
      return;
    }
    const result = this.bridge.startFishing();
    showToast(result.message, this.time.now);
  }

  private handlePanelKeys(): void {
    if (uiState.inputMode) {
      if (this.justDown('ESC')) handlePanelKey('cancel', this.bridge, this.time.now);
      return;
    }
    if (this.justDown('UP', 'W')) handlePanelKey('up', this.bridge, this.time.now);
    if (this.justDown('DOWN', 'S')) handlePanelKey('down', this.bridge, this.time.now);
    if (this.justDown('SPACE', 'E', 'ENTER')) {
      const before = uiState.panel;
      handlePanelKey('confirm', this.bridge, this.time.now);
      if (uiState.panel !== before) playSfx('stamp', 0.45);
    }
    if (this.justDown('ESC')) handlePanelKey('cancel', this.bridge, this.time.now);
    if (this.justDown('TAB') && uiState.panel === 'backpack') {
      handlePanelKey('backpack', this.bridge, this.time.now);
    }
    if (this.justDown('I') && (uiState.panel === 'map' || uiState.panel === 'backpack')) {
      handlePanelKey('backpack', this.bridge, this.time.now);
    }
  }

  private selectSeed(slot: number): void {
    const result = this.bridge.selectSeedSlot(slot);
    showToast(result.message, this.time.now);
  }

  private doSpaceAction(): void {
    const { x, y } = this.targetTile();
    const kind = effectiveKindAt(this.map, this.bridge.state, x, y);
    const tile = this.bridge.getTile(x, y);
    const hadCrop = Boolean(tile.crop);
    const hadTilled = Boolean(tile.tilled);
    const hadDrop = this.bridge.dropsAt(x, y).length > 0;
    const result = this.bridge.spaceAction(x, y, kind);
    if (result.ok) {
      if (hadCrop || hadDrop) playSfx('harvest', 0.5);
      else if (kind === 'tree') playSfx('chop', 0.55);
      else if (kind === 'stone') playSfx('chop', 0.45, 1.3);
      else if (hadTilled) playSfx('hoe', 0.4, 1.15);
      else playSfx('hoe', 0.5);
    }
    showToast(result.message, this.time.now);
    this.redrawCrops();
  }

  private doInteract(): void {
    if (this.transitioning) return;
    const tile = this.playerTile();
    const warp = this.warpAt(tile.x, tile.y);
    if (warp) {
      this.doWarp(warp);
      return;
    }
    const { x, y } = this.targetTile();
    const interactable = this.interactableAt(x, y);
    if (this.bridge.market && interactable?.kind === 'stall' && interactable.crop) {
      const result = this.bridge.marketDeliver(interactable.crop);
      showToast(result.message, this.time.now);
      return;
    }
    const water = this.bridge.waterIfPossible(x, y);
    if (water) {
      if (water.ok) playSfx('water', 0.5);
      showToast(water.message, this.time.now);
      this.redrawCrops();
      return;
    }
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

  private doWarp(warp: Interactable): void {
    if (!warp.target) return;
    this.transitioning = true;
    playSfx('page', 0.3, 0.9);
    const cam = this.cameras.main;
    const target = warp.target;
    const spawn = warp.spawn ?? null;
    cam.fadeOut(100, 0, 0, 0);
    cam.once('camerafadeoutcomplete', () => {
      const result = this.bridge.switchRegion(target, spawn ?? undefined);
      this.loadRegion(target, spawn, true);
      this.transitioning = false;
      showToast(result.message, this.time.now);
      cam.fadeIn(120, 0, 0, 0);
    });
  }

  private useInteractable(interactable: Interactable): void {
    switch (interactable.kind) {
      case 'bed': {
        const report = this.bridge.sleep();
        this.onDayRolled();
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
      case 'festival': {
        playSfx('bell', 0.55);
        const kind = this.bridge.festivalKind();
        if (kind === 'summer_lantern' || kind === 'autumn_feast' || kind === 'winter_vigil') {
          this.openRitual(kind);
          break;
        }
        const result = this.bridge.startMarket();
        showToast(result.message, this.time.now);
        break;
      }
      default:
        break;
    }
  }

  private openRitual(kind: 'summer_lantern' | 'autumn_feast' | 'winter_vigil'): void {
    if (kind === 'summer_lantern') {
      const npcId = npcs[0]?.id ?? 'alan';
      const result = this.bridge.startLantern(npcId);
      showToast(result.message, this.time.now);
      if (result.ok) openPanel('lantern');
      return;
    }
    if (kind === 'autumn_feast') {
      const result = this.bridge.startFeast();
      showToast(result.message, this.time.now);
      if (result.ok) openPanel('feast');
      return;
    }
    const result = this.bridge.startVigil();
    showToast(result.message, this.time.now);
    if (result.ok) openPanel('vigil');
  }

  private openDialog(npcId: string): void {
    this.bridge.meetNpc(npcId);
    playMotif(this.bridge.npcMotifHz(npcId), 'accordion');
    const night = this.bridge.nightActive() && this.bridge.isNightWorker(npcId);
    const due = this.bridge.commitmentDueLine(npcId);
    const line = night
      ? this.bridge.nightSecret(npcId).message
      : due ?? this.bridge.npcLine(npcId, 'greet');
    uiState.dialog = { npcId, line };
    this.bridge.track('npc_talk', { npcId });
    openPanel('dialog');
  }
}
