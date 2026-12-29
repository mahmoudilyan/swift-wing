#!/usr/bin/env bash
set -euo pipefail

folder=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
version_file=$folder/.version
lock=$folder/.deploying
log=$folder/deploy.log
services=(backup worker api web)
output=

finish() {
  rmdir "$lock"
  exec >&- 2>&-
  wait "$output" || true
}

end_on_signal() {
  trap 'exit 130' INT
  trap 'exit 143' TERM
}

if ! mkdir "$lock" 2>/dev/null; then
  echo "Another deploy is running. If none is, remove $lock" >&2
  exit 1
fi
trap finish EXIT
end_on_signal
trap '' HUP
(umask 077 && : >"$log")
exec </dev/null > >(
  trap '' INT PIPE TERM
  exec tee "$log"
) 2>&1
output=$!

compose() {
  SWIFTWING_VERSION=$version "$folder/compose.sh" "$@"
}

wait_until_healthy() {
  local end healthy
  end=$(($(date +%s) + 120))
  while [ "$(date +%s)" -lt "$end" ]; do
    healthy=$(compose ps --all --format '{{.Health}}' "$@" | grep -cx healthy || true)
    if [ "$healthy" -eq $# ]; then
      return 0
    fi
    sleep 2
  done
  echo "Not healthy after 2 minutes. Look at: ./deploy/compose.sh ps $*"
  return 1
}

start() {
  compose up --detach --no-build --no-deps "$@" && wait_until_healthy "$@"
}

start_version() {
  trap 'exit 1' TERM
  local service
  for service in "${services[@]}"; do
    compose up --detach --no-build --no-deps "$service" || return 1
  done
  wait_until_healthy "${services[@]}"
}

start_away_from_terminal() {
  set -m
  start_version &
  job=$!
  set +m
}

start_foundation() {
  start postgres
  compose run --rm temporal-tools sh /scripts/update-schema.sh
  start temporal
  compose run --rm temporal-tools sh /scripts/create-namespace.sh
}

wait_for_backup() {
  echo 'Waiting up to 10 minutes for a running backup'
  compose exec -T backup flock --timeout 600 /tmp/databases.lock true ||
    echo 'The backup service does not run, or a backup takes longer. Going on.'
}

go_back() {
  trap '' INT TERM
  compose logs --tail 30 "${services[@]}" || true
  if [ -z "$previous" ] || [ "$previous" = "$version" ]; then
    echo "Version $version $1, and there is no other version to go back to."
    exit 1
  fi
  echo "Version $version $1. Going back to $previous. This can take some minutes."
  local failed=$version
  version=$previous
  services=(api web worker backup)
  start_away_from_terminal
  if wait "$job"; then
    echo "Version $previous runs again. Version $failed was not kept."
  else
    echo "Version $previous is not healthy either. Look at deploy/.env, Postgres and Temporal."
  fi
  exit 1
}

stop_version() {
  trap '' INT TERM
  echo 'Stopping, as soon as the current step is done'
  kill -TERM "$job" || true
  wait "$job" || true
  go_back 'was stopped before it was healthy'
}

start_proxy() {
  start caddy
  compose exec -T caddy caddy reload --config /etc/caddy/caddyfile --adapter caddyfile
}

remove_old_images() {
  local image repository tag
  for image in $(compose config --images "${services[@]}"); do
    repository=${image%:*}
    for tag in $(docker images --format '{{.Tag}}' "$repository"); do
      if [ "$tag" != "$version" ] && [ "$tag" != "$previous" ]; then
        docker rmi "$repository:$tag" || true
      fi
    done
  done
}

previous=$(cat "$version_file" 2>/dev/null || true)
version=$("$folder/prepare-version.sh" "$@")
start_foundation
if [ -n "$previous" ]; then
  wait_for_backup
fi

if ! compose run --rm migrate; then
  echo "The migration of version $version failed and changed nothing. Running version: ${previous:-none}"
  exit 1
fi

trap '' INT TERM
start_away_from_terminal
trap stop_version INT TERM
wait "$job" || go_back 'is not healthy'
trap '' INT TERM
echo "$version" >"$version_file"
end_on_signal
start_proxy
if [ "$previous" != "$version" ]; then
  remove_old_images
fi
echo "Version $version runs"
