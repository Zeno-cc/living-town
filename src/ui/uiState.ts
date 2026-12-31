// UI 面板共享状态：WorldScene 负责键盘与写入，UIScene 只负责按 version 重绘。

export type PanelId =
  | 'none'
  | 'backpack'
  | 'dialog'
  | 'board'
  | 'shop'
  | 'help'
  | 'slots'
  | 'map'
  | 'craft'
  | 'fund'
  | 'lantern'
  | 'feast'
  | 'vigil'
  | 'record'
  | 'testimony'
  | 'newspaper'
  | 'offline'
  | 'porch'
  | 'story';

export interface DialogState {
  npcId: string;
  line: string;
}

export type InputPurpose = 'free' | 'defense';

export interface UiState {
  panel: PanelId;
  cursor: number;
  dialog: DialogState | null;
  inputMode: boolean;
  inputPurpose: InputPurpose;
  inputText: string;
  toast: string;
  toastUntil: number;
  version: number;
  pendingReload: boolean;
  lanternChoice: number;
  lanternFreqs: number[];
  vigilPicked: string[];
}

export const uiState: UiState = {
  panel: 'none',
  cursor: 0,
  dialog: null,
  inputMode: false,
  inputPurpose: 'free',
  inputText: '',
  toast: '',
  toastUntil: 0,
  version: 0,
  pendingReload: false,
  lanternChoice: 0,
  lanternFreqs: [],
  vigilPicked: [],
};

export function bumpUi(): void {
  uiState.version += 1;
}

export function openPanel(panel: PanelId): void {
  uiState.panel = panel;
  uiState.cursor = 0;
  uiState.inputMode = false;
  uiState.inputPurpose = 'free';
  uiState.inputText = '';
  uiState.lanternChoice = 0;
  uiState.lanternFreqs = [];
  uiState.vigilPicked = [];
  bumpUi();
}

export function closePanel(): void {
  uiState.panel = 'none';
  uiState.cursor = 0;
  uiState.dialog = null;
  uiState.inputMode = false;
  uiState.inputPurpose = 'free';
  uiState.inputText = '';
  uiState.lanternFreqs = [];
  uiState.vigilPicked = [];
  bumpUi();
}

export function showToast(text: string, now: number): void {
  uiState.toast = text;
  uiState.toastUntil = now + 2200;
  bumpUi();
}

export function resetUiState(): void {
  uiState.panel = 'none';
  uiState.cursor = 0;
  uiState.dialog = null;
  uiState.inputMode = false;
  uiState.inputPurpose = 'free';
  uiState.inputText = '';
  uiState.toast = '';
  uiState.toastUntil = 0;
  uiState.pendingReload = false;
  uiState.lanternChoice = 0;
  uiState.lanternFreqs = [];
  uiState.vigilPicked = [];
  bumpUi();
}
