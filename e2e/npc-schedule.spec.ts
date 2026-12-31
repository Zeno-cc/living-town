import { expect, test } from '@playwright/test';
import { attr, waitReady } from './helpers';

test('npc-schedule: NPC 按日程投影位置并写入 data-*', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await waitReady(page);

  // 06:00 三位居民都在家
  expect([await attr(page, 'npc-alan-x'), await attr(page, 'npc-alan-y')]).toEqual(['10', '28']);
  expect([await attr(page, 'npc-zhoutang-x'), await attr(page, 'npc-zhoutang-y')]).toEqual(['58', '13']);
  expect([await attr(page, 'npc-laomai-x'), await attr(page, 'npc-laomai-y')]).toEqual(['53', '21']);

  // 等到 08:00（游戏内 2 小时 ≈ 53 秒），日程切到工作地点
  await page.waitForFunction(() => Number(document.body.dataset.minutes) >= 480);

  expect([await attr(page, 'npc-alan-x'), await attr(page, 'npc-alan-y')]).toEqual(['17', '45']);
  expect([await attr(page, 'npc-zhoutang-x'), await attr(page, 'npc-zhoutang-y')]).toEqual(['39', '20']);
  expect([await attr(page, 'npc-laomai-x'), await attr(page, 'npc-laomai-y')]).toEqual(['51', '19']);
});
