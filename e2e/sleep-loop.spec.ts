import { expect, test } from '@playwright/test';
import { attr, hold, plantAndWaterPlot, sleepAtBed, standBelowPlot, waitReady, walkTo } from './helpers';

test('sleep-loop: 睡到次日 data-day +1，金币按出货结算', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/');
  await waitReady(page);

  await plantAndWaterPlot(page);
  for (let i = 0; i < 2; i += 1) {
    await sleepAtBed(page);
    await standBelowPlot(page);
    await hold(page, 'KeyE', 80);
  }
  await sleepAtBed(page);
  expect(await attr(page, 'day')).toBe('4');

  // 收获
  await standBelowPlot(page);
  await hold(page, 'Space', 80);
  expect(Number(await attr(page, 'parsnip'))).toBe(1);

  // 出货到箱子里：先退回第 51 行，沿该行走到第 11 列，再向上到 (11,44)
  await walkTo(page, 232, 830);
  await walkTo(page, 184, 830);
  await walkTo(page, 184, 716);
  await hold(page, 'ArrowUp', 60);
  await hold(page, 'KeyE', 80);
  expect(await attr(page, 'parsnip')).toBe('0');

  const goldBefore = Number(await attr(page, 'gold'));
  const sellPrice = Number(await attr(page, 'sell-parsnip'));
  // 防风草基准价 20：日波动 ±20%（PRICE_SWING）× 年度价差 ±20%（YEAR_PRICE_BIAS）
  // → 13..29。每局 seed 不同，旧断言 16..24 会随年度价差抖动。
  expect(sellPrice).toBeGreaterThanOrEqual(13);
  expect(sellPrice).toBeLessThanOrEqual(29);
  await sleepAtBed(page, [
    [184, 830],
    [104, 830],
  ]);
  expect(await attr(page, 'day')).toBe('5');
  expect(Number(await attr(page, 'gold'))).toBe(goldBefore + sellPrice);
});
