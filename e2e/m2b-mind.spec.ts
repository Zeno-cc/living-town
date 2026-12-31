import { expect, test } from '@playwright/test';
import { attr, hold, waitReady } from './helpers';

type Town = {
  bridge: {
    state: { day: number; minutes: number; seed: number };
    sleep: () => unknown;
    seedRumor: (input: Record<string, unknown>) => unknown;
    boardOpen: () => boolean;
    boardCardRows: () => { card: { id: string; rumorId: string } }[];
    chronicleAnchors: () => { npcId: string; anchor: string }[];
    porchWaiting: () => boolean;
  };
};

test('m2b: 第 29 天编年史与口供板面板', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await waitReady(page);
  expect(await attr(page, 'board')).toBe('closed');

  await page.evaluate(() => {
    const town = (window as unknown as { __town: Town }).__town;
    town.bridge.state.day = 28;
    town.bridge.seedRumor({
      id: 'r1',
      subject: 'alan',
      claim: 'alan 把桥卖了',
      detail: { degree: '一点' },
      valence: -1,
      origin: 'observed',
      source: 'suhe',
    });
    town.bridge.sleep();
  });
  await page.waitForFunction(() => Number(document.body.dataset.day) === 29);
  const chronicle = await attr(page, 'chronicle');
  expect(chronicle.split(',').length).toBe(12);
  expect(chronicle).toMatch(/alan:/);
  expect(await attr(page, 'board')).toBe('open');

  await hold(page, 'KeyV', 80);
  expect(await attr(page, 'panel')).toBe('testimony');
  expect(Number(await attr(page, 'board-cards'))).toBeGreaterThanOrEqual(1);
  await hold(page, 'Space', 80);
  await hold(page, 'Escape', 80);
  expect(await attr(page, 'panel')).toBe('none');

  // 镇报在睡觉后生成，按 N 打开
  expect(await attr(page, 'newspaper')).toContain('镇报');
  await hold(page, 'KeyN', 80);
  expect(await attr(page, 'panel')).toBe('newspaper');
  await hold(page, 'Escape', 80);
});

test('m2b: 第一夜 23:00 门廊访客与流言', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await waitReady(page);

  await page.evaluate(() => {
    const town = (window as unknown as { __town: Town }).__town;
    town.bridge.state.minutes = 23 * 60;
  });
  await page.waitForFunction(() => document.body.dataset.panel === 'porch');
  await hold(page, 'Space', 80);
  await page.waitForFunction(() => document.body.dataset.porch === 'listen');
  expect(await attr(page, 'panel')).toBe('none');
});

test('m2b: 镇民评价与地图面板', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await waitReady(page);

  await page.evaluate(() => {
    const town = (window as unknown as { __town: Town }).__town;
    town.bridge.seedRumor({
      id: 'p1',
      subject: 'player',
      claim: '你把桥卖了',
      detail: { degree: '一点' },
      valence: -1,
      origin: 'observed',
      source: 'alan',
      confidence: 0.8,
    });
  });
  await page.waitForFunction(() => document.body.dataset.evaluation?.includes('桥'));
  expect(await attr(page, 'evaluation')).toContain('你把桥卖了');
  await hold(page, 'Tab', 80);
  expect(await attr(page, 'panel')).toBe('map');
  await hold(page, 'Escape', 80);
});
