import { expect, test } from '@playwright/test';
import { attr, hold, waitReady } from './helpers';

test('m2: 新档年历、窗灯、留声机与制作面板', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);

  // M09 年历：新档第一屏就显示今年的雨、贵价作物与性格翻转
  const calendar = await attr(page, 'calendar');
  expect(calendar).toContain('今年：');
  expect(calendar.split('|').length).toBeGreaterThan(2);

  // M06 每户窗户有 4 种状态之一，12 位居民全部接入
  const windows = await attr(page, 'windows');
  expect(windows.split(',').length).toBe(12);
  expect(windows).toMatch(/alan:[0-3]/);

  // M14 留声机默认放当季唱片
  expect(await attr(page, 'record')).toBe('spring');
  expect(await attr(page, 'ledger')).toBe('closed');
  expect(await attr(page, 'night')).toBe('false');

  // Tab 打开手绘地图，Esc 关闭；C 打开制作面板
  await hold(page, 'Tab', 80);
  expect(await attr(page, 'panel')).toBe('map');
  await hold(page, 'Escape', 80);
  expect(await attr(page, 'panel')).toBe('none');

  await hold(page, 'KeyC', 80);
  expect(await attr(page, 'panel')).toBe('craft');
  await hold(page, 'Escape', 80);
  expect(await attr(page, 'panel')).toBe('none');

  await hold(page, 'KeyG', 80);
  expect(await attr(page, 'panel')).toBe('record');
  await hold(page, 'Escape', 80);
});

test('m2: 窗灯记录、深夜班次与共建基金账本', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await waitReady(page);

  await page.evaluate(() => {
    const town = (window as unknown as { __town: { bridge: {
      seeWindow: (id: string) => number;
      state: { day: number; minutes: number; gold: number };
    } } }).__town;
    town.bridge.seeWindow('alan');
    town.bridge.state.day = 28;
    town.bridge.state.minutes = 23 * 60;
    town.bridge.state.gold = 800;
  });
  await page.waitForFunction(() => document.body.dataset.night === 'true');
  expect(await attr(page, 'ledger')).toBe('open');
  expect(await attr(page, 'lights')).toContain('alan:');

  await hold(page, 'KeyB', 80);
  expect(await attr(page, 'panel')).toBe('fund');
  await page.evaluate(() => {
    const town = (window as unknown as { __town: { bridge: { donate: (id: string, n: number) => unknown } } })
      .__town;
    town.bridge.donate('flowerbed', 150);
  });
  await page.waitForFunction(() => document.body.dataset.fundBuilt === 'flowerbed');
  expect(await attr(page, 'fund-built')).toBe('flowerbed');
});

test('m2: 河边钓鱼进度条与收杆', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await waitReady(page);

  await page.evaluate(() => {
    const town = (window as unknown as { __town: { bridge: { switchRegion: (r: string) => unknown } } })
      .__town;
    town.bridge.switchRegion('river');
  });
  await page.waitForFunction(() => document.body.dataset.region === 'river');
  await hold(page, 'KeyF', 80);
  expect(await attr(page, 'fishing')).toBe('true');
  await page.evaluate(() => {
    const town = (window as unknown as { __town: { bridge: {
      fishing: { cursor: number; zoneStart: number } | null;
      fishingReel: () => unknown;
    } } }).__town;
    const session = town.bridge.fishing;
    if (session) session.cursor = session.zoneStart + 0.05;
    town.bridge.fishingReel();
  });
  await page.waitForFunction(() => document.body.dataset.fishing === 'false');
});
