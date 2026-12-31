import { expect, test } from '@playwright/test';
import { attr, hold, waitReady, walkTo } from './helpers';

async function openAlanDialog(page: import('@playwright/test').Page): Promise<void> {
  await walkTo(page, 232, 828);
  await walkTo(page, 232, 684);
  await walkTo(page, 216, 684);
  await walkTo(page, 216, 508);
  await walkTo(page, 200, 508);
  await walkTo(page, 200, 476);
  await walkTo(page, 168, 476);
  await hold(page, 'ArrowUp', 60);
  await hold(page, 'KeyE', 80);
  await page.waitForFunction(() => document.body.dataset.dialogOpen === 'true');
}

test('a11y: 对话面板有焦点态，方向键移焦点，Esc 后释放', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await waitReady(page);
  await openAlanDialog(page);

  const readFocus = () =>
    page.evaluate(() => {
      const dialog = document.getElementById('a11y-dialog');
      const active = document.activeElement as HTMLElement | null;
      return {
        role: dialog?.getAttribute('role') ?? '',
        modal: dialog?.getAttribute('aria-modal') ?? '',
        activeRole: active?.getAttribute('role') ?? '',
        selected: active?.getAttribute('aria-selected') ?? '',
        index: active?.getAttribute('data-option-index') ?? '',
        inside: Boolean(dialog && active && dialog.contains(active)),
        label: active?.textContent ?? '',
      };
    });

  const first = await readFocus();
  expect(first.role).toBe('dialog');
  expect(first.modal).toBe('true');
  expect(first.inside).toBe(true);
  expect(first.activeRole).toBe('option');
  expect(first.selected).toBe('true');
  expect(first.index).toBe('0');
  expect(first.label.length).toBeGreaterThan(0);

  await hold(page, 'ArrowDown', 80);
  await expect.poll(async () => (await readFocus()).index).toBe('1');
  const second = await readFocus();
  expect(second.selected).toBe('true');
  expect(second.inside).toBe(true);

  await hold(page, 'Escape', 80);
  await page.waitForFunction(() => document.body.dataset.dialogOpen === 'false');
  const closed = await page.evaluate(() => {
    const dialog = document.getElementById('a11y-dialog');
    const active = document.activeElement as HTMLElement | null;
    return {
      children: dialog?.childElementCount ?? 0,
      stillInside: Boolean(dialog && active && dialog.contains(active)),
    };
  });
  expect(closed.children).toBe(0);
  expect(closed.stillInside).toBe(false);
});

test('a11y: toast 走 aria-live 区域', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  await hold(page, 'KeyM', 80);
  const live = await page.evaluate(() => {
    const node = document.getElementById('a11y-live');
    return { role: node?.getAttribute('role') ?? '', text: node?.textContent ?? '' };
  });
  expect(live.role).toBe('status');
  expect(live.text).toContain('音效');
});

test('a11y: reduced-motion 关闭水面动画并暴露状态', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await waitReady(page);
  await expect.poll(async () => attr(page, 'reduced-motion')).toBe('true');
  await page.waitForTimeout(1600);
  expect(await attr(page, 'water-frame')).toBe('0');
});

test('a11y: 默认允许水面动画（对照组）', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  expect(await attr(page, 'reduced-motion')).toBe('false');
  await page.waitForFunction(() => document.body.dataset.waterFrame === '1', undefined, {
    timeout: 5_000,
  });
});
