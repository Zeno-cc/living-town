// 跨季确定性审计入口（验收 #8）：npm run sim:season -- --assert-mention 3
// 解析参数后以环境变量传给 tests/sim/season.test.ts，由 vitest 断言并退出。
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const out = { assertMention: 3, seed: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--assert-mention' && argv[i + 1] !== undefined) {
      out.assertMention = Number(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--assert-mention=')) {
      out.assertMention = Number(arg.slice('--assert-mention='.length));
    } else if (arg === '--seed' && argv[i + 1] !== undefined) {
      out.seed = Number(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--seed=')) {
      out.seed = Number(arg.slice('--seed='.length));
    } else if (arg === '--help' || arg === '-h') {
      console.log('用法：npm run sim:season -- [--assert-mention 3] [--seed 20260301]');
      process.exit(0);
    } else {
      console.error(`sim:season: 未知参数 ${arg}`);
      process.exit(1);
    }
  }
  if (!Number.isInteger(out.assertMention) || out.assertMention < 1) {
    console.error('sim:season: --assert-mention 必须是正整数');
    process.exit(1);
  }
  if (out.seed !== null && (!Number.isInteger(out.seed) || out.seed < 0)) {
    console.error('sim:season: --seed 必须是非负整数');
    process.exit(1);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const vitest = resolve(ROOT, 'node_modules/vitest/vitest.mjs');
if (!existsSync(vitest)) {
  console.error('sim:season: 找不到 vitest，请先运行 npm ci');
  process.exit(1);
}
const env = { ...process.env, SIM_SEASON_ASSERT_MENTION: String(args.assertMention) };
if (args.seed !== null) env.SIM_SEASON_SEED = String(args.seed);
const result = spawnSync(
  process.execPath,
  [vitest, 'run', 'tests/sim/season.test.ts', '--reporter=dot'],
  { cwd: ROOT, stdio: 'inherit', env },
);
process.exit(result.status ?? 1);
