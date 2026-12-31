import { expect, test } from '@playwright/test';
import { attr, hold, waitReady } from './helpers';

const STALLS = ['parsnip', 'potato', 'strawberry', 'blueberry', 'corn', 'pumpkin'];

test('market: 春分集市 60 秒赶集，时间暂停，结算给金币与全体好感', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/');
  await waitReady(page);

  await page.evaluate(() => {
    const t = (window as unknown as { __town: { bridge: any } }).__town;
    const b = t.bridge;
    b.state.day = 7;
    b.state.minutes = 600;
    b.state.player.facing = 'up';
    b.switchRegion('square', { x: 32, y: 33 });
    b.save();
  });
  await page.reload();
  await waitReady(page);

  expect(await attr(page, 'region')).toBe('square');
  expect(await attr(page, 'festival')).toBe('open');
  expect(await attr(page, 'festival-paused')).toBe('true');
  const pausedMinutes = await attr(page, 'minutes');
  await page.waitForTimeout(800);
  expect(await attr(page, 'minutes')).toBe(pausedMinutes);

  // 广场看板 (32,32) 前按 E 开张
  await hold(page, 'KeyE', 80);
  await page.waitForFunction(() => document.body.dataset.market === 'true');
  expect(await attr(page, 'market')).toBe('true');

  for (let i = 0; i < 5; i += 1) {
    if ((await attr(page, 'market')) !== 'true') break;
    const order = await attr(page, 'market-order');
    const index = STALLS.indexOf(order);
    expect(index).toBeGreaterThanOrEqual(0);
    await page.evaluate(
      (stallX) => {
        const t = (window as unknown as { __town: { teleport: (x: number, y: number) => void } }).__town;
        t.teleport(stallX, 37);
      },
      22 + index * 2,
    );
    await hold(page, 'ArrowUp', 80);
    await hold(page, 'KeyE', 80);
    await page.waitForFunction(
      (expected) => document.body.dataset.market === 'false' || Number(document.body.dataset.marketProgress) >= expected,
      i + 1,
    );
  }

  await page.waitForFunction(() => document.body.dataset.market === 'false');
  expect(await attr(page, 'festival')).toBe('done');
  expect(Number(await attr(page, 'gold'))).toBeGreaterThan(500);
  expect(await attr(page, 'festival-paused')).toBe('false');
  expect(await attr(page, 'hearts-laomai')).toBe('1');
});
