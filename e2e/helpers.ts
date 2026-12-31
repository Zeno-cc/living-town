import type { Page } from '@playwright/test';

export async function attr(page: Page, key: string): Promise<string> {
  return (await page.getAttribute('body', `data-${key}`)) ?? '';
}

export async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => document.body.dataset.ready === 'true');
}

export async function hold(page: Page, key: string, ms: number): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
  await page.waitForTimeout(40);
}

/** 贪心走向像素坐标 (tx, ty)，容差 3px。 */
export async function walkTo(page: Page, tx: number, ty: number): Promise<void> {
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

/** 走到农场地块 (14,50) 下方，面朝上。 */
export async function standBelowPlot(page: Page): Promise<void> {
  await walkTo(page, 232, 830);
  await hold(page, 'ArrowUp', 60);
}

/** 锄地 → 选种 → 播种 → 浇水。 */
export async function plantAndWaterPlot(page: Page): Promise<void> {
  await standBelowPlot(page);
  await hold(page, 'Space', 80);
  await hold(page, 'Digit1', 80);
  await hold(page, 'Space', 80);
  await hold(page, 'KeyE', 80);
}

/** 走到农舍门口下方 (6,51)，面朝上。via 为途中的像素航点。 */
export async function sleepAtBed(
  page: Page,
  via: [number, number][] = [
    [232, 830],
    [104, 830],
  ],
): Promise<void> {
  for (const [x, y] of via) await walkTo(page, x, y);
  await hold(page, 'ArrowUp', 60);
  const day = Number(await attr(page, 'day'));
  await hold(page, 'KeyE', 80);
  await page.waitForFunction(
    (expected) => Number(document.body.dataset.day) === expected,
    day + 1,
  );
}
