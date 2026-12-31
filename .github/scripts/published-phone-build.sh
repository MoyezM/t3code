#!/usr/bin/env bash
# M3 Code: prints the build number published on a phone release, or 0 when there is none yet.
# Usage: published-phone-build.sh <tag> <file with the number> <jq path of the number>
# A lookup that keeps failing is an error: reading it as 0 would let an older build replace a newer one.
set -euo pipefail

lookup() {
  local tags assets number
  # An unknown tag is an empty list here, not an error.
  tags="$(gh api "repos/$GITHUB_REPOSITORY/git/matching-refs/tags/$1" --jq '.[].ref')" || return 1
  if ! grep -qx "refs/tags/$1" <<<"$tags"; then echo 0 && return; fi
  assets="$(gh release view "$1" --json assets --jq '.assets[].name')" || return 1
  if ! grep -qxF "$2" <<<"$assets"; then echo 0 && return; fi
  number="$(gh release download "$1" --pattern "$2" --output - | jq -er "$3")" || return 1
  [[ "$number" =~ ^[0-9]+$ ]] || return 1
  echo "$number"
}

for attempt in 1 2 3 4 5; do
  if lookup "$@"; then exit 0; fi
  sleep "$((attempt * ${RETRY_SECONDS:-5}))"
done
echo "::error title=$1::Could not read which build is published, so nothing was replaced." >&2
exit 1
