#!/usr/bin/env bash
# Prints the version the release of HEAD gets, from the pull requests merged since the last
# release tag (see changelog.sh --print-bump): a minor for a feature or a breaking change, a patch
# for fixes only, a major with --major. Prints nothing when nothing merged since makes a release.
#
#   usage: next-version.sh [--major]
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
MAJOR_BUMP=0

while [ $# -gt 0 ]; do
  case "$1" in
    --major) MAJOR_BUMP=1; shift ;;
    *) echo "next-version.sh: unknown argument: $1" >&2; exit 1 ;;
  esac
done

BASE="$(bash "$HERE/changelog.sh" --print-base)"
if [ -z "$BASE" ]; then
  echo "next-version.sh: no <major>.<minor>.<patch> tag to bump from" >&2
  exit 1
fi

if [ "$MAJOR_BUMP" -eq 1 ]; then
  BUMP=major
else
  BUMP="$(bash "$HERE/changelog.sh" --since "$BASE" --print-bump)"
fi

IFS=. read -r MAJOR MINOR PATCH <<< "$BASE"
case "$BUMP" in
  major) echo "$((MAJOR + 1)).0.0" ;;
  minor) echo "${MAJOR}.$((MINOR + 1)).0" ;;
  patch) echo "${MAJOR}.${MINOR}.$((PATCH + 1))" ;;
  "") ;;
esac
