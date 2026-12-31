import { expect, test } from '@playwright/test';
import { waitReady } from './helpers';

// 采样时长可由 PERF_SAMPLE_MS 缩短（CI 用），阈值不随采样时长变化。
const SAMPLE_MS = Number(process.env.PERF_SAMPLE_MS ?? 60_000);
const MIN_P10_FPS = 55;
const MAX_SWITCH_MS = 300;
const LONG_TASK_MS = 50;

// macOS 无头 Chromium 默认走 SwiftShader 软件渲染，测出的是软件光栅而非游戏开销；
// 切到 Metal 后才量到真实 GPU 帧率。其他平台保持默认。
test.use({
  launchOptions: {
    args: process.platform === 'darwin' ? ['--use-angle=metal'] : [],
  },
});

interface PerfStats {
  frames: number;
  p10Fps: number;
  medianFps: number;
  longTasks: number[];
  worstLongTask: number;
}

test('perf: CDP 采帧率 p10 ≥ 55、无 >50ms 长任务、场景切换 < 300ms', async ({
  page,
  context,
}) => {
  test.setTimeout(SAMPLE_MS + 120_000);
  await page.goto('/');
  await waitReady(page);
  await page.waitForTimeout(800);

  // 只用 CDP 驱动脚本；不开 Performance 域（它会让 Chromium 每帧采指标，制造长任务）
  const cdp = await context.newCDPSession(page);

  // 预热：首次切区域要一次性上传新区域的纹理，不代表稳态切换开销
  await page.evaluate(async () => {
    const town = window.__town;
    const nextFrames = () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    town.switchRegion('town', { x: 32, y: 32 });
    await nextFrames();
    town.switchRegion('farm', { x: 14, y: 50 });
    await nextFrames();
  });
  await page.waitForTimeout(500);

  // 场景切换：走真实 loadRegion 路径，含重新贴图与下一帧渲染；取 3 次的中位数
  const switchResult = await cdp.send('Runtime.evaluate', {
    awaitPromise: true,
    returnByValue: true,
    expression: `new Promise((resolve) => {
      const town = window.__town;
      const nextFrames = () =>
        new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      (async () => {
        const samples = [];
        let region = document.body.dataset.region;
        for (const [target, spawn] of [
          ['town', { x: 32, y: 32 }],
          ['farm', { x: 14, y: 50 }],
          ['town', { x: 32, y: 32 }],
        ]) {
          const start = performance.now();
          town.switchRegion(target, spawn);
          await nextFrames();
          samples.push(performance.now() - start);
          region = document.body.dataset.region;
        }
        samples.sort((a, b) => a - b);
        resolve({ ms: samples[Math.floor(samples.length / 2)], region, samples });
      })();
    })`,
  });
  const switchValue = (
    switchResult.result as { value?: { ms: number; region: string; samples: number[] } }
  ).value;
  const switchMs = switchValue?.ms ?? Infinity;
  const switchRegion = switchValue?.region;
  expect(switchRegion).toBe('town');
  expect(switchMs).toBeLessThan(MAX_SWITCH_MS);

  await page.waitForTimeout(500);

  // 采样器：rAF 帧间隔 + longtask（>50ms）
  await cdp.send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const w = window;
      w.__perf = { frames: [], longTasks: [], last: 0, running: true };
      const tick = (t) => {
        const p = w.__perf;
        if (!p.running) return;
        if (p.last > 0) p.frames.push(t - p.last);
        p.last = t;
        p.raf = requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      try {
        w.__perf.po = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) w.__perf.longTasks.push(entry.duration);
        });
        w.__perf.po.observe({ entryTypes: ['longtask'] });
      } catch (error) {
        w.__perf.observerError = String(error);
      }
    })()`,
  });

  const collect = await cdp.send('Runtime.evaluate', {
    awaitPromise: true,
    returnByValue: true,
    expression: `new Promise((resolve) => {
      setTimeout(() => {
        const p = window.__perf;
        p.running = false;
        if (p.raf) cancelAnimationFrame(p.raf);
        if (p.po) p.po.disconnect();
        const fps = p.frames.map((dt) => 1000 / dt).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
        const at = (q) => (fps.length === 0 ? 0 : fps[Math.min(fps.length - 1, Math.floor(q * (fps.length - 1)))]);
        resolve({
          frames: p.frames.length,
          p10Fps: at(0.1),
          medianFps: at(0.5),
          longTasks: p.longTasks,
          worstLongTask: p.longTasks.length > 0 ? Math.max(...p.longTasks) : 0,
          observerError: p.observerError ?? '',
        });
      }, ${SAMPLE_MS});
    })`,
  });
  const stats = (collect.result as { value?: PerfStats & { observerError?: string } }).value;
  expect(stats).toBeTruthy();
  expect(stats?.observerError ?? '').toBe('');

  const summary = {
    sampleMs: SAMPLE_MS,
    frames: stats?.frames ?? 0,
    p10Fps: Number((stats?.p10Fps ?? 0).toFixed(2)),
    medianFps: Number((stats?.medianFps ?? 0).toFixed(2)),
    longTasksOver50ms: stats?.longTasks.length ?? -1,
    worstLongTaskMs: Number((stats?.worstLongTask ?? 0).toFixed(2)),
    sceneSwitchMs: Number(switchMs.toFixed(2)),
  };
  console.log(`[perf] ${JSON.stringify(summary)}`);

  expect(summary.frames).toBeGreaterThan(0);
  expect(summary.p10Fps).toBeGreaterThanOrEqual(MIN_P10_FPS);
  expect(summary.longTasksOver50ms).toBe(0);
  for (const duration of stats?.longTasks ?? []) {
    expect(duration).toBeLessThanOrEqual(LONG_TASK_MS);
  }
  expect(summary.sceneSwitchMs).toBeLessThan(MAX_SWITCH_MS);
});
