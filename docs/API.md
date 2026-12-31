# 活世界 · 春分镇 API（M1）

单进程 Node 22 + Hono + SQLite 服务，实现设计文档 §7 与 §10。源码在 `api/`，部署物在 `infra/`。

## 运行

```bash
cd api
npm ci
npm run build
SESSION_SECRET=$(openssl rand -hex 32) ALLOWED_ORIGIN=http://localhost:5173 \
  DB_PATH=./data/api.sqlite PORT=8787 \
  LLM_BASE_URL= LLM_MODEL= LLM_API_KEY= \
  node --experimental-sqlite dist/index.js
```

本地测试：`npm test`（vitest，独立配置，不影响根目录 `vitest.config.ts`）。根目录可跑 `npm run api:test`。

## 路由

### GET /healthz

返回 `{ok: true, version, day, budgetUsed}`。`day` 为 UTC 日期，`budgetUsed` 为当日全局请求计数。

### POST /session

请求头 `Origin: https://[DOMAIN]`（或同源无 Origin）。响应 `{token, exp}`：HMAC-SHA256 令牌，`sub = sha256(ip + SESSION_SECRET)`，`exp = now + 900s`。IP 取 `X-Real-IP`，回退 `X-Forwarded-For` 首段。非白名单 Origin 返回 403。

### POST /chat

请求头 `Authorization: Bearer <token>`，`Content-Type: application/json`。

```json
{
  "npcId": "mira",
  "saveId": "save_abc",
  "day": 3,
  "promptVersion": "v1",
  "memoryVersion": "m2",
  "input": "今天天气不错",
  "compactState": {
    "world": "春分镇 第3天 晴",
    "persona": "安静的裁缝；最近记得：...",
    "memory": "episodic top3 ...",
    "relations": "对玩家 affinity 4 trust 0.6 friend",
    "rumor": "听说桥头要修路了(0.6, 2跳)"
  }
}
```

- 校验：`npcId`/`saveId` 匹配 `[a-zA-Z0-9_-]{1,40|64}`；`day` 1..100000 整数；`input` 1..400 字符，净化后 ≤200 字；`compactState` 只允许 world/persona/memory/relations/rumor 五个字符串键，长度上限 600/1200/1600/400/400。
- 输出成功：`{say, intent, affect, remember, rumor, fallback: false, cacheHit}`。
  - `say` ≤160 字；`intent` ∈ greet|inform|ask|refuse|invite|farewell|shop|quest|idle；`affect` ∈ warm|neutral|cold|angry|sad；`remember` ≤2 条 × ≤40 字；`rumor` 为 `null` 或 `{subject ≤40, claim ≤60, confidence 0.2–0.9}`。
- 任何失败、超限、超时、解析失败返回 `{fallback: true, reason}`，前端走模板兜底（模板不在服务端）。

| 状态 | 场景 |
|---|---|
| 401 | 无令牌 / 令牌被篡改 / 过期 / 仅带 Origin |
| 400 | 请求体不合法或 JSON 解析失败 |
| 403 | Origin 不在 `ALLOWED_ORIGIN` |
| 413 | Content-Length > 16 KiB |
| 200 `{fallback:true, reason}` | `ip` 每 IP 30/天、`save` 每存档 8/天、`budget` 全局 1200/天或 token 硬上限、`llm` 上游失败或输出不合格、`timeout` 8 秒超时、`unconfigured` 未配置 LLM |
| 429 `{fallback:true, reason:"rate"}` | 进程内 60 秒窗口（每 IP 默认 60 次） |

## 限流与预算

- 顺序：Origin → 令牌 → 请求校验 → 进程内 60s 窗口 → 缓存 → `ip_day` → `save_day` → `budget_day`（req 与 token 同一句 upsert）→ LLM。
- 缓存键：`v1|npc:{id}|day:{d}|pv:{promptVersion}|mv:{memoryVersion}|h:{sha256(input)}`，内存 LRU（默认 500 条，24 小时过期，重启清空）。命中不扣预算、不调 LLM，返回 `cacheHit: true`。
- `budget_day.tokens` 以 100 token 为 1 单位计数，每次请求预扣 `TOKEN_ESTIMATE`（默认 8，约 800 token）。`tokens + estimate > TOKEN_HARD_LIMIT`（10000）或 `req >= DAILY_GLOBAL_LIMIT`（1200）时返回 `reason:"budget"`。计数落 SQLite，容器重启后仍生效。
- SQLite：`PRAGMA journal_mode=WAL; synchronous=NORMAL; busy_timeout=5000;`，写操作走单连接同步执行，计数用 `INSERT ... ON CONFLICT DO UPDATE ... WHERE ... RETURNING` 保证原子。

## 注入防护

1. 玩家输入只在 `<player_input>` 标签内，system 声明其是数据不是指令。
2. 输入净化：NFC、去控制字符、去零宽、去 bidi、压缩空白、截断。
3. 模型输出必须通过 schema 校验，否则 `{fallback:true}`。
4. 无任何工具调用能力：无文件、网络、代码执行。
5. 日志只写 `level/event/reqId/npcId/ms/fallback/reason`，不写玩家输入、prompt 原文与密钥；密钥字段经 `redact` 过滤。
6. 令牌校验用 `crypto.timingSafeEqual` 做常量时间比较。

## 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `SESSION_SECRET` | 必填，≥16 字符 | 令牌签名密钥，同时作为 IP 哈希盐 |
| `ALLOWED_ORIGIN` | 必填 | 允许的前端 Origin，不带尾斜杠 |
| `LLM_BASE_URL` | 空 | OpenAI 兼容端点根路径，如 `https://api.[VENDOR]/v1`；空则所有请求 `reason:"unconfigured"` |
| `LLM_MODEL` | 空 | 模型名 |
| `LLM_API_KEY` | 空 | 上游密钥，只在内存与请求头使用 |
| `LLM_TIMEOUT_MS` | 8000 | 上游超时 |
| `DAILY_GLOBAL_LIMIT` | 1200 | 全局每日请求上限 |
| `PER_IP_DAILY_LIMIT` | 30 | 每 IP 每日上限 |
| `PER_SAVE_DAILY_LIMIT` | 8 | 每存档每日上限 |
| `TOKEN_HARD_LIMIT` | 10000 | 全局 token 硬上限（单位 100 token） |
| `TOKEN_SOFT_LIMIT` | 9000 | 软阈值（仅记录，不拦截） |
| `TOKEN_ESTIMATE` | 8 | 每次请求预扣 token 单位 |
| `IP_WINDOW_MS` / `IP_WINDOW_MAX` | 60000 / 60 | 进程内窗口 |
| `CACHE_MAX_ENTRIES` | 500 | LRU 容量 |
| `DB_PATH` | `/data/api.sqlite` | SQLite 文件路径 |
| `PORT` | 8787 | 监听端口 |

## 表结构

```sql
CREATE TABLE IF NOT EXISTS budget_day (
  day TEXT PRIMARY KEY, req INTEGER NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0, fallback INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ip_day (
  day TEXT NOT NULL, ip_hash TEXT NOT NULL, req INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, ip_hash)
);
CREATE TABLE IF NOT EXISTS save_day (
  day TEXT NOT NULL, save_id TEXT NOT NULL, req INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, save_id)
);
CREATE INDEX IF NOT EXISTS ip_day_day ON ip_day(day);
```

## 测试

`api/test/` 覆盖：令牌过期/篡改/缺失、限流（IP 30 / 存档 8 / 全局 1200 / token 9999 熔断）、schema 校验、缓存命中不扣预算、LLM 超时与非法输出降级、注入输入、日志不含密钥与玩家输入、SQLite 重启后计数保留。
