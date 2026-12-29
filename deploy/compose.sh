#!/usr/bin/env bash
set -euo pipefail

folder=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
if [ -z "${SWIFTWING_VERSION:-}" ] && [ -f "$folder/.version" ]; then
  SWIFTWING_VERSION=$(<"$folder/.version")
fi
export SWIFTWING_VERSION
export COMPOSE_FILE=${COMPOSE_FILE:-$folder/compose.yaml}

exec docker compose "$@"
