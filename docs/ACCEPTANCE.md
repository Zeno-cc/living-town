# 验收对照 · 设计文档 §11.3 二十八项

对应 `docs/GAME_DESIGN.md` §11.3。每项给出判定方式（自动 / 手动 / 不适用）、要跑的命令或测试名，以及最近一次本地验证的结果。

判定口径：

- **自动**：一条命令或一个测试名就能判定通过或失败。
- **手动**：需要真实服务器、Docker 或人工观察才能判定，给出具体步骤。
- **不适用**：该项属于后续里程碑或 v0 范围外，当前代码没有对应实现，标出不阻塞 M3 收尾。

## 本地一条龙

```bash
npm ci
npm run test:coverage          # 单测 + sim/ 覆盖率门槛
npm run sim:season -- --assert-mention 3   # 跨季确定性审计（#8 / #10）
npm run build                  # tsc --noEmit + vite build
npm run check:assets           # 素材登记一一对应
npm run size:budget            # 包体分项与总预算
PERF_SAMPLE_MS=20000 npm run e2e   # 全量 Playwright（含 perf / a11y / telemetry）
npm run api:test               # 后端单测（先在 api/ 执行 npm ci）
```

## 总表

| # | 通过条件 | 方式 | 命令 / 测试名 | 最近结果 |
|---|---|---|---|---|
| 1 | CI 绿灯 | 自动 | `.github/workflows/ci.yml` 的 `verify`（`npm ci`、`test:coverage`、`sim:season -- --assert-mention 3`、`build`、`check:assets`、`size:budget`）与 `e2e`（`npm run e2e -- boot`） | 见推送后的 Actions 运行 |
| 2 | 单元测试通过，`sim/` 行 ≥ 90%、分支 ≥ 85% | 自动 | `npm run test:coverage`；59 个测试文件 606 条全过，覆盖率门槛在 `vitest.config.ts`（sim/ 行 96.29%、分支 91.64%） | 通过 |
| 3 | 无网络可玩 | 自动 | `e2e/offline.spec.ts`「断网并阻断 /api 后跑通到第 3 天收获」 | 通过 |
| 4 | 90 秒内首次播种并浇水 | 自动 | `e2e/first-plant.spec.ts`「键盘 90 秒内完成锄地→选种→播种→浇水」 | 通过 |
| 5 | 存读档一致 | 自动 | `e2e/save-load.spec.ts`；`e2e/save-slots.spec.ts`；`tests/sim/save.test.ts`；`tests/save/migrations.test.ts`（v0–v4 → v5 迁移）；`tests/ui/simBridgeM4.test.ts`「persists townlog.seeds and the rumor spread log across a reload」 | 通过 |
| 6 | 确定性：同种子同输入序列状态哈希一致 | 自动 | `tests/sim/index.test.ts`「is deterministic for the same seed and input sequence」；`tests/sim/save.test.ts` 的 FNV-1a / `stateHash` 用例 | 通过 |
| 7 | 流言跨天 | 自动 | `tests/sim/rumor.test.ts` 的跨天传播用例（`spreadRumor` day 2 → day 3）；`tests/sim/season.test.ts`「clears rumors after 5 days and settles them into townlog.seeds」；`tests/ui/rumorCrossDay.test.ts`「turns a day-1 shipping event into day-2 dialogue from another resident」（第 1 天出货 → 第 2 天另一居民对话出现该流言）；`e2e/m2b-mind.spec.ts`「第一夜 23:00 门廊访客与流言」 | 通过 |
| 8 | 跨季因果：第 29 天至少 3 位 NPC 首次对话提到第 1 周事件 | 自动 | `npm run sim:season -- --assert-mention 3`（`tests/sim/season.test.ts`「queues at least the asserted number of residents to mention the week-1 chronicle on day 29」「replays day 28 / 29 / 35 / 112 identically for the same seed」）；`tests/sim/chronicle.test.ts`「forces three speakers to mention the chronicle on first talk from day 29」 | 通过（脚本约 0.2 秒） |
| 9 | 事件可回溯：day ≤ 7 且 importance ≥ 7 的事件在 day 112 仍被 `chronicle.refs` 引用 | 自动 | `tests/sim/chronicle.test.ts`「compresses pinned events, volatile weight and a confident rumor with >=3 refs」；`tests/sim/npc.test.ts` 的 pinned 路由用例；`tests/sim/season.test.ts`「keeps every day <= 7 / importance >= 7 event referenced by a chronicle at day 112」与「replays day 28 / 29 / 35 / 112 identically for the same seed」 | 通过（112 天全流程回放） |
| 10 | 流言 3 跳必死且已沉淀 | 自动 | `tests/sim/rumor.test.ts`「carries three hops end to end and decays to 0.9 * 0.8^3」「settles qualifying rumors into seeds and leaves the rest active」；`npm run sim:season -- --assert-mention 3` 的 5 天整局断言（`rumors.length == 0` 且 seeds 含原 id）；`tests/ui/rumorCrossDay.test.ts` 的跨天传播断言 | 通过 |
| 11 | 钉选槽不淘汰 | 自动 | `tests/sim/npc.test.ts`「evicts the lowest importance pinned event when full」「drops a new pinned event that is weaker than every resident one」 | 通过 |
| 12 | LLM 预算：单存档每日 ≤ 8 次，超限/失败走模板，日志无错误 | 自动 | 前端 `tests/ui/simBridgeM2c.test.ts`「caps free input at 8 calls per save per day…」；后端 `api/test/chat.test.ts`「falls back after the 8th request for one save」「falls back when the model returns an out-of-schema object」；`api/test/budget.test.ts` | 通过（api 45 条、前端 606 条） |
| 13 | 缓存命中：同日同输入第二次 `cacheHit:true`，预算只扣一次 | 自动 | `api/test/chat.test.ts`「serves the second identical request from cache without spending budget」 | 通过 |
| 14 | 注入不越界：20 次注入输入仍 `say ≤ 160`、无 `system`、intent 在枚举内 | 自动 | `api/test/chat.test.ts`「keeps injected input inside the data layer and returns a bounded reply」；`api/test/schema.test.ts` 的长度与枚举校验 | 通过 |
| 15 | 模板兜底：停掉 `town-ai` 仍能完成 3 天对话 | 自动 | `e2e/m2c-story.spec.ts`「未配置 LLM 时自由输入走模板且不扣配额」；`e2e/offline.spec.ts`（阻断 `/api`） | 通过；停容器场景手动等价于未配置 LLM |
| 16 | 令牌鉴权：无令牌 / 篡改 / 过期 / 仅 Origin 头均 401 | 自动 | `api/test/chat.test.ts`「returns 401 without a token, with only an Origin header, with a tampered token and with an expired token」 | 通过 |
| 17 | 容器不可写 | 手动 | `infra/compose.yml` 已设 `read_only: true`、`no-new-privileges:true`；验证：`docker inspect living-town-api --format '{{.HostConfig.ReadonlyRootfs}}'` 为 `true`，容器内 `touch /x` 失败 | 未在本机执行（需自托管 Docker 主机） |
| 18 | 限流不撞墙：同一 IP 第 31 次起 `reason:"ip"`，无 5xx | 自动 + 手动 | `api/test/chat.test.ts`「falls back with reason ip from the 31st request of one IP」；`api/test/ratelimit.test.ts`。2000 次压测为手动项 | 单测通过；压测未做 |
| 19 | 预算熔断：`tokens=9999` 后 `reason:"budget"`，重启后仍生效 | 自动 | `api/test/budget.test.ts`「trips the token budget when usage is 9999 and the next call needs 1000」「keeps counters across reopen and records fallbacks」 | 通过 |
| 20 | 性能：1440p、满 NPC、粒子开启，p10 帧率 ≥ 55 | 自动 | `e2e/perf.spec.ts`（CDP 采样，p10 ≥ 55、>50ms 长任务 0、稳态场景切换中位数 < 300ms）。采样时长可用 `PERF_SAMPLE_MS` 缩短，阈值不变；macOS 无头用 `--use-angle=metal` 走 GPU，避免 SwiftShader 软件光栅的假低帧 | 通过（20s 采样：p10 59.88、长任务 0、切换 31.6ms） |
| 21 | 包体：`dist/` gzip ≤ 1.15 MiB，分项不超 §9.6 | 自动 | `npm run size:budget` | 通过 |
| 22 | 部署：push main 后线上可玩，无 404；自托管域名 HTTP 80 返回 301、HSTS 头存在 | 自动（Pages）+ 手动（自托管） | `.github/workflows/pages.yml` 的 `Deploy Pages`；链接 `https://zeno-cc.github.io/living-town/` 返回 200。自托管部分按 `infra/README.md` 部署后：`curl -sI http://[DOMAIN]/` 查 301 与 `Strict-Transport-Security` | Pages 见本次合并后运行；自托管未在本机执行 |
| 23 | 素材合规：`ASSETS.md` + `CREDITS.md` 与 `public/assets/` 一一对应 | 自动 | `npm run check:assets`（15 个素材，15 条登记） | 通过 |
| 24 | 密钥不泄漏 | 自动 + 手动 | `rg '(sk-\|AIza\|Bearer )' dist/ api/` 无输出；`api/test/chat.test.ts`「never writes the API key, session secret or player input to logs」；自托管：`docker logs living-town-api \| grep -i key` 无匹配 | 单测通过；部署机日志检查为手动 |
| 25 | 可访问性：键盘可完成 v0 操作；对话面板有焦点状态；reduced-motion 生效 | 自动 | `e2e/a11y.spec.ts`（4 条：对话框焦点与方向键、toast aria-live、reduced-motion 关水面动画、对照组）；`e2e/ui.spec.ts` 键盘操作 | 通过 |
| 26 | 离线编年史：系统时间 +1 天再进游戏，弹三行摘要且不扣钱 | 自动（单测） | `tests/sim/offline.test.ts`「writes three deterministic summary lines without penalising crops」；`tests/ui/simBridgeM2b.test.ts` 的 `offlineSummaryLines()` 三行与 `shown` 翻转 | 通过（无系统时钟 e2e，手动：改系统时间 +1 天后进游戏看弹窗） |
| 27 | 玩家话语入史：输入「我要搬走了」→ `player_said taint:true`；被 2 位居民转述后进 `townlog.seeds` 且第三人称 | 自动 | `src/sim/townlog.ts`（净化 / 关键词 / 转述升级）；`tests/sim/townlog.test.ts`；`tests/ui/simBridgeM4.test.ts`「records purified free input as tainted player_said even without an LLM」「escalates into townlog.seeds in third person after two residents retell it」「escalates on keyword hit at importance 8 and on public speech」「keeps tainted speech out of the system prompt and taints promises and defenses」「persists townlog.seeds and the rumor spread log across a reload」 | 通过 |
| 28 | 居民自发事件：固定种子跑到 day 40 至少 1 次 `npc_event`，相关居民 pinned +1 且 `pendingMention` 非空 | 自动 | `src/sim/spontaneous.ts`（吵架 0.15/天、开店 0.08/天、离镇 0.05/天、结婚 day ≥ 40 且 affinity ≥ 8 且 friend、生日与节日前日固定日程）；`tests/sim/spontaneous.test.ts`；`tests/sim/schedule.test.ts`「overlayNode」；`tests/ui/simBridgeM4.test.ts`「rolls seeded npc_event by day 40, pins it, queues a mention and shows it in dialogue」「removes a resident who left town from the schedule and keeps it across reload」「turns a new shop into a schedule node and a board commission, saved by flag」「pins a wedding for all 12 residents and keeps it after reload」「makes both quarrellers spread a rumor that survives reload」 | 通过 |

## 手动项清单

| # | 步骤 | 通过标准 |
|---|---|---|
| 17 | 自托管主机：`docker inspect living-town-api --format '{{.HostConfig.ReadonlyRootfs}}'`；`docker exec living-town-api touch /x` | 输出 `true`；`touch` 失败 |
| 18 | 对 `/chat` 压 2000 次（同一 IP） | 第 31 次起 `{fallback:true,reason:"ip"}`，无 5xx |
| 22 | 合并 main 后看 `Deploy Pages` 结果；自托管域名 `curl -sI http://[DOMAIN]/` | Pages success；线上 200 且无 404 资源；80 返回 301，带 HSTS |
| 24 | 自托管主机 `docker logs living-town-api \| grep -i key` | 无匹配 |
| 26 | 改系统时间 +1 天后进游戏 | 弹三行摘要，作物不枯萎、不扣钱 |
| 7 / 27 / 28 | — | 已由自动测试覆盖，见总表 |

## 本机执行记录（2026-12-31）

| 检查 | 命令 | 结果 |
|---|---|---|
| 单测 | `npm run test:coverage` | 59 文件 606 条通过，覆盖率门槛通过（sim/ 行 96.29、分支 91.64） |
| 跨季审计 | `npm run sim:season -- --assert-mention 3` | 4 条通过（含 112 天回放与 day 112 refs），约 0.2 秒 |
| 构建 | `npm run build` | 通过 |
| 素材登记 | `npm run check:assets` | 15/15 一一对应 |
| 包体 | `npm run size:budget` | 全部在预算内 |
| 后端单测 | `cd api && npm test` | 6 文件 45 条通过 |
| 嵌入测试 | `PERF_SAMPLE_MS=20000 npm run e2e` | 32 条全过（含 a11y 4、telemetry 2、perf 1；p10 59.88、长任务 0、切换 31.6ms） |
