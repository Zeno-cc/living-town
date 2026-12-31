import { expect, test } from '@playwright/test';
import { attr, hold, plantAndWaterPlot, sleepAtBed, standBelowPlot, waitReady } from './helpers';

test('offline: 断网并阻断 /api 后跑通到第 3 天收获', async ({ page, context }) => {
  test.setTimeout(180_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.route('**/api/**', (route) => route.abort());

  await page.goto('/');
  await waitReady(page);
  await context.setOffline(true);

  await plantAndWaterPlot(page);
  for (let i = 0; i < 2; i += 1) {
    await sleepAtBed(page);
    await standBelowPlot(page);
    await hold(page, 'KeyE', 80);
  }
  await sleepAtBed(page);
  expect(await attr(page, 'day')).toBe('4');

  await standBelowPlot(page);
  await hold(page, 'Space', 80);
  expect(Number(await attr(page, 'parsnip'))).toBe(1);
  expect(pageErrors).toEqual([]);
});
