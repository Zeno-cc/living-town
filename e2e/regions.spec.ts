import { expect, test } from '@playwright/test';
import { attr, hold, waitReady } from './helpers';

test('regions: 农场 → 镇中心 → 农场，区域切换带过渡与提示', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await waitReady(page);
  expect(await attr(page, 'region')).toBe('farm');

  // 站到农场主路尽头 (44,42) 的路口上
  await page.evaluate(() => {
    const b = (window as unknown as { __town: { bridge: any } }).__town.bridge;
    b.state.player.x = 44;
    b.state.player.y = 42;
    b.save();
  });
  await page.reload();
  await waitReady(page);
  await hold(page, 'KeyE', 80);
  await page.waitForFunction(() => document.body.dataset.region === 'town');
  expect(await attr(page, 'region')).toBe('town');
  expect(await attr(page, 'player-x')).toBe('56');

  // 镇中心西口 (2,32) 回农场
  await page.evaluate(() => {
    const b = (window as unknown as { __town: { bridge: any } }).__town.bridge;
    b.state.player.x = 2;
    b.state.player.y = 32;
    b.save();
  });
  await page.reload();
  await waitReady(page);
  await hold(page, 'KeyE', 80);
  await page.waitForFunction(() => document.body.dataset.region === 'farm');
  expect(await attr(page, 'region')).toBe('farm');
});
