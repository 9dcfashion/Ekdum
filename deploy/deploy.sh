#!/usr/bin/env bash
# Build and (re)start Sethly, then make sure the shared nginx serves sethly.in.
#
#   bash /opt/tanishq/sethly/deploy/deploy.sh            # git pull, then rebuild
#   bash /opt/tanishq/sethly/deploy/deploy.sh --no-pull  # rebuild what is checked out
set -euo pipefail

REPO=$(cd "$(dirname "$0")/.." && pwd)
SITES=/opt/tanishq/nginx/sites
CERT=/opt/tanishq/nginx/certs/sethly.in/fullchain.pem
NGINX=kind-donation-nginx-1
COMPOSE=(docker compose -f "$REPO/deploy/docker-compose.yml")
cd "$REPO"

[ -f .env.production ] || { echo "Missing $REPO/.env.production (start from .env.example)." >&2; exit 1; }
[ "${1:-}" = "--no-pull" ] || git pull --ff-only

"${COMPOSE[@]}" up -d --build
docker image prune -f >/dev/null

status=starting
for _ in $(seq 1 45); do
  status=$(docker inspect -f '{{.State.Health.Status}}' "$("${COMPOSE[@]}" ps -q sethly-web)" 2>/dev/null || echo starting)
  [ "$status" = healthy ] && break
  sleep 2
done
echo "sethly-web: $status"

# nginx site: the HTTPS version once a cert exists, otherwise the HTTP stage.
# A config nginx rejects is rolled back so the other sites on it keep working.
if [ -f "$CERT" ]; then src=deploy/nginx/sethly.in.https.conf; else src=deploy/nginx/sethly.in.conf; fi
dst="$SITES/sethly.in.conf"
if ! cmp -s "$src" "$dst"; then
  bak=$(mktemp)
  had=0
  if [ -f "$dst" ]; then cp "$dst" "$bak"; had=1; fi
  cp "$src" "$dst"
  if docker exec "$NGINX" nginx -t >/dev/null 2>&1; then
    docker exec "$NGINX" nginx -s reload
    echo "nginx: installed $(basename "$src")"
  else
    docker exec "$NGINX" nginx -t || true
    if [ "$had" = 1 ]; then cp "$bak" "$dst"; else rm -f "$dst"; fi
    echo "nginx rejected $(basename "$src"); rolled back." >&2
    exit 1
  fi
fi

[ "$status" = healthy ] || { echo "sethly-web is not healthy; check: ${COMPOSE[*]} logs --tail 100" >&2; exit 1; }
