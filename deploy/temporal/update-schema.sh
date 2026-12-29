#!/bin/sh
set -eu

log=$(mktemp)

run() {
  temporal-sql-tool --plugin postgres12 --endpoint postgres --port 5432 --user temporal \
    --database "$@" >"$log" 2>&1 || {
    cat "$log"
    exit 1
  }
}

update() {
  run "$1" setup-schema --version 0.0
  run "$1" update-schema --schema-dir "/etc/temporal/schema/postgresql/v12/$2/versioned"
  echo "The tables of $1 are up to date"
}

update temporal temporal
update temporal_visibility visibility
