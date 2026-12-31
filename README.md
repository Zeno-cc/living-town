# 活世界 · Living Town

星露谷风格像素小镇的 AI 生活模拟游戏。云端开发，本地不存代码。

- 仓库即开发平台：GitHub 仓库 + GitHub Actions + GitHub Pages
- 在线地址：https://zeno-cc.github.io/living-town/
- 云端 IDE：仓库页按 `.` 打开 github.dev；或 Actions 标签页建 Codespace

## 开发

```bash
npm ci                # 按 package-lock.json 精确安装
npm run dev           # http://localhost:5173
npm run build         # 类型检查 + 打包到 dist/
npm test              # vitest 单元测试
npm run test:coverage # 测试 + 覆盖率门槛（sim/ 行 ≥ 90%、分支 ≥ 85%）
npm run check:assets  # 校验 public/assets 与 ASSETS.md 一一对应
npm run size:budget   # 校验 dist 分项与总包体预算
npm run ci:verify     # 本地跑一遍与 CI 等价的检查
npm run e2e           # Playwright boot 冒烟（需先 build）
```

## 云端

- 推送 `main` 自动跑 CI 并部署到 GitHub Pages
- `.devcontainer/` 让 Codespaces 用 2 核机器，免费额度 120 核时/月
- 不在本地跑 `npm install`，依赖由云端环境与 CI 安装

## 后端与部署

- `api/`：Node 22 + Hono + SQLite 的 AI NPC 服务（`POST /session`、`POST /chat`、`GET /healthz`），见 `docs/API.md`
- `infra/`：自托管 compose、nginx 模板、`deploy.sh` / `rollback.sh` / `backup.sh` 与部署手册，见 `infra/README.md`
- `.github/workflows/deploy-api.yml`：`api/**` 或 `infra/**` 变更时测试、构建镜像并（配置 secrets 后）SSH 发布
- 本地跑 API 单测：`npm run api:test`（需先在 `api/` 执行 `npm ci`）

## 目录

```
src/main.ts         Phaser 4 入口
src/sim/            纯 TypeScript 模拟层（无 Phaser、无 Date.now、无 Math.random）
tests/              vitest 单测
e2e/                Playwright 冒烟
tools/              包体预算与素材登记检查
api/                AI NPC 后端服务（Node 22 + Hono + SQLite）
infra/              自托管部署物（compose / nginx / 脚本）
public/assets/      游戏素材（登记在 ASSETS.md）
ASSETS.md           素材登记表
CREDITS.md          素材署名与许可
index.html          Vite 入口页
.github/workflows/  CI 与 Pages 部署
.devcontainer/      Codespaces 配置
```
