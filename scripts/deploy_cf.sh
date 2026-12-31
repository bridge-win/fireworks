#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

PREVIEW_ONLY=false
if [[ "${1:-}" == "--preview" ]]; then
  PREVIEW_ONLY=true
fi

echo "=== [1/3] Running Invariant Gate ==="
bash scripts/check_invariants.sh

echo "=== [2/3] Checking Cloudflare Wrangler CLI ==="
if command -v wrangler >/dev/null 2>&1; then
  WRANGLER_CMD=(wrangler)
elif command -v npx >/dev/null 2>&1; then
  WRANGLER_CMD=(npx --yes wrangler)
else
  echo "ERROR: Neither 'wrangler' nor 'npx' was found in PATH."
  echo "Install Node.js (https://nodejs.org) or run: npm i -g wrangler"
  exit 1
fi

if ! "${WRANGLER_CMD[@]}" whoami >/dev/null 2>&1; then
  echo "Not logged in to Cloudflare. Launching 'wrangler login'..."
  "${WRANGLER_CMD[@]}" login
fi

echo "=== [3/3] Deploying to Cloudflare Workers Static Assets ==="
if [ "$PREVIEW_ONLY" = true ]; then
  echo "Deploying preview to *.workers.dev (skipping custom domain route)..."
  "${WRANGLER_CMD[@]}" deploy --no-bundle --env "" --var PREVIEW_MODE:true || "${WRANGLER_CMD[@]}" deploy
else
  echo "Deploying production to https://fireworks.xvis.cc ..."
  "${WRANGLER_CMD[@]}" deploy
fi

echo "DONE: Deployment complete -> https://fireworks.xvis.cc"
