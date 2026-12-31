import { expect, test } from '@playwright/test';
import { attr, waitReady } from './helpers';
import { plantAndWaterPlot } from './helpers';

const FIELDS = ['day', 'gold', 'energy', 'parsnip', 'crops', 'watered', 'tutorial-step', 'quest'] as const;

test('save-load: 刷新后 data-* 与字段一致', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await waitReady(page);
  await plantAndWaterPlot(page);

  const before: Record<string, string> = {};
  for (const key of FIELDS) before[key] = await attr(page, key);
  const tileX = Math.floor(Number(await attr(page, 'player-x')) / 16);
  const tileY = Math.floor((Number(await attr(page, 'player-y')) - 1) / 16);
  expect(before.crops).toBe('1');
  expect(before.watered).toBe('1');

  await page.reload();
  await waitReady(page);

  for (const key of FIELDS) expect(await attr(page, key), key).toBe(before[key]);
  expect(Math.floor(Number(await attr(page, 'player-x')) / 16)).toBe(tileX);
  expect(Math.floor((Number(await attr(page, 'player-y')) - 1) / 16)).toBe(tileY);
});
