#!/usr/bin/env bash
set -euo pipefail

trap 'exit 0' TERM
touch /tmp/databases.stored

while true; do
  sleep "$((3600 - $(date +%s) % 3600))" &
  wait $!
  timeout 50m back-up || true
done
