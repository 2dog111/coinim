#!/usr/bin/env bash
# One-command release of coin.im: the commit on GitHub main -> server `ops`.
# Usage: scripts/deploy/deploy.sh            (HEAD must be clean and pushed to origin/main)
# Builds on the server from `git archive`, switches the `current` symlink, restarts the service,
# checks loopback and public pages, rolls back on failure, removes superseded releases on success.
set -euo pipefail

HOST="${DEPLOY_HOST:-ops}"
ROOT=/opt/coin-im-planner
SERVICE=coin-im-planner
PORT=3216
SITE=https://coin.im

cd "$(git rev-parse --show-toplevel)"
[ -z "$(git status --porcelain)" ] || { echo "Working tree is not clean." >&2; exit 1; }
git fetch -q origin main
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || { echo "HEAD is not origin/main: push first." >&2; exit 1; }

SHA="$(git rev-parse --short HEAD)"
REL="$(date -u +%Y%m%d-%H%M)-$SHA"
echo "Release $REL -> $HOST"

git archive --format=tar HEAD | ssh "$HOST" "set -e; rm -rf /var/tmp/coin-build; mkdir -p /var/tmp/coin-build; tar -x -C /var/tmp/coin-build"

ssh "$HOST" REL="$REL" ROOT="$ROOT" SERVICE="$SERVICE" PORT="$PORT" 'bash -s' <<'REMOTE'
set -euo pipefail
cd /var/tmp/coin-build
npm ci --force --no-audit --no-fund >/dev/null
npm run build >/var/tmp/coin-build.log 2>&1 || { tail -40 /var/tmp/coin-build.log; exit 1; }
NEW="$ROOT/releases/$REL"
PREV="$(readlink -f "$ROOT/current")"
sudo mkdir -p "$NEW"
sudo cp -a .next/standalone/. "$NEW/"
sudo mkdir -p "$NEW/.next"
sudo cp -a .next/static "$NEW/.next/static"
[ -d public ] && sudo cp -a public "$NEW/public"
sudo mkdir -p "$NEW/.next/cache"
sudo chown -R root:root "$NEW"
sudo chmod -R a+rX "$NEW"
sudo chown -R coinplanner:coinplanner "$NEW/.next/cache"
sudo ln -sfn "$NEW" "$ROOT/current"
sudo systemctl restart "$SERVICE"
ok=0
for _ in $(seq 1 20); do
  if curl -fsS -o /dev/null "http://127.0.0.1:$PORT/api/status" && curl -fsS -o /dev/null -H "Accept: text/html" "http://127.0.0.1:$PORT/"; then ok=1; break; fi
  sleep 1
done
if [ "$ok" != 1 ]; then
  echo "New release does not answer; rolling back to $PREV" >&2
  sudo ln -sfn "$PREV" "$ROOT/current"
  sudo systemctl restart "$SERVICE"
  sudo rm -rf "$NEW"
  exit 1
fi
echo "PREV=$PREV"
REMOTE

fail=0
for path in / /old /cases.json /sitemap.xml /robots.txt /llms.txt /feed.xml /blog /crypto-forecasts /api/status; do
  code="$(curl -s -o /dev/null -w '%{http_code}' "$SITE$path")"
  echo "$code $path"
  [ "$code" = 200 ] || fail=1
done
if [ "$fail" = 1 ]; then
  echo "Public check failed. The previous release is still on the server; inspect, then roll back by hand:" >&2
  echo "  ssh $HOST 'ls $ROOT/releases'" >&2
  exit 1
fi

# Public checks passed: keep only the current release and drop the build directory.
ssh "$HOST" ROOT="$ROOT" 'bash -s' <<'REMOTE'
set -euo pipefail
CUR="$(readlink -f "$ROOT/current")"
for dir in "$ROOT"/releases/*; do [ "$dir" = "$CUR" ] || sudo rm -rf "$dir"; done
rm -rf /var/tmp/coin-build /var/tmp/coin-build.log
ls "$ROOT/releases"
REMOTE
echo "Released $REL"
