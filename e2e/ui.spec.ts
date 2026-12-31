import { expect, test, type Page } from '@playwright/test';

async function attr(page: Page, key: string): Promise<string> {
  return (await page.getAttribute('body', `data-${key}`)) ?? '';
}

async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => document.body.dataset.ready === 'true');
}

async function hold(page: Page, key: string, ms: number): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
  await page.waitForTimeout(40);
}

async function walkTo(page: Page, tx: number, ty: number): Promise<void> {
  for (let i = 0; i < 600; i += 1) {
    const x = Number(await attr(page, 'player-x'));
    const y = Number(await attr(page, 'player-y'));
    const dx = tx - x;
    const dy = ty - y;
    if (Math.abs(dx) <= 3 && Math.abs(dy) <= 3) return;
    const key =
      Math.abs(dx) >= Math.abs(dy)
        ? dx > 0
          ? 'KeyD'
          : 'KeyA'
        : dy > 0
          ? 'KeyS'
          : 'KeyW';
    await page.keyboard.down(key);
    await page.waitForTimeout(45);
    await page.keyboard.up(key);
    await page.waitForTimeout(15);
  }
  throw new Error(`walkTo(${tx}, ${ty}) did not converge`);
}

test('world boots at 480x270 with HUD state exposed on body', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);

  const size = await page.evaluate(() => {
    const canvas = document.querySelector('#game canvas') as HTMLCanvasElement;
    return { w: canvas.width, h: canvas.height };
  });
  expect(size).toEqual({ w: 480, h: 270 });

  expect(await attr(page, 'day')).toBe('1');
  expect(await attr(page, 'gold')).toBe('500');
  expect(await attr(page, 'energy')).toBe('100');
  expect(await attr(page, 'dialog-open')).toBe('false');
  expect(await attr(page, 'tutorial-step')).toBe('0');
});

test('tutorial: move, till, switch seed, plant, water', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);

  // 走到农场地块下方（第 14 列，第 51 行）
  await walkTo(page, 232, 826);
  expect(Number(await attr(page, 'tutorial-step'))).toBe(1);
  await hold(page, 'ArrowUp', 60);

  await hold(page, 'Space', 80);
  await page.waitForTimeout(80);
  expect(await attr(page, 'tutorial-step')).toBe('2');
  expect(await attr(page, 'energy')).toBe('98');

  await hold(page, 'Digit1', 80);
  await page.waitForTimeout(80);
  expect(await attr(page, 'tutorial-step')).toBe('3');

  await hold(page, 'Space', 80);
  await page.waitForTimeout(80);
  expect(await attr(page, 'tutorial-step')).toBe('4');

  await hold(page, 'KeyE', 80);
  await page.waitForTimeout(80);
  expect(await attr(page, 'tutorial-step')).toBe('done');
  expect(await attr(page, 'energy')).toBe('97');
});

test('backpack and help panels toggle with keyboard', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);

  await hold(page, 'Tab', 80);
  await page.waitForTimeout(80);
  expect(await attr(page, 'panel')).toBe('map');

  await hold(page, 'Escape', 80);
  await page.waitForTimeout(80);
  expect(await attr(page, 'panel')).toBe('none');

  await hold(page, 'I', 80);
  await page.waitForTimeout(80);
  expect(await attr(page, 'panel')).toBe('backpack');

  await hold(page, 'I', 80);
  await page.waitForTimeout(80);
  expect(await attr(page, 'panel')).toBe('none');

  await hold(page, 'F1', 80);
  await page.waitForTimeout(80);
  expect(await attr(page, 'panel')).toBe('help');

  await hold(page, 'Escape', 80);
  await page.waitForTimeout(80);
  expect(await attr(page, 'panel')).toBe('none');
});

test('dialog with resident opens and closes via E and Escape', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await waitReady(page);

  // 阿岚按日程在家（阿岚家，西岸 x10 y28）；沿 BFS 航点走到她正下方
  await walkTo(page, 232, 828);
  await walkTo(page, 232, 684);
  await walkTo(page, 216, 684);
  await walkTo(page, 216, 508);
  await walkTo(page, 200, 508);
  await walkTo(page, 200, 476);
  await walkTo(page, 168, 476);
  await hold(page, 'ArrowUp', 60);
  await hold(page, 'KeyE', 80);
  await page.waitForTimeout(100);

  expect(await attr(page, 'dialog-open')).toBe('true');
  expect(await attr(page, 'panel')).toBe('dialog');

  await hold(page, 'Escape', 80);
  await page.waitForTimeout(80);
  expect(await attr(page, 'dialog-open')).toBe('false');
  expect(await attr(page, 'panel')).toBe('none');
});
