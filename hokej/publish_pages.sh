#!/usr/bin/env bash
# Tests, builds, and checks the page, then commits and pushes it as hokej.html
# to both Pages repos. The pre-push hook runs this; it is safe to run again.
set -euo pipefail
cd "$(dirname "$0")"
# git sets GIT_DIR for hooks, which would redirect the Pages repo commands.
unset $(git rev-parse --local-env-vars)

page=../output/index.html
pages=("../../afnleaf.github.io master" "../../chetgdp.github.io main")
fail() { echo "publish stopped: $1" >&2; exit 1; }

[[ -z "$(git status --porcelain -- .)" ]] \
  || fail "hokej/ has uncommitted changes, and the build would include them"

cargo test --quiet --manifest-path ../nhl_record_relay/Cargo.toml \
  || fail "relay tests failed"
env -u RELAY_BASE ./build_histos.sh || fail "build failed"
bun test || fail "front-end tests failed"
node check_page.mjs "$page" || fail "page check failed"

scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

# Builds the commit on the remote branch in a separate index, so edits and
# unpushed commits in the local Pages repo are never included.
publish() {
  local repo=$1 branch=$2 name blob tree commit
  name=$(basename "$repo")
  blob=$(git -C "$repo" hash-object -w --no-filters --stdin < "$page") || return 1
  # Workflows push to the same branch, so a push can lose the race.
  for _ in 1 2 3; do
    git -C "$repo" fetch --quiet origin "$branch" || return 1
    if [[ "$(git -C "$repo" rev-parse --quiet --verify \
      "origin/$branch:hokej.html")" == "$blob" ]]; then
      echo "$name: already current"
      return 0
    fi
    (
      export GIT_INDEX_FILE="$scratch/$name"
      git -C "$repo" read-tree "origin/$branch" \
        && git -C "$repo" update-index --add --cacheinfo "100644,$blob,hokej.html" \
        && git -C "$repo" write-tree
    ) > "$scratch/tree" || return 1
    tree=$(< "$scratch/tree")
    commit=$(git -C "$repo" commit-tree "$tree" -p "origin/$branch" \
      -m "Update hokej page.") || return 1
    if git -C "$repo" push --quiet origin "$commit:refs/heads/$branch"; then
      echo "$name: published ${commit:0:7}"
      if [[ "$(git -C "$repo" branch --show-current)" != "$branch" ]] \
        || ! git -C "$repo" merge --quiet --ff-only "$commit" >/dev/null 2>&1; then
        echo "$name: local copy not updated, pull it by hand"
      fi
      return 0
    fi
  done
  return 1
}

failed=()
for entry in "${pages[@]}"; do
  read -r repo branch <<< "$entry"
  publish "$repo" "$branch" || failed+=("$(basename "$repo")")
done
(( ${#failed[@]} == 0 )) || fail "could not publish to ${failed[*]}"
