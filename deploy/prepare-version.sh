#!/usr/bin/env bash
set -euo pipefail

folder=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
images=(web api worker backup)

if [ $# -gt 0 ]; then
  version=$1
  SWIFTWING_VERSION=$version "$folder/compose.sh" pull --policy missing "${images[@]}" >&2
else
  version=$(date -u +%Y%m%d-%H%M%S)-$(git -C "$folder" rev-parse --short HEAD)
  SWIFTWING_VERSION=$version "$folder/compose.sh" build "${images[@]}" >&2
fi
echo "$version"
