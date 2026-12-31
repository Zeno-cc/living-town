import { expect, test } from '@playwright/test';
import { attr, waitReady } from './helpers';

test('npc-schedule: 8 位居民按日程投影到各自区域', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await waitReady(page);

  // 06:00 八位居民都在家
  expect([await attr(page, 'npc-alan-x'), await attr(page, 'npc-alan-y')]).toEqual(['10', '28']);
  expect(await attr(page, 'npc-alan-region')).toBe('farm');
  expect([await attr(page, 'npc-zhoutang-x'), await attr(page, 'npc-zhoutang-y')]).toEqual(['52', '14']);
  expect(await attr(page, 'npc-zhoutang-region')).toBe('town');
  expect([await attr(page, 'npc-laomai-x'), await attr(page, 'npc-laomai-y')]).toEqual(['58', '24']);
  expect(await attr(page, 'npc-laomai-region')).toBe('town');
  expect(await attr(page, 'npc-suhe-region')).toBe('town');
  expect(await attr(page, 'npc-achao-region')).toBe('river');
  expect(await attr(page, 'npc-linyan-region')).toBe('town');
  expect(await attr(page, 'npc-shisan-region')).toBe('town');
  expect(await attr(page, 'npc-xiaoman-region')).toBe('town');

  // 等到 08:00（游戏内 2 小时 ≈ 53 秒），日程切到工作地点
  await page.waitForFunction(() => Number(document.body.dataset.minutes) >= 480);

  expect([await attr(page, 'npc-alan-x'), await attr(page, 'npc-alan-y')]).toEqual(['17', '45']);
  expect(await attr(page, 'npc-alan-region')).toBe('farm');
  expect([await attr(page, 'npc-zhoutang-x'), await attr(page, 'npc-zhoutang-y')]).toEqual(['26', '15']);
  expect(await attr(page, 'npc-zhoutang-region')).toBe('shop');
  expect([await attr(page, 'npc-laomai-x'), await attr(page, 'npc-laomai-y')]).toEqual(['26', '15']);
  expect(await attr(page, 'npc-laomai-region')).toBe('tavern');
  expect(await attr(page, 'npc-achao-region')).toBe('river');
  expect([await attr(page, 'npc-achao-x'), await attr(page, 'npc-achao-y')]).toEqual(['20', '50']);
});
