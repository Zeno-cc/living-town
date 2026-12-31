import { expect, test } from '@playwright/test';
import { attr, hold, waitReady } from './helpers';

test('save-slots: F2 存档面板切换 3 个存档槽，自动存档与重载保持', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await waitReady(page);
  expect(await attr(page, 'slot')).toBe('0');

  await hold(page, 'F2', 80);
  expect(await attr(page, 'panel')).toBe('slots');
  await hold(page, 'ArrowDown', 80);
  await hold(page, 'Space', 80);
  await page.waitForFunction(() => document.body.dataset.slot === '1');
  expect(await attr(page, 'panel')).toBe('none');
  expect(await attr(page, 'gold')).toBe('500');

  await page.reload();
  await waitReady(page);
  expect(await attr(page, 'slot')).toBe('1');

  await hold(page, 'F2', 80);
  await hold(page, 'Space', 80);
  await page.waitForFunction(() => document.body.dataset.slot === '0');
  expect(await attr(page, 'slot')).toBe('0');
});
