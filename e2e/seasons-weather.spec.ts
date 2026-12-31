import { expect, test } from '@playwright/test';
import { attr, waitReady } from './helpers';

test('seasons: 第 28 天换季，非当季作物枯萎并切换季节配色', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await waitReady(page);
  expect(await attr(page, 'season')).toBe('0');

  await page.evaluate(() => {
    const t = (window as unknown as { __town: { bridge: any } }).__town;
    const b = t.bridge;
    b.state.day = 28;
    b.switchRegion('farm', { x: 14, y: 51 });
    b.till(14, 47, 'soil');
    b.plant(14, 47);
    const key = 47 * 64 + 14;
    b.state.tiles[key].crop.daysGrown = 2;
    b.state.tiles[key].watered = true;
    b.sleep();
    b.save();
  });
  await page.reload();
  await waitReady(page);
  expect(await attr(page, 'season')).toBe('1');
  expect(await attr(page, 'day')).toBe('29');
  expect(await attr(page, 'crops')).toBe('0');
});

test('seasons: 雨天日切后自动浇水', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await waitReady(page);

  await page.evaluate(() => {
    const t = (window as unknown as { __town: { bridge: any; weatherForDay: (s: number, d: number) => string } }).__town;
    const b = t.bridge;
    let day = 2;
    while (t.weatherForDay(b.state.seed, day) !== 'rainy') day += 1;
    b.state.day = day - 1;
    b.switchRegion('farm', { x: 14, y: 51 });
    b.till(14, 47, 'soil');
    b.sleep();
    b.save();
  });
  await page.reload();
  await waitReady(page);
  expect(await attr(page, 'weather')).toBe('rainy');
  expect(await attr(page, 'watered')).toBe('1');
});
