// 把游戏状态写到 <body data-*>，供 e2e 断言。无 document 时（vitest）为空操作。

import { seasonOfDay } from '../sim/constants';
import { sellPriceFor } from '../sim/pricing';
import type { SimBridge } from './simBridge';
import type { UiState } from './uiState';

export interface DomNpcPosition {
  x: number;
  y: number;
  region?: string;
}

export interface DomExtra {
  playerX: number;
  playerY: number;
  npcs?: Record<string, DomNpcPosition>;
  reducedMotion?: boolean;
  waterFrame?: number;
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
  dataset.parsnip = String(bridge.countItem('parsnip'));
  dataset.wood = String(bridge.countItem('wood'));
  dataset.stone = String(bridge.countItem('stone'));
  let crops = 0;
  let watered = 0;
  for (const tile of Object.values(s.tiles)) {
    if (tile.crop) crops += 1;
    if (tile.watered) watered += 1;
  }
  dataset.crops = String(crops);
  dataset.watered = String(watered);
  const quest = bridge.boardQuestInfo();
  dataset.quest = quest.status;
  dataset.questHave = String(quest.have);
  dataset.questCanTurnIn = quest.canTurnIn ? 'true' : 'false';
  for (const [id, npc] of Object.entries(s.npcs)) {
    const cap = `${id.charAt(0).toUpperCase()}${id.slice(1)}`;
    dataset[`hearts${cap}`] = String(npc.hearts);
  }
  if (extra.npcs) {
    for (const [id, pos] of Object.entries(extra.npcs)) {
      const cap = `${id.charAt(0).toUpperCase()}${id.slice(1)}`;
      dataset[`npc${cap}X`] = String(pos.x);
      dataset[`npc${cap}Y`] = String(pos.y);
    }
  }
  dataset.region = bridge.region();
  dataset.weather = bridge.weather();
  dataset.season = String(seasonOfDay(s.day));
  dataset.slot = String(bridge.slot);
  dataset.festival = bridge.festivalDoneToday()
    ? 'done'
    : bridge.festivalToday()
      ? 'open'
      : 'none';
  dataset.festivalPaused = bridge.clockPaused() ? 'true' : 'false';
  dataset.market = bridge.market ? 'true' : 'false';
  dataset.marketProgress = String(bridge.marketProgress());
  dataset.marketOrder = bridge.marketOrder()?.crop ?? '';
  dataset.marketRemaining = String(bridge.market ? Math.ceil(bridge.market.remainingMs) : 0);
  for (const [id, pos] of Object.entries(extra.npcs ?? {})) {
    if (pos.region === undefined) continue;
    const cap = `${id.charAt(0).toUpperCase()}${id.slice(1)}`;
    dataset[`npc${cap}Region`] = pos.region;
  }
  dataset.sellParsnip = String(sellPriceFor(s, 'parsnip') ?? 0);
  dataset.calendar = bridge.calendarLines().join('|');
  dataset.lights = bridge.seenWindows().map((w) => `${w.npcId}:${w.state}`).join(',');
  dataset.windows = bridge
    .windowStates()
    .map((w) => `${w.npcId}:${w.state}`)
    .join(',');
  dataset.night = bridge.nightActive() ? 'true' : 'false';
  dataset.ledger = bridge.ledgerOpen() ? 'open' : 'closed';
  dataset.fishing = bridge.fishing?.active ? 'true' : 'false';
  dataset.record = bridge.currentRecord().id;
  dataset.records = bridge.collectedRecords().join(',');
  dataset.fundBuilt = bridge.fundBuilt().join(',');
  dataset.festivalKind = bridge.festivalKind() ?? 'none';
  dataset.lantern = bridge.lantern ? 'true' : 'false';
  dataset.board = bridge.boardOpen() ? 'open' : 'closed';
  dataset.boardCards = String(bridge.boardCardRows().length);
  dataset.boardQuestions = String(bridge.boardQuestions().length);
  dataset.chronicle = bridge
    .chronicleAnchors()
    .map((row) => `${row.npcId}:${row.anchor}`)
    .join(',');
  dataset.evaluation = bridge.evaluationLines().join('|');
  dataset.reputation = bridge.state.reputation.verdict;
  dataset.newspaper = bridge.newspaper()?.title ?? '';
  dataset.offline = bridge.state.offline.shown ? 'shown' : 'pending';
  dataset.porch = bridge.porchWaiting() ? 'waiting' : bridge.state.porch.choice ?? 'none';
  dataset.porchSlip = bridge.porchSlip() ? 'yes' : 'no';
  dataset.letters = String(bridge.pendingLetters().length);
  dataset.story = bridge.storySummary();
  dataset.storyDone = String(bridge.storyRows().filter((row) => row.kind === 'main' && row.done).length);
  dataset.storyRows = bridge
    .storyRows()
    .map((row) => `${row.id}:${row.progress}${row.done ? 'ok' : ''}`)
    .join(',');
  dataset.commitments = String(bridge.pendingCommitments().length);
  dataset.defenseLog = String(s.defense.log.length);
  dataset.llmConfigured = bridge.llmConfigured() ? 'true' : 'false';
  dataset.llmUsed = String(bridge.llmUsed());
  dataset.llmRemaining = String(bridge.llmRemaining());
  dataset.reducedMotion = extra.reducedMotion ? 'true' : 'false';
  dataset.waterFrame = String(extra.waterFrame ?? 0);
  dataset.telemetry = String(bridge.telemetry.count());
  dataset.ready = 'true';
}
