# 活世界 · Living Town

星露谷风格像素小镇的 AI 生活模拟游戏。云端开发，本地不存代码。

- 仓库即开发平台：GitHub 仓库 + GitHub Actions + GitHub Pages
- 在线地址：https://zeno-cc.github.io/living-town/
- 云端 IDE：仓库页按 `.` 打开 github.dev；或 Actions 标签页建 Codespace

## 开发

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # 类型检查 + 打包到 dist/
```

## 云端

- 推送 `main` 自动跑 CI 并部署到 GitHub Pages
- `.devcontainer/` 让 Codespaces 用 2 核机器，免费额度 120 核时/月
- 不在本地跑 `npm install`，依赖由云端环境与 CI 安装

## 目录

```
src/main.ts         Phaser 4 入口
index.html          Vite 入口页
.github/workflows/  CI 与 Pages 部署
.devcontainer/      Codespaces 配置
```
