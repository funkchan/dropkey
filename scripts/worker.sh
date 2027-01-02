#!/bin/sh
# Builds the Cloudflare Worker, then previews it locally or deploys it.
set -eu
cd "$(dirname "$0")/.."
export NEXT_TELEMETRY_DISABLED=1
# Real environment values win over .env.local, so a stale local file cannot reach production.
set -a
. ./.env.example
set +a
unset CHANNELS_API_KEY
case "${1:-}" in
  preview) export NEXT_PUBLIC_APP_URL=http://localhost:8787 ;;
  build|deploy) export NEXT_PUBLIC_APP_URL=https://handavi.funkchan.net ;;
  *) echo "Usage: scripts/worker.sh preview|build|deploy" >&2; exit 1 ;;
esac
npm run stellar
cd apps/web
npx opennextjs-cloudflare build
node ../../scripts/strip-env.mjs
case "$1" in
  # Wrangler reads CHANNELS_API_KEY from .env.local here. OpenNext's own preview command does not.
  preview) npx wrangler dev --port 8787 --host localhost:8787 ;;
  deploy) npx opennextjs-cloudflare deploy ;;
esac
