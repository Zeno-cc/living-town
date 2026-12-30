// 把游戏状态写到 <body data-*>，供 e2e 断言。无 document 时（vitest）为空操作。

import type { SimBridge } from './simBridge';
import type { UiState } from './uiState';

export interface DomExtra {
  playerX: number;
  playerY: number;
}

export function syncDom(bridge: SimBridge, ui: UiState, extra: DomExtra): void {
  if (typeof document === 'undefined') return;
  const dataset = document.body.dataset;
  const s = bridge.state;
  const tutorial = bridge.tutorial();
  dataset.day = String(s.day);
  dataset.gold = String(Math.round(s.gold));
  dataset.energy = String(Math.round(s.energy));
  dataset.minutes = String(Math.floor(s.minutes));
  dataset.panel = ui.panel;
  dataset.dialogOpen = ui.panel === 'dialog' ? 'true' : 'false';
  dataset.inputMode = ui.inputMode ? 'true' : 'false';
  dataset.tutorialStep = tutorial ? String(tutorial.step) : 'done';
  dataset.playerX = String(Math.round(extra.playerX));
  dataset.playerY = String(Math.round(extra.playerY));
  dataset.facing = s.player.facing;
  dataset.seed = bridge.selectedSeed ?? '';
  dataset.ready = 'true';
}
