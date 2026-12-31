import { expect, test } from '@playwright/test';
import { attr, hold, plantAndWaterPlot, standBelowPlot, waitReady } from './helpers';

test('first-plant: 键盘 90 秒内完成锄地→选种→播种→浇水', async ({ page }) => {
  const started = Date.now();
  await page.goto('/');
  await waitReady(page);

  await standBelowPlot(page);
  await hold(page, 'Space', 80);
  expect(await attr(page, 'tutorial-step')).toBe('2');
  expect(await attr(page, 'energy')).toBe('98');

  await hold(page, 'Digit1', 80);
  expect(await attr(page, 'tutorial-step')).toBe('3');

  await hold(page, 'Space', 80);
  expect(await attr(page, 'tutorial-step')).toBe('4');
  expect(await attr(page, 'crops')).toBe('1');

  await hold(page, 'KeyE', 80);
  expect(await attr(page, 'tutorial-step')).toBe('done');
  expect(await attr(page, 'watered')).toBe('1');
  expect(await attr(page, 'energy')).toBe('97');

  expect(Date.now() - started).toBeLessThan(90_000);
});

test('first-plant: 辅助函数一次跑通播种与浇水', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  await plantAndWaterPlot(page);
  expect(await attr(page, 'crops')).toBe('1');
  expect(await attr(page, 'watered')).toBe('1');
});
