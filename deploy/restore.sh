#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
  echo 'Usage: deploy/restore.sh <backup ID or "latest"> [version]' >&2
  exit 2
fi
folder=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
snapshot=$1
shift

version=$("$folder/prepare-version.sh" "$@")
export SWIFTWING_VERSION=$version

running=$("$folder/compose.sh" ps --services --status running | grep -v '^postgres$' || true)
if [ -n "$running" ]; then
  echo "Swiftwing is running here. Restore only on an empty server. See docs/hosting.md" >&2
  exit 1
fi

"$folder/compose.sh" up --detach --wait --wait-timeout 180 postgres
"$folder/compose.sh" run --rm --no-deps backup restore "$snapshot"
unset SWIFTWING_VERSION
"$folder/deploy.sh" "$version"
