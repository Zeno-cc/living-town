// CC0 素材入库（设计文档 §3.4 / §9.6）。
// 用法：node tools/ingest-assets.mjs --src /tmp/kenney-dl
//   --src 目录里放 5 个从 kenney.nl 下载的 zip：
//     tiny-town.zip, tiny-farm.zip, rpg-audio.zip, interface-sounds.zip, music-jingles.zip
// 脚本会：解包到临时目录 → 挑选 tile 合成图集 → 生成像素小人 4 方向 4 帧 → 拷入选中的音效
// → 重写 ASSETS.md / CREDITS.md 的自动登记区。输出可复现，重复运行结果一致。

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync, inflateSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'public/assets');
const AUDIO_OUT = resolve(OUT, 'audio');
const ASSETS_MD = resolve(ROOT, 'ASSETS.md');
const CREDITS_MD = resolve(ROOT, 'CREDITS.md');

const PACKS = {
  'tiny-town': { zip: 'tiny-town.zip', url: 'https://kenney.nl/assets/tiny-town', name: 'Tiny Town 1.1', author: 'Kenney (kenney.nl)' },
  'tiny-farm': { zip: 'tiny-farm.zip', url: 'https://kenney.nl/assets/tiny-farm', name: 'Tiny Farm 1.0', author: 'Kenney (kenney.nl)' },
  'rpg-audio': { zip: 'rpg-audio.zip', url: 'https://kenney.nl/assets/rpg-audio', name: 'RPG Audio', author: 'Kenney (kenney.nl)' },
  'interface-sounds': { zip: 'interface-sounds.zip', url: 'https://kenney.nl/assets/interface-sounds', name: 'Interface Sounds', author: 'Kenney (kenney.nl)' },
  'music-jingles': { zip: 'music-jingles.zip', url: 'https://kenney.nl/assets/music-jingles', name: 'Music Jingles', author: 'Kenney (kenney.nl)' },
};
const LICENSE = 'CC0-1.0';

// 图集帧表：[帧名, 素材包, Tiles/tile_XXXX.png 编号]
const FRAMES = [
  ['grass0', 'tiny-town', 0], ['grass1', 'tiny-town', 1], ['flowers', 'tiny-town', 2],
  ['treePine', 'tiny-town', 4], ['treeBig', 'tiny-town', 5], ['treeRound', 'tiny-town', 16],
  ['dirt0', 'tiny-town', 25], ['dirt1', 'tiny-town', 37], ['dirt2', 'tiny-town', 38], ['dirt3', 'tiny-town', 39],
  ['cobble', 'tiny-town', 43], ['roofBlue0', 'tiny-town', 48], ['roofBlue1', 'tiny-town', 49],
  ['roofRed0', 'tiny-town', 52], ['roofRed1', 'tiny-town', 53], ['wallWood0', 'tiny-town', 72],
  ['wallWood1', 'tiny-town', 73], ['wallPlaster0', 'tiny-town', 96], ['wallPlaster1', 'tiny-town', 97],
  ['door', 'tiny-town', 86], ['window', 'tiny-town', 84], ['sign', 'tiny-town', 83],
  ['planks', 'tiny-town', 81], ['fence', 'tiny-town', 82],
  ['farmGrass0', 'tiny-farm', 105], ['farmGrass1', 'tiny-farm', 106], ['farmGrass2', 'tiny-farm', 107],
  ['waterA', 'tiny-town', 49], ['waterB', 'tiny-town', 50],
  ['soil', 'tiny-farm', 0], ['soilWet', 'tiny-farm', 1], ['stone', 'tiny-farm', 77],
  ['sunflower', 'tiny-farm', 83], ['crate', 'tiny-farm', 35], ['branch', 'tiny-farm', 26],
  ['parsnip0', 'tiny-farm', 4], ['parsnip1', 'tiny-farm', 5], ['parsnip2', 'tiny-farm', 6], ['parsnip3', 'tiny-farm', 8],
  ['potato0', 'tiny-farm', 52], ['potato1', 'tiny-farm', 53], ['potato2', 'tiny-farm', 54], ['potato3', 'tiny-farm', 55],
  ['strawberry0', 'tiny-farm', 40], ['strawberry1', 'tiny-farm', 41], ['strawberry2', 'tiny-farm', 42], ['strawberry3', 'tiny-farm', 44],
  ['blueberry0', 'tiny-farm', 16], ['blueberry1', 'tiny-farm', 17], ['blueberry2', 'tiny-farm', 18], ['blueberry3', 'tiny-farm', 20],
  ['corn0', 'tiny-farm', 28], ['corn1', 'tiny-farm', 30], ['corn2', 'tiny-farm', 31], ['corn3', 'tiny-farm', 32],
  ['pumpkin0', 'tiny-farm', 64], ['pumpkin1', 'tiny-farm', 65], ['pumpkin2', 'tiny-farm', 66], ['pumpkin3', 'tiny-farm', 81],
];
const ATLAS_COLS = 16;
const TILE = 16;

// 像素小人：13 行（玩家 + 12 位居民），每行 4 方向 × 4 帧；帧 16×24。
const CHARS = [
  ['player', null],
  ['alan', '#f2a7b5'], ['suhe', '#8fbf5f'], ['zhoutang', '#3f8fb0'], ['laomai', '#e07a3a'],
  ['achao', '#9fd9d4'], ['linyan', '#6f8aa6'], ['shisan', '#b08050'], ['xiaoman', '#ffd54a'],
  ['baizhi', '#4f8f4a'], ['axun', '#8fbf5f'], ['wenyuan', '#24557a'], ['age', '#b08050'],
];
const CHAR_BASE_TILE = 108; // tiny-farm/Tiles/tile_0108.png
const CHAR_W = 16;
const CHAR_H = 24;
const DIRS = ['down', 'up', 'left', 'right'];

// 音效：输出名，素材包，包内相对路径，用途
const AUDIO = [
  ['hoe.ogg', 'rpg-audio', 'Audio/handleSmallLeather.ogg', '锄地'],
  ['water.ogg', 'interface-sounds', 'Audio/drop_002.ogg', '浇水'],
  ['harvest.ogg', 'rpg-audio', 'Audio/cloth3.ogg', '收获'],
  ['chop.ogg', 'rpg-audio', 'Audio/chop.ogg', '砍树 / 清石'],
  ['footstep-0.ogg', 'rpg-audio', 'Audio/footstep00.ogg', '脚步 1'],
  ['footstep-1.ogg', 'rpg-audio', 'Audio/footstep01.ogg', '脚步 2'],
  ['footstep-2.ogg', 'rpg-audio', 'Audio/footstep02.ogg', '脚步 3'],
  ['page.ogg', 'rpg-audio', 'Audio/bookFlip1.ogg', '界面翻页'],
  ['stamp.ogg', 'rpg-audio', 'Audio/bookPlace1.ogg', '界面印章 / 确认'],
  ['dialog.ogg', 'interface-sounds', 'Audio/select_002.ogg', '对话提示'],
  ['whisper.ogg', 'interface-sounds', 'Audio/scratch_002.ogg', '流言耳语'],
  ['bell.ogg', 'interface-sounds', 'Audio/bong_001.ogg', '节日铃'],
];

// ── PNG 读写（8/4/2 位，色型 2/3/6，非隔行）─────────────────────────────

function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('不是 PNG');
  let off = 8;
  let w = 0; let h = 0; let depth = 0; let ctype = 0; let interlace = 0;
  let plte = null; let trns = null;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      depth = data[8]; ctype = data[9]; interlace = data[12];
    } else if (type === 'PLTE') plte = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (interlace) throw new Error('不支持隔行 PNG');
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
  const raw = inflateSync(Buffer.concat(idat));
  const stride = Math.ceil((w * channels * depth) / 8);
  const px = Buffer.alloc(stride * h);
  let pos = 0;
  for (let y = 0; y < h; y += 1) {
    const filter = raw[pos]; pos += 1;
    const row = raw.subarray(pos, pos + stride); pos += stride;
    const out = px.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? px.subarray((y - 1) * stride, y * stride) : null;
    const bpp = Math.max(1, Math.ceil((channels * depth) / 8));
    for (let i = 0; i < stride; i += 1) {
      const a = i >= bpp ? out[i - bpp] : 0;
      const b = prev ? prev[i] : 0;
      const c = prev && i >= bpp ? prev[i - bpp] : 0;
      let v = row[i];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += Math.floor((a + b) / 2);
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[i] = v & 0xff;
    }
  }
  const rgba = Buffer.alloc(w * h * 4);
  const sample = (x, y) => {
    const rowStart = y * stride;
    if (depth === 8) return px[rowStart + x * channels];
    const perByte = 8 / depth;
    const byte = px[rowStart + Math.floor(x / perByte)];
    const shift = 8 - depth - ((x % perByte) * depth);
    return (byte >> shift) & ((1 << depth) - 1);
  };
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const o = (y * w + x) * 4;
      if (ctype === 6) {
        rgba[o] = px[(y * stride) + x * 4]; rgba[o + 1] = px[(y * stride) + x * 4 + 1];
        rgba[o + 2] = px[(y * stride) + x * 4 + 2]; rgba[o + 3] = px[(y * stride) + x * 4 + 3];
      } else if (ctype === 2) {
        rgba[o] = px[(y * stride) + x * 3]; rgba[o + 1] = px[(y * stride) + x * 3 + 1];
        rgba[o + 2] = px[(y * stride) + x * 3 + 2]; rgba[o + 3] = 255;
      } else if (ctype === 3) {
        const idx = sample(x, y);
        rgba[o] = plte ? plte[idx * 3] : 0;
        rgba[o + 1] = plte ? plte[idx * 3 + 1] : 0;
        rgba[o + 2] = plte ? plte[idx * 3 + 2] : 0;
        rgba[o + 3] = trns && idx < trns.length ? trns[idx] : 255;
      } else {
        const g = sample(x, y) * (255 / ((1 << depth) - 1));
        rgba[o] = g; rgba[o + 1] = g; rgba[o + 2] = g; rgba[o + 3] = 255;
      }
    }
  }
  return { width: w, height: h, data: rgba };
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function blank(w, h) {
  return { width: w, height: h, data: Buffer.alloc(w * h * 4) };
}

function blit(dst, src, dx, dy) {
  for (let y = 0; y < src.height; y += 1) {
    for (let x = 0; x < src.width; x += 1) {
      const s = (y * src.width + x) * 4;
      if (src.data[s + 3] === 0) continue;
      const d = ((dy + y) * dst.width + dx + x) * 4;
      src.data.copy(dst.data, d, s, s + 4);
    }
  }
}

function getPx(img, x, y) {
  const o = (y * img.width + x) * 4;
  return [img.data[o], img.data[o + 1], img.data[o + 2], img.data[o + 3]];
}
function setPx(img, x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const o = (y * img.width + x) * 4;
  img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = a;
}
const same = (p, hex) => p[0] === hex[0] && p[1] === hex[1] && p[2] === hex[2];
const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

// ── 解包 ─────────────────────────────────────────────────────────────

function extract(srcDir) {
  const out = {};
  for (const [slug, pack] of Object.entries(PACKS)) {
    const zip = join(srcDir, pack.zip);
    if (!existsSync(zip)) throw new Error(`缺少 ${zip}（先从 ${pack.url} 下载）`);
    const dir = mkdtempSync(join(tmpdir(), `lt-ingest-${slug}-`));
    execFileSync('unzip', ['-oq', zip, '-d', dir]);
    out[slug] = dir;
  }
  return out;
}

function tileFrom(dirs, pack, index) {
  const file = join(dirs[pack], 'Tiles', `tile_${String(index).padStart(4, '0')}.png`);
  return decodePng(readFileSync(file));
}

// ── 图集 ─────────────────────────────────────────────────────────────

function buildAtlas(dirs) {
  const cols = ATLAS_COLS;
  const rows = Math.ceil(FRAMES.length / cols);
  const atlas = blank(cols * TILE, rows * TILE);
  const frames = {};
  FRAMES.forEach(([name, pack, tile], i) => {
    const col = i % cols; const row = Math.floor(i / cols);
    blit(atlas, tileFrom(dirs, pack, tile), col * TILE, row * TILE);
    frames[name] = [col, row];
  });
  return { png: encodePng(atlas.width, atlas.height, atlas.data), frames };
}

// ── 像素小人 ─────────────────────────────────────────────────────────

const C = {
  outline: [63, 38, 49], shirtLight: [242, 132, 98], shirtDark: [195, 75, 53],
  skin: [247, 194, 130], skinShade: [225, 154, 101], hair: [189, 108, 74],
  hairDark: [118, 59, 54], eye: [38, 43, 68],
};

function baseChar(dirs) {
  return tileFrom(dirs, 'tiny-farm', CHAR_BASE_TILE);
}

function recolorShirt(img, hex) {
  if (!hex) return img;
  const [r, g, b] = hexRgb(hex);
  const out = { width: img.width, height: img.height, data: Buffer.from(img.data) };
  for (let y = 0; y < img.height; y += 1) {
    for (let x = 0; x < img.width; x += 1) {
      const p = getPx(out, x, y);
      if (same(p, C.shirtLight)) setPx(out, x, y, r, g, b);
      else if (same(p, C.shirtDark)) setPx(out, x, y, Math.round(r * 0.78), Math.round(g * 0.78), Math.round(b * 0.78));
    }
  }
  return out;
}

function backView(img) {
  const out = { width: img.width, height: img.height, data: Buffer.from(img.data) };
  for (let y = 3; y <= 9; y += 1) {
    for (let x = 3; x <= 12; x += 1) {
      const p = getPx(out, x, y);
      if (same(p, C.skin)) setPx(out, x, y, ...C.hair, 255);
      else if (same(p, C.skinShade)) setPx(out, x, y, ...C.hairDark, 255);
      else if (same(p, C.eye)) setPx(out, x, y, ...C.hairDark, 255);
      else if (same(p, C.hair)) setPx(out, x, y, ...C.hairDark, 255);
    }
  }
  return out;
}

function sideView(img, dir) {
  const out = { width: img.width, height: img.height, data: Buffer.from(img.data) };
  for (let y = 5; y <= 9; y += 1) {
    for (let x = 0; x < 16; x += 1) {
      const p = getPx(out, x, y);
      if (!same(p, C.eye)) continue;
      // 侧面只留靠近脸前方的一只眼：left 保留左眼（x<8），right 保留右眼。
      if (dir === 'left' && x >= 8) setPx(out, x, y, ...C.skin, 255);
      if (dir === 'right' && x < 8) setPx(out, x, y, ...C.skin, 255);
    }
  }
  if (dir === 'left') {
    for (let y = 4; y <= 9; y += 1) {
      const row = [];
      for (let x = 0; x < 16; x += 1) row.push(getPx(out, 15 - x, y));
      for (let x = 0; x < 16; x += 1) setPx(out, x, y, ...row[x], row[x][3]);
    }
  }
  return out;
}

function walkFrame(img) {
  const out = { width: img.width, height: img.height, data: Buffer.from(img.data) };
  for (let y = 13; y <= 15; y += 1) {
    for (let x = 0; x < 16; x += 1) {
      setPx(out, x, y, 0, 0, 0, 0);
      const src = x - 1;
      if (src >= 0) { const p = getPx(img, src, y); setPx(out, x, y, ...p, p[3]); }
    }
  }
  return out;
}

function walkFrameLeft(img) {
  const out = { width: img.width, height: img.height, data: Buffer.from(img.data) };
  for (let y = 13; y <= 15; y += 1) {
    for (let x = 0; x < 16; x += 1) {
      setPx(out, x, y, 0, 0, 0, 0);
      const src = x + 1;
      if (src < 16) { const p = getPx(img, src, y); setPx(out, x, y, ...p, p[3]); }
    }
  }
  return out;
}

const CHAR_FRAMES = 4;

function buildChars(dirs) {
  const base = baseChar(dirs);
  const W = DIRS.length * CHAR_FRAMES * CHAR_W;
  const H = CHARS.length * CHAR_H;
  const sheet = blank(W, H);
  const rows = {};
  CHARS.forEach(([id, shirt], rowIndex) => {
    rows[id] = rowIndex;
    const colored = recolorShirt({ width: 16, height: 16, data: Buffer.from(base.data) }, shirt);
    DIRS.forEach((dir, d) => {
      const v = dir === 'down' ? colored : dir === 'up' ? backView(colored) : sideView(colored, dir);
      for (const frame of [0, 1, 2, 3]) {
        // 4 帧循环：原地 → 迈右腿 → 原地 → 迈左腿。
        const sprite = frame === 1 ? walkFrame(v) : frame === 3 ? walkFrameLeft(v) : v;
        const frameCanvas = blank(CHAR_W, CHAR_H);
        blit(frameCanvas, sprite, 0, CHAR_H - 16);
        blit(sheet, frameCanvas, (d * CHAR_FRAMES + frame) * CHAR_W, rowIndex * CHAR_H);
      }
    });
  });
  return { png: encodePng(W, H, sheet.data), rows };
}

// ── 音效 ─────────────────────────────────────────────────────────────

function copyAudio(dirs) {
  mkdirSync(AUDIO_OUT, { recursive: true });
  for (const [outName, pack, rel] of AUDIO) {
    const from = join(dirs[pack], rel);
    if (!existsSync(from)) throw new Error(`音频不存在：${from}`);
    writeFileSync(join(AUDIO_OUT, outName), readFileSync(from));
  }
}

// ── 登记表 ───────────────────────────────────────────────────────────

function replaceBlock(md, marker, lines) {
  const start = `<!-- ingest:${marker}:start -->`;
  const end = `<!-- ingest:${marker}:end -->`;
  const a = md.indexOf(start);
  const b = md.indexOf(end);
  if (a < 0 || b < 0) throw new Error(`${marker} 缺少标记`);
  return `${md.slice(0, a + start.length)}\n${lines.join('\n')}\n${md.slice(b)}`;
}

function updateDocs() {
  const packsUsed = new Set(FRAMES.map((f) => f[1]));
  const audioPacks = new Set(AUDIO.map((a) => a[1]));
  const tilePacks = [...packsUsed].map((p) => PACKS[p].name).join(' + ');

  const assetRows = [
    `| public/assets/tiles.png | Kenney ${tilePacks}（挑选 tile 合成的 16×16 图集） | ${LICENSE} | 地面、建筑、作物四阶段、树石、装饰 tile |`,
    `| public/assets/characters.png | Kenney Tiny Farm（tile_0108 改绘：换衣色、补背/侧视图与 4 帧行走） | ${LICENSE} | 玩家与 12 位居民像素小人（4 方向 × 4 帧，16×24） |`,
    '| public/assets/atlas.json | 本项目生成（tiles.png / characters.png 帧索引） | CC0-1.0 | 图集帧名与行列映射 |',
  ];
  for (const [outName, pack] of AUDIO) {
    assetRows.push(`| public/assets/audio/${outName} | Kenney ${PACKS[pack].name}（重命名） | ${LICENSE} | 音效 |`);
  }

  const creditRows = [
    '| 文件 | 素材 | 作者 | 来源 URL | 许可 | 修改说明 |',
    '| --- | --- | --- | --- | --- | --- |',
    `| public/assets/tiles.png | Kenney ${tilePacks} | Kenney (kenney.nl) | ${PACKS['tiny-town'].url} · ${PACKS['tiny-farm'].url} | ${LICENSE} | 从 132 个 tile 中挑选 60 个，重命名为语义帧并合成 16 列图集 |`,
    `| public/assets/characters.png | Kenney Tiny Farm tile_0108 | Kenney (kenney.nl) | ${PACKS['tiny-farm'].url} | ${LICENSE} | 保留轮廓与比例；按角色替换衣色，补背面/侧面与 4 帧行走，统一 16×24 帧 |`,
    '| public/assets/atlas.json | 本项目脚本 tools/ingest-assets.mjs 生成 | — | 仓库内 | CC0-1.0 | 由入库脚本生成 |',
  ];
  for (const [outName, pack, rel, use] of AUDIO) {
    creditRows.push(
      `| public/assets/audio/${outName} | ${PACKS[pack].name} · ${rel.split('/').pop()} | Kenney (kenney.nl) | ${PACKS[pack].url} | ${LICENSE} | 重命名为 ${outName}，未改内容；用途：${use} |`,
    );
  }

  const md = readFileSync(ASSETS_MD, 'utf8');
  writeFileSync(ASSETS_MD, replaceBlock(md, 'assets', assetRows));
  const credits = readFileSync(CREDITS_MD, 'utf8');
  const block = [
    `已入库素材全部来自 Kenney（https://kenney.nl），许可 CC0-1.0，可商用、无需署名。`,
    '',
    ...creditRows,
    '',
    `核验过的素材包：${[...packsUsed, ...audioPacks].map((p) => `${PACKS[p].name}（${PACKS[p].url}）`).join('、')}。`,
    `已核验许可、未入库：Music Jingles（${PACKS['music-jingles'].url}，CC0-1.0，由现有 WebAudio 合成 BGM 替代）。`,
  ];
  writeFileSync(CREDITS_MD, replaceBlock(credits, 'credits', block));
}

// ── 主流程 ───────────────────────────────────────────────────────────

function main() {
  const args = process.argv.slice(2);
  const srcIndex = args.indexOf('--src');
  if (srcIndex < 0 || !args[srcIndex + 1]) {
    console.error('用法：node tools/ingest-assets.mjs --src <下载目录>');
    process.exit(1);
  }
  const srcDir = resolve(args[srcIndex + 1]);
  const dirs = extract(srcDir);
  try {
    mkdirSync(OUT, { recursive: true });
    const atlas = buildAtlas(dirs);
    writeFileSync(join(OUT, 'tiles.png'), atlas.png);
    const chars = buildChars(dirs);
    writeFileSync(join(OUT, 'characters.png'), chars.png);
    writeFileSync(
      join(OUT, 'atlas.json'),
      JSON.stringify({ tile: TILE, cols: ATLAS_COLS, frames: atlas.frames, charW: CHAR_W, charH: CHAR_H, charFrames: CHAR_FRAMES, rows: chars.rows, dirs: DIRS }),
    );
    copyAudio(dirs);
    updateDocs();
    console.log(`ingest-assets: tiles.png ${atlas.png.length}B, characters.png ${chars.png.length}B, ${AUDIO.length} 个音效`);
  } finally {
    for (const dir of Object.values(dirs)) rmSync(dir, { recursive: true, force: true });
  }
}

main();
