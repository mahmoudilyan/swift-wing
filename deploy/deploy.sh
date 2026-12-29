#!/usr/bin/env bash
set -euo pipefail

folder=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
version_file=$folder/.version
lock=$folder/.deploying
services=(web api worker backup)

if ! mkdir "$lock" 2>/dev/null; then
  echo "Another deploy is running. If none is, remove $lock" >&2
  exit 1
fi
trap 'rmdir "$lock"' EXIT

compose() {
  SWIFTWING_VERSION=$version "$folder/compose.sh" "$@"
}

start_foundation() {
  compose up --detach --wait --wait-timeout 180 postgres
  compose run --rm temporal-tools sh /scripts/update-schema.sh
  compose up --detach --wait --wait-timeout 180 temporal
  compose run --rm temporal-tools sh /scripts/create-namespace.sh
}

start_version() {
  compose up --detach --no-build --no-deps --wait --wait-timeout 120 "${services[@]}"
}

go_back() {
  compose logs --tail 30 "${services[@]}" >&2 || true
  if [ -z "$previous" ] || [ "$previous" = "$version" ]; then
    echo "Version $version is not healthy, and there is no other version to go back to." >&2
    exit 1
  fi
  echo "Version $version is not healthy. Going back to $previous." >&2
  local failed=$version
  version=$previous
  if start_version; then
    echo "Version $previous runs again. Version $failed was not kept." >&2
  else
    echo "Version $previous is not healthy either. Look at deploy/.env, Postgres and Temporal." >&2
  fi
  exit 1
}

start_proxy() {
  compose up --detach --no-deps --wait --wait-timeout 60 caddy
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

if ! compose run --rm migrate; then
  echo "The migration of version $version failed and changed nothing. Running version: ${previous:-none}" >&2
  exit 1
fi

start_version || go_back
echo "$version" >"$version_file"
start_proxy
remove_old_images
echo "Version $version runs"
