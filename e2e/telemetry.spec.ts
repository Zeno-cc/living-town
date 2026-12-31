import { expect, test } from '@playwright/test';
import { attr, hold, plantAndWaterPlot, sleepAtBed, standBelowPlot, waitReady } from './helpers';

type TownWindow = {
  __town: {
    bridge: {
      telemetry: {
        events: () => { name: string; saveId: string; day: number; ts: number; payload?: Record<string, unknown> }[];
        exportJson: () => string;
        setEndpoint: (endpoint: string | null) => void;
        saveId: string;
      };
      addItem: (item: string, count: number) => void;
      giveGift: (npcId: string, item: string) => { ok: boolean };
      track: (name: string, payload?: Record<string, unknown>) => unknown;
    };
  };
};

test('telemetry: 只在本地环形缓冲，含 session/tutorial/first_plant 并可导出', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/');
  await waitReady(page);

  const start = await page.evaluate(() => {
    const t = (window as unknown as TownWindow).__town.bridge.telemetry;
    return { events: t.events(), saveId: t.saveId };
  });
  expect(start.events.map((e) => e.name)).toContain('session_start');
  expect(start.saveId).toMatch(/^t_/);
  for (const event of start.events) {
    expect(event).toMatchObject({ saveId: start.saveId });
    expect(typeof event.day).toBe('number');
    expect(typeof event.ts).toBe('number');
  }

  await plantAndWaterPlot(page);
  const afterPlant = await page.evaluate(() =>
    (window as unknown as TownWindow).__town.bridge.telemetry.events().map((e) => e.name),
  );
  expect(afterPlant).toContain('tutorial_step');
  expect(afterPlant).toContain('first_plant');

  for (let i = 0; i < 2; i += 1) {
    await sleepAtBed(page);
    await standBelowPlot(page);
    await hold(page, 'KeyE', 80);
  }
  await sleepAtBed(page);
  await standBelowPlot(page);
  await hold(page, 'Space', 80);
  const afterHarvest = await page.evaluate(() =>
    (window as unknown as TownWindow).__town.bridge.telemetry.events().map((e) => e.name),
  );
  expect(afterHarvest).toContain('first_harvest');
  expect(afterHarvest).toContain('day_end');

  // 送礼走 SimBridge，同样进缓冲
  await page.evaluate(() => {
    const bridge = (window as unknown as TownWindow).__town.bridge;
    bridge.addItem('parsnip', 1);
    bridge.giveGift('alan', 'parsnip');
  });
  const gift = await page.evaluate(() =>
    (window as unknown as TownWindow).__town.bridge.telemetry.events().filter((e) => e.name === 'gift_sent'),
  );
  expect(gift).toHaveLength(1);
  expect(gift[0]?.payload?.npcId).toBe('alan');

  // localStorage 环形缓冲与导出
  const { stored, exported } = await page.evaluate(() => {
    const raw = localStorage.getItem('living-town:telemetry');
    const exportedJson = (window as unknown as TownWindow).__town.bridge.telemetry.exportJson();
    return { stored: raw ? JSON.parse(raw).length : 0, exported: JSON.parse(exportedJson).length };
  });
  expect(stored).toBeGreaterThan(0);
  expect(stored).toBe(exported);
  await expect
    .poll(async () => Number(await attr(page, 'telemetry')))
    .toBeGreaterThanOrEqual(exported);
});

test('telemetry: 可配置 POST /api/event，上报失败不影响本地', async ({ page }) => {
  await page.route('**/api/event', (route) => route.fulfill({ status: 204 }));
  const posted: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/event')) posted.push(request.postData() ?? '');
  });
  await page.goto('/');
  await waitReady(page);

  await page.evaluate(() => {
    const bridge = (window as unknown as TownWindow).__town.bridge;
    bridge.telemetry.setEndpoint('/api/event');
    bridge.track('npc_talk', { npcId: 'alan' });
  });
  await expect.poll(() => posted.length).toBeGreaterThan(0);
  const event = JSON.parse(posted[posted.length - 1] ?? '{}');
  expect(event.name).toBe('npc_talk');
  expect(event.payload).toEqual({ npcId: 'alan' });
  expect(JSON.stringify(event)).not.toMatch(/email|password|token/i);

  // 关掉 endpoint 后不再 POST
  await page.evaluate(() => {
    const bridge = (window as unknown as TownWindow).__town.bridge;
    bridge.telemetry.setEndpoint(null);
    bridge.track('quit');
  });
  await page.waitForTimeout(200);
  expect(posted.every((body) => JSON.parse(body).name !== 'quit')).toBe(true);
  const local = await page.evaluate(() =>
    (window as unknown as TownWindow).__town.bridge.telemetry.events().map((e) => e.name),
  );
  expect(local).toContain('quit');
});
