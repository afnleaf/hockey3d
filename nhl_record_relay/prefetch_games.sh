#!/usr/bin/env bash
# Usage: prefetch_games.sh [YYYY-MM-DD]
# Stores one day's finished games in the relay. Default day: yesterday, Eastern.
set -euo pipefail

relay=${RELAY_URL:-http://127.0.0.1:8790}
day=${1:-$(TZ=America/New_York date -d yesterday +%F)}
# The relay corrects a stored game after it replies, for up to its 5 s NHL
# timeout. A shorter pause would let two games overlap.
pause=${PREFETCH_PAUSE:-5}

get() {
    curl --silent --show-error --fail --max-time 30 \
        --retry 3 --retry-delay "${PREFETCH_RETRY_DELAY:-30}" \
        --header 'x-histos-app: hokej' "$relay/v1/$1"
}

games=$(get "schedule/$day" | jq -r --arg day "$day" '
    .gameWeek[] | select(.date == $day) | .games[]
    | select(.gameState == "OFF" or .gameState == "FINAL") | .id')

stored=0
failed=0
for id in $games; do
    if get "game/$id" | jq -e '.shifts != null' >/dev/null; then
        stored=$((stored + 1))
    else
        echo "game $id: play-by-play or shifts missing" >&2
        failed=$((failed + 1))
    fi
    sleep "$pause"
done
echo "$day: $stored stored, $failed failed"
[ "$failed" -eq 0 ]
