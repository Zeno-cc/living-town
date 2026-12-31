import { expect, test } from '@playwright/test';
import { attr, hold, waitReady } from './helpers';

type Town = {
  bridge: {
    state: { day: number; npcs: Record<string, { hearts: number }> };
    seedRumor: (input: Record<string, unknown>) => unknown;
    advanceStoryEvent: (event: Record<string, unknown>) => unknown;
    resolveStory: (npcId: string, choice?: number) => { ok: boolean; message: string };
    makeTemplateCommitment: (npcId: string, index: number) => { ok: boolean };
    fulfillCommitmentFor: (npcId: string) => { ok: boolean };
    addItem: (item: string, count: number) => void;
    defend: (npcId: string, action: string) => { ok: boolean; message: string };
    freeTalk: (npcId: string, text: string) => Promise<{ say: string }>;
  };
};

test('m2c: 镇史面板与主线 A 通关', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await waitReady(page);
  expect(await attr(page, 'story-done')).toBe('0');

  await page.evaluate(() => {
    const town = (window as unknown as { __town: Town }).__town;
    const day = town.bridge.state.day;
    town.bridge.seedRumor({
      id: 'r_bridge',
      subject: 'shisan',
      claim: '石三反对修桥',
      detail: { degree: '一点' },
      valence: -1,
      origin: 'observed',
      source: 'alan',
    });
    town.bridge.advanceStoryEvent({ type: 'night_secret', npcId: 'baizhi', day });
    town.bridge.advanceStoryEvent({ type: 'talk', npcId: 'shisan', day });
    town.bridge.resolveStory('shisan', 0);
  });
  await page.waitForFunction(() => document.body.dataset.storyDone === '1');
  expect(await attr(page, 'story')).toContain('A:3/3✓');

  await hold(page, 'KeyJ', 80);
  expect(await attr(page, 'panel')).toBe('story');
  await hold(page, 'Escape', 80);
  expect(await attr(page, 'panel')).toBe('none');
});

test('m2c: 承诺履行与辩解', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await waitReady(page);

  await page.evaluate(() => {
    const town = (window as unknown as { __town: Town }).__town;
    town.bridge.makeTemplateCommitment('alan', 0);
    town.bridge.state.day = 2;
    town.bridge.addItem('potato', 1);
  });
  await page.waitForFunction(() => document.body.dataset.commitments === '1');
  await page.evaluate(() => {
    const town = (window as unknown as { __town: Town }).__town;
    town.bridge.fulfillCommitmentFor('alan');
  });
  await page.waitForFunction(() => document.body.dataset.commitments === '0');
  const hearts = await page.evaluate(() => {
    const town = (window as unknown as { __town: Town }).__town;
    return town.bridge.state.npcs.alan?.hearts ?? 0;
  });
  expect(hearts).toBeGreaterThanOrEqual(2);

  await page.evaluate(() => {
    const town = (window as unknown as { __town: Town }).__town;
    town.bridge.seedRumor({
      id: 'bad_player',
      subject: 'player',
      claim: '农场主偷了大家的地',
      valence: -1,
      origin: 'inferred',
      source: 'suhe',
      confidence: 0.8,
    });
    town.bridge.defend('suhe', 'admit');
  });
  await page.waitForFunction(() => document.body.dataset.defenseLog === '1');
  expect(await attr(page, 'defense-log')).toBe('1');
});

test('m2c: 未配置 LLM 时自由输入走模板且不扣配额', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await waitReady(page);
  expect(await attr(page, 'llm-configured')).toBe('false');
  expect(await attr(page, 'llm-remaining')).toBe('8');
  const say = await page.evaluate(async () => {
    const town = (window as unknown as { __town: Town }).__town;
    const reply = await town.bridge.freeTalk('alan', '你好');
    return reply.say;
  });
  expect(say.length).toBeGreaterThan(0);
  expect(await attr(page, 'llm-remaining')).toBe('8');
});
