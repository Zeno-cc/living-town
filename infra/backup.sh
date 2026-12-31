#!/usr/bin/env bash
# SQLite 备份：sqlite3 .backup -> gzip -> 保留 14 天。cron 每天 03:30。
set -euo pipefail

cd "$(dirname "$0")"

DB="${DB_PATH:-data/api.sqlite}"
OUT_DIR="data/backup"
mkdir -p "$OUT_DIR"

if [ ! -f "$DB" ]; then
  echo "[backup] $DB not found, skip" >&2
  exit 0
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TARGET="$OUT_DIR/api-$STAMP.sqlite"

sqlite3 "$DB" ".backup '$TARGET'"
gzip -f "$TARGET"

find "$OUT_DIR" -name 'api-*.sqlite.gz' -type f -mtime +14 -delete

echo "[backup] wrote $TARGET.gz"
