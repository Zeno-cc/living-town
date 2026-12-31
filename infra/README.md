# 活世界 · 春分镇 自托管后端部署手册

自托管目标：单台 4c4g 服务器，Docker Compose 跑一个 `living-town-api` 容器，现有 nginx 同源反代静态与 `/api`。不用 Cloudflare / Workers。

## 目录（服务器 `/srv/living-town/`）

```
/srv/living-town/
  docker-compose.yml        # 从 infra/compose.yml 复制
  .env                      # chmod 600，不进 git
  .image_tag / .image_tag.prev
  deploy.sh  rollback.sh  backup.sh   # 从 infra/ 复制并 chmod +x
  data/api.sqlite  data/backup/
  dist/                     # 前端构建产物，挂进 nginx
  nginx/[DOMAIN].conf       # 从 infra/nginx/[DOMAIN].conf 替换域名后复制
  certbot-www/  letsencrypt/
```

## 一次性初始化

1. 解析域名：`[DOMAIN]` A 记录指向服务器公网 IP。
2. 网络与挂载（已有 nginx 容器 `[NGINX_CONTAINER]`）：
   ```bash
   docker network create edge 2>/dev/null || true
   docker network connect edge [NGINX_CONTAINER] || true
   ```
   给 nginx 容器挂载：
   ```bash
   docker run -d --name [NGINX_CONTAINER] --network edge \
     -p 80:80 -p 443:443 \
     -v /srv/living-town/nginx:/etc/nginx/conf.d:ro \
     -v /srv/living-town/dist:/var/www/living-town:ro \
     -v /srv/living-town/letsencrypt:/etc/letsencrypt:ro \
     -v /srv/living-town/certbot-www:/var/www/certbot:ro \
     nginx:1.27-alpine
   ```
   已有 nginx 容器时只补 `docker network connect edge [NGINX_CONTAINER]` 和对应挂载。
3. 证书（首次，nginx 未起或先用 80 端口 server 块）：
   ```bash
   docker run --rm -v /srv/living-town/letsencrypt:/etc/letsencrypt \
     -v /srv/living-town/certbot-www:/var/www/certbot \
     certbot/certbot certonly --webroot -w /var/www/certbot -d [DOMAIN] --agree-tos -m [EMAIL]
   ```
   续期 cron（每天 03:15）：
   ```
   15 3 * * * docker run --rm -v /srv/living-town/letsencrypt:/etc/letsencrypt -v /srv/living-town/certbot-www:/var/www/certbot certbot/certbot renew --quiet && docker exec [NGINX_CONTAINER] nginx -s reload
   ```
4. 复制部署物：
   ```bash
   cp infra/compose.yml /srv/living-town/docker-compose.yml
   cp infra/deploy.sh infra/rollback.sh infra/backup.sh /srv/living-town/
   chmod +x /srv/living-town/*.sh
   sed 's/\[DOMAIN\]/[DOMAIN]/g' infra/nginx/[DOMAIN].conf > /srv/living-town/nginx/[DOMAIN].conf
   ```
5. `.env`（chmod 600，模板见 `infra/.env.example`）：
   ```
   LLM_API_KEY=[LLM_KEY]
   LLM_MODEL=[LLM_MODEL]
   LLM_BASE_URL=[LLM_BASE_URL]
   DAILY_GLOBAL_LIMIT=1200
   PER_IP_DAILY_LIMIT=30
   PER_SAVE_DAILY_LIMIT=8
   TOKEN_HARD_LIMIT=10000
   TOKEN_SOFT_LIMIT=9000
   ALLOWED_ORIGIN=https://[DOMAIN]
   SESSION_SECRET=[32字节随机串]
   DB_PATH=/data/api.sqlite
   PORT=8787
   ```
   `SESSION_SECRET` 用 `openssl rand -hex 32` 生成。
6. 数据目录属主（容器以 uid 1000 运行）：
   ```bash
   mkdir -p /srv/living-town/data/backup
   chown -R 1000:1000 /srv/living-town/data
   ```
7. 首次启动：
   ```bash
   cd /srv/living-town
   IMAGE_TAG=sha-[COMMIT] docker compose pull api
   IMAGE_TAG=sha-[COMMIT] docker compose up -d --no-deps api
   docker logs -f living-town-api   # 应看到 server.start
   curl -fsS https://[DOMAIN]/api/healthz
   ```
8. 备份 cron（每天 03:30）：
   ```
   30 3 * * * cd /srv/living-town && ./backup.sh >> /tmp/living-town-backup.log 2>&1
   ```
   恢复：`gunzip -c data/backup/api-[时间].sqlite.gz > data/api.sqlite && docker compose restart api`。

## 发布与回滚

- push `main` 且改动 `api/**` 或 `infra/**` 时，`.github/workflows/deploy-api.yml` 跑测试 → 构建并推送 `ghcr.io/zeno-cc/living-town-api:sha-[commit]` → SSH 到服务器执行 `./deploy.sh sha-[commit]`。
- 手动发布：`./deploy.sh sha-[commit]`。
- 回滚：`./rollback.sh`（读 `.image_tag.prev` 起上一个镜像并写回 `.image_tag`）。
- nginx 变更后：`docker exec [NGINX_CONTAINER] nginx -t && docker exec [NGINX_CONTAINER] nginx -s reload`。

## GitHub Secrets（仓库 Settings → Secrets and variables → Actions）

| Secret | 说明 |
|---|---|
| `DEPLOY_HOST` | 服务器公网 IP 或域名 |
| `DEPLOY_USER` | 部署用户（需 docker 权限） |
| `DEPLOY_SSH_KEY` | 该用户的私钥（只读部署密钥亦可） |
| `DEPLOY_PORT` | SSH 端口，默认 22 |

未配置 `DEPLOY_HOST` 时，workflow 只构建推送镜像，跳过 SSH 部署步骤。

## 校验清单

```bash
curl -fsS https://[DOMAIN]/api/healthz                       # {ok, version, day, budgetUsed}
docker inspect living-town-api --format '{{.HostConfig.ReadonlyRootfs}}'   # true
docker exec living-town-api touch /x                        # 应失败：Read-only file system
docker logs living-town-api | grep -i key                   # 无输出
curl -sI http://[DOMAIN] | head -3                          # 301
curl -sI https://[DOMAIN] | grep -i strict-transport-security
```

## 约束

- 只挂 `./data:/data`，根文件系统只读，`tmpfs /tmp` 32m，`mem_limit 256m`，`cpus 0.5`。
- `api` 不发布宿主端口，仅在 `edge` 网络内由 nginx 反代。
- 密钥只经 `.env` 注入，不进镜像、不进日志；供应商控制台设月度硬上限，每季度轮换 `SESSION_SECRET` 与 `LLM_API_KEY`。
- SQLite schema 变更必须向后兼容一个版本（先加列，下个版本再删列），保证回滚后旧镜像能读新库。
