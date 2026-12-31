#!/usr/bin/env bash
# 活世界 · 春分镇 API 发布脚本（在服务器 /srv/living-town 下执行）
# 用法：./deploy.sh <IMAGE_TAG>   或   IMAGE_TAG=sha-xxxx ./deploy.sh
set -euo pipefail

cd "$(dirname "$0")"

TAG="${1:-${IMAGE_TAG:-}}"
if [ -z "$TAG" ]; then
  echo "usage: deploy.sh <IMAGE_TAG>" >&2
  exit 1
fi
export IMAGE_TAG="$TAG"

COMPOSE_FILE="docker-compose.yml"

echo "[deploy] target IMAGE_TAG=$IMAGE_TAG"
echo "[deploy] backup first"
./backup.sh

if [ -f .image_tag ] && [ "$(cat .image_tag)" != "$IMAGE_TAG" ]; then
  cp .image_tag .image_tag.prev
fi
echo "$IMAGE_TAG" > .image_tag

echo "[deploy] pull api"
docker compose -f "$COMPOSE_FILE" pull api

echo "[deploy] up api"
docker compose -f "$COMPOSE_FILE" up -d --no-deps api

echo "[deploy] waiting for /healthz (60s)"
for i in $(seq 1 60); do
  status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}unknown{{end}}' living-town-api 2>/dev/null || echo missing)"
  if [ "$status" = "healthy" ]; then
    echo "[deploy] healthy after ${i}s"
    exit 0
  fi
  if [ "$status" = "unhealthy" ]; then
    echo "[deploy] container unhealthy, rolling back" >&2
    ./rollback.sh
    exit 1
  fi
  sleep 1
done

echo "[deploy] health check timed out, rolling back" >&2
./rollback.sh
exit 1
