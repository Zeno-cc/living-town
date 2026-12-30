// 包体预算检查（设计文档 §9.6）。用法：node tools/size-budget.mjs
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = resolve(ROOT, 'dist');
const KIB = 1024;
const MIB = 1024 * KIB;

const BUDGETS = {
  phaser: 401 * KIB,
  app: 80 * KIB,
  data: 20 * KIB,
  textures: 180 * KIB,
  audio: 420 * KIB,
  fonts: 30 * KIB,
  total: Math.floor(1.15 * MIB),
};

const LABELS = {
  phaser: 'Phaser 4.3.0',
  app: '应用代码',
  data: '数据表',
  textures: '贴图',
  audio: '音频',
  fonts: '字体 / UI',
  total: '合计',
};

const TEXT_EXTS = new Set(['.js', '.mjs', '.css', '.html', '.json', '.svg', '.txt', '.xml']);
const TEXTURE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif']);
const AUDIO_EXTS = new Set(['.mp3', '.ogg', '.wav', '.m4a', '.aac', '.flac']);
const FONT_EXTS = new Set(['.woff', '.woff2', '.ttf', '.otf']);

function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(full));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

export function classify(relPath) {
  const ext = extname(relPath).toLowerCase();
  const base = relPath.replace(/\\/g, '/').split('/').pop() ?? '';
  if (TEXTURE_EXTS.has(ext)) return 'textures';
  if (AUDIO_EXTS.has(ext)) return 'audio';
  if (FONT_EXTS.has(ext) || ext === '.css' || ext === '.html') return 'fonts';
  if (ext === '.json') return 'data';
  if (ext === '.js' || ext === '.mjs') {
    return /phaser/i.test(base) ? 'phaser' : 'app';
  }
  if (ext === '.svg') return 'textures';
  return 'app';
}

function sizeOf(file, relPath) {
  const buffer = readFileSync(file);
  const ext = extname(relPath).toLowerCase();
  return TEXT_EXTS.has(ext) || ext === '.json' ? gzipSync(buffer, { level: 9 }).length : buffer.length;
}

function format(bytes) {
  return `${(bytes / KIB).toFixed(1)} KiB (${bytes} B)`;
}

export function measure() {
  if (!existsSync(DIST) || !statSync(DIST).isDirectory()) {
    throw new Error('dist/ 不存在，请先运行 npm run build');
  }
  const totals = Object.fromEntries(Object.keys(BUDGETS).map((key) => [key, 0]));
  const breakdown = [];
  for (const file of walk(DIST)) {
    const rel = relative(DIST, file).replace(/\\/g, '/');
    if (rel.endsWith('.map')) continue;
    const bucket = classify(rel);
    const size = sizeOf(file, rel);
    totals[bucket] += size;
    totals.total += size;
    breakdown.push({ rel, bucket, size });
  }
  return { totals, breakdown };
}

function main() {
  let result;
  try {
    result = measure();
  } catch (error) {
    console.error(`size-budget: ${error.message}`);
    process.exit(1);
  }
  const { totals, breakdown } = result;
  const failures = [];

  console.log('包体预算检查（gzip level 9，贴图/音频按原始字节）');
  console.log('');
  for (const key of Object.keys(BUDGETS)) {
    const used = totals[key];
    const limit = BUDGETS[key];
    const ok = used <= limit;
    if (!ok) failures.push(`${LABELS[key]} 超预算：${used} > ${limit} 字节`);
    console.log(
      `${ok ? 'PASS' : 'FAIL'}  ${LABELS[key].padEnd(14)} ${format(used).padEnd(30)} / ${format(limit)}`,
    );
  }
  console.log('');
  for (const item of breakdown) {
    console.log(`  [${item.bucket}] ${item.rel} — ${format(item.size)}`);
  }

  if (failures.length > 0) {
    console.error('');
    for (const failure of failures) console.error(`size-budget: ${failure}`);
    process.exit(1);
  }
  console.log('');
  console.log('size-budget: 全部在预算内');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
