#!/usr/bin/env bash
set -euo pipefail

if [ $# -ne 1 ]; then
  echo 'Name the backup to restore: an ID from "restic snapshots", or "latest"' >&2
  exit 2
fi
snapshot=$1
folder=$(mktemp -d)
trap 'rm -rf "$folder"' EXIT

count_tables() {
  psql --no-psqlrc --tuples-only --no-align --dbname "$1" --command \
    "select count(*) from pg_tables where schemaname not in ('pg_catalog', 'information_schema')"
}

for database in temporal temporal_visibility swiftwing; do
  if [ "$(count_tables "$database")" != 0 ]; then
    echo "The database $database is not empty. Nothing was changed." >&2
    exit 1
  fi
done

restic restore "$snapshot" --no-lock --target "$folder"
for database in temporal temporal_visibility swiftwing; do
  pg_restore --exit-on-error --single-transaction --dbname "$database" \
    "$folder/tmp/databases/$database.dump"
done
vacuumdb --all --analyze-only --quiet
echo 'All databases are restored'
