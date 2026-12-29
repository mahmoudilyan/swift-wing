#!/usr/bin/env bash
set -euo pipefail

folder=/tmp/databases
step='Waiting for another backup to end'
owns_folder=false

finish() {
  local status=$?
  trap '' HUP INT TERM
  if [ "$owns_folder" = true ]; then
    rm -rf "$folder"
  fi
  if [ "$status" -ne 0 ]; then
    echo "The backup failed. Step: $step" >&2
    report-failure "$step" || echo 'The email about the failed backup was not sent' >&2
  fi
  exit "$status"
}

prepare_repository() {
  local status=0
  restic cat config >/dev/null || status=$?
  if [ "$status" -eq 10 ]; then
    restic init
  elif [ "$status" -ne 0 ]; then
    return "$status"
  fi
  restic unlock
}

exec 9>"${folder}.lock"
trap finish EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
flock --timeout 600 9
owns_folder=true

step='Reading the databases'
rm -rf "$folder"
mkdir -p "$folder"
for database in temporal temporal_visibility swiftwing; do
  pg_dump --format=custom --compress=0 --file="$folder/$database.dump" "$database"
done

step='Opening the backup storage'
prepare_repository

step='Storing the backup'
restic backup --host swiftwing --retry-lock 5m "$folder"
touch "${folder}.stored"

step='Removing old backups'
restic forget --group-by host --keep-hourly 24 --keep-daily 30 --prune --retry-lock 5m
echo 'The backup is stored'
