#!/usr/bin/env bash
# 回滚到上一个镜像。在服务器 /srv/living-town 下执行。
set -euo pipefail

cd "$(dirname "$0")"

COMPOSE_FILE="docker-compose.yml"

if [ ! -f .image_tag.prev ]; then
  echo "[rollback] no .image_tag.prev, nothing to roll back to" >&2
  exit 1
fi

PREV="$(cat .image_tag.prev)"
export IMAGE_TAG="$PREV"

echo "[rollback] IMAGE_TAG=$IMAGE_TAG"
docker compose -f "$COMPOSE_FILE" up -d --no-deps api

echo "$IMAGE_TAG" > .image_tag
echo "[rollback] waiting for /healthz (60s)"
for i in $(seq 1 60); do
  status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}unknown{{end}}' living-town-api 2>/dev/null || echo missing)"
  if [ "$status" = "healthy" ]; then
    echo "[rollback] healthy after ${i}s"
    exit 0
  fi
  sleep 1
done

echo "[rollback] previous image is not healthy either" >&2
exit 1
