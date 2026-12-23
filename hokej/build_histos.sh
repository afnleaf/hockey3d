#!/usr/bin/env bash
# Full histos build: pack and verify. publish_pages.sh publishes the result.
set -euo pipefail
cd "$(dirname "$0")"

relay_base="${RELAY_BASE-https://hokej-relay.stezup.dev}"
out=../output/index.html

# Dev server loads public/three.js; keep it in step with the packed copy.
bun install --frozen-lockfile
bun build three_global.js --format iife --minify --outfile public/three.js
RELAY_BASE="$relay_base" ./pack.sh

size=$(wc -c < "$out")
fail() { echo "check failed: $1" >&2; exit 1; }
(( size > 500000 )) || fail "$out is $size bytes, three.js likely missing"
! grep -q jsdelivr "$out" || fail "CDN reference in $out"
if [[ -n "$relay_base" ]]; then
  grep -qF "$relay_base" "$out" || fail "relay base $relay_base not baked in"
fi
echo "built $out ($size bytes, relay ${relay_base:-same-origin})"
