#!/usr/bin/env bash
# Inspect SFTPs read-only. Persist the inventory only when every account has a report.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
out=$(mktemp)
trap 'rm -f -- "$out"' EXIT
compose=(docker compose -f docker-compose.prod.yml --env-file .env.prod)
backend=$("${compose[@]}" ps -q backend)
test -n "$backend"
image=$(docker inspect --format '{{.Image}}' "$backend")
# Package the XLSX library without modifying the running backend image.
docker run --rm --network none -v "$PWD/tools:/repo/tools:ro" \
  -v "$PWD/promo-manager/vendor:/repo/promo-manager/vendor:ro" -w /repo "$image" node tools/package-sftp-dictionary-reader.cjs \
  | docker exec -i "$backend" node - > "$out"
docker exec -i "$backend" node -e "$(cat tools/import-sftp-dictionary.cjs)" < "$out"
