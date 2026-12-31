// 可访问性 DOM 镜像（设计文档 §11.3 #25）：
// 画布之外的读屏/键盘用户需要真实的焦点状态。对话面板打开时，把台词与选项放到
// 隐藏的 role=dialog 节点里，焦点跟着当前选项走；toast 走 aria-live。
// 视觉渲染仍在 Phaser 画布，这里只管语义与焦点。

import { dialogOptions } from '../input/panelKeys';
import type { SimBridge } from './simBridge';
import type { UiState } from './uiState';

export const A11Y_DIALOG_ID = 'a11y-dialog';
export const A11Y_LIVE_ID = 'a11y-live';

let dialogSig = '';
let liveText = '';

function hiddenBox(el: HTMLElement): HTMLElement {
  el.style.position = 'absolute';
  el.style.width = '1px';
  el.style.height = '1px';
  el.style.overflow = 'hidden';
  el.style.clip = 'rect(0 0 0 0)';
  el.style.whiteSpace = 'nowrap';
  return el;
}

function ensureDialog(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  let el = document.getElementById(A11Y_DIALOG_ID);
  if (!el) {
    el = document.createElement('div');
    el.id = A11Y_DIALOG_ID;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', '对话');
    document.body.appendChild(hiddenBox(el));
  }
  return el;
}

function ensureLive(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  let el = document.getElementById(A11Y_LIVE_ID);
  if (!el) {
    el = document.createElement('div');
    el.id = A11Y_LIVE_ID;
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(hiddenBox(el));
  }
  return el;
}

function renderDialog(
  container: HTMLElement,
  line: string,
  options: string[],
  cursor: number,
): void {
  const children: HTMLElement[] = [];
  const speech = document.createElement('p');
  speech.setAttribute('aria-live', 'polite');
  speech.textContent = line;
  children.push(speech);
  options.forEach((label, index) => {
    const option = document.createElement('div');
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', index === cursor ? 'true' : 'false');
    option.setAttribute('data-option-index', String(index));
    option.setAttribute('tabindex', '-1');
    option.textContent = label;
    children.push(option);
  });
  container.replaceChildren(...children);
  const active = container.querySelector<HTMLElement>('[aria-selected="true"]');
  active?.focus({ preventScroll: true });
}

/** 每帧调用，签名不变时零开销。 */
export function syncA11y(bridge: SimBridge, ui: UiState): void {
  if (typeof document === 'undefined') return;
  const dialog = ui.panel === 'dialog' ? ui.dialog : null;
  const options = dialog ? dialogOptions(bridge, dialog.npcId) : [];
  const sig = dialog
    ? `${dialog.npcId}|${dialog.line}|${ui.cursor}|${ui.inputMode ? ui.inputText : ''}|${options.join('\u0001')}`
    : '';
  if (sig !== dialogSig) {
    dialogSig = sig;
    const container = ensureDialog();
    if (container) {
      if (dialog) {
        renderDialog(container, dialog.line, options, ui.cursor);
      } else {
        const hadFocus = container.contains(document.activeElement);
        container.replaceChildren();
        if (hadFocus) {
          const game = document.getElementById('game');
          if (game) game.focus({ preventScroll: true });
        }
      }
    }
  }
  const live = ensureLive();
  if (live && ui.toast && ui.toast !== liveText) {
    liveText = ui.toast;
    live.textContent = ui.toast;
  }
}
