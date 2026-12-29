#!/usr/bin/env bash
set -euo pipefail

backup=

await_backup() {
  local status=0
  wait "$backup" || status=$?
  backup=
  if [ "$status" -eq 137 ]; then
    report-failure 'Ending a backup that was stuck' || echo 'The email about the failed backup was not sent' >&2
  fi
}

stop() {
  trap '' TERM
  if [ -n "$backup" ]; then
    kill -TERM "$backup" 2>/dev/null || true
    await_backup
  fi
  exit 0
}

trap stop TERM
touch /tmp/databases.stored

while true; do
  sleep "$((3600 - $(date +%s) % 3600))" &
  wait $!
  timeout --kill-after=90s 50m back-up &
  backup=$!
  await_backup
done
