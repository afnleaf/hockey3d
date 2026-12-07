#!/usr/bin/env bash
# Stores one game's play-by-play as lab/data/<id>.json for heatmap3d.html.
set -euo pipefail
id="${1:?usage: $0 GAME_ID}"
cd "$(dirname "$0")"
mkdir -p data
curl -fsS -o "data/$id.json" "https://api-web.nhle.com/v1/gamecenter/$id/play-by-play"
echo "stored data/$id.json"
