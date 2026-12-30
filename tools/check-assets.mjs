// 素材登记检查（设计文档 §11.3 #23）。用法：node tools/check-assets.mjs
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ASSET_DIR = resolve(ROOT, 'public/assets');
const REGISTRY = resolve(ROOT, 'ASSETS.md');
const FORBIDDEN = /stardew|星露谷/i;

function walk(dir) {
  const files = [];
  if (!existsSync(dir)) return files;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(full));
    } else if (entry.isFile() && !entry.name.startsWith('.')) {
      files.push(full);
    }
  }
  return files;
}

export function parseRegistry(markdown) {
  const registry = new Map();
  const problems = [];
  for (const line of markdown.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed
      .slice(1, trimmed.endsWith('|') ? -1 : undefined)
      .split('|')
      .map((cell) => cell.trim());
    if (cells.length < 4) continue;
    const [pathCell, source, license] = cells;
    if (!pathCell.startsWith('public/assets/')) continue;
    if (/^:?-+:?$/.test(pathCell)) continue;
    if (registry.has(pathCell)) {
      problems.push(`ASSETS.md 重复登记：${pathCell}`);
      continue;
    }
    if (!source) problems.push(`ASSETS.md 缺少来源：${pathCell}`);
    if (!license) problems.push(`ASSETS.md 缺少许可：${pathCell}`);
    if (FORBIDDEN.test(source) || FORBIDDEN.test(license) || FORBIDDEN.test(pathCell)) {
      problems.push(`ASSETS.md 出现禁止使用的素材来源：${pathCell}`);
    }
    registry.set(pathCell, { source, license });
  }
  return { registry, problems };
}

function main() {
  const errors = [];
  if (!existsSync(REGISTRY)) {
    console.error('check-assets: 缺少 ASSETS.md');
    process.exit(1);
  }
  const { registry, problems } = parseRegistry(readFileSync(REGISTRY, 'utf8'));
  errors.push(...problems);

  const files = new Set(
    walk(ASSET_DIR).map((file) => `public/assets/${relative(ASSET_DIR, file).replace(/\\/g, '/')}`),
  );

  for (const file of [...files].sort()) {
    if (!registry.has(file)) errors.push(`未登记素材：${file}`);
  }
  for (const path of [...registry.keys()].sort()) {
    if (!files.has(path)) errors.push(`登记了但不存在的素材：${path}`);
  }

  if (errors.length > 0) {
    console.error('check-assets: 素材登记检查失败');
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }
  console.log(`check-assets: 通过（${files.size} 个素材，${registry.size} 条登记）`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
