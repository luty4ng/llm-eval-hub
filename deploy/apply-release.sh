#!/usr/bin/env bash
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 077

if [[ $# -ne 1 || ! "$1" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo 'Usage: llm-eval-hub-deploy vX.Y.Z' >&2
    exit 2
fi

tag="$1"
repo=luty4ng/llm-eval-hub
asset=llm-eval-hub-linux-amd64.tar.gz
release_image="llm-eval-hub:$tag"
github_api="https://api.github.com/repos/$repo"

exec 9>/run/lock/llm-eval-hub-deploy.lock
flock -w 120 9

release="$(curl -q -fsS --retry 3 --max-time 15 "$github_api/releases/latest")"
if ! jq -e --arg tag "$tag" '.tag_name == $tag and (.draft | not) and (.prerelease | not)' \
    >/dev/null <<<"$release"; then
    echo "$tag is no longer the latest published release." >&2
    exit 1
fi

digest="$(jq -er --arg asset "$asset" \
    '.assets[] | select(.name == $asset and .state == "uploaded") | .digest' <<<"$release")"
revision="$(curl -q -fsS --retry 3 --max-time 15 "$github_api/commits/refs%2Ftags%2F$tag" | jq -er .sha)"
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ && "$revision" =~ ^[0-9a-f]{40}$ ]]

cd /srv/llm-eval-hub
[[ -f .env && ! -L .env && -f compose.server.yaml && ! -L compose.server.yaml ]]

compose() {
    docker compose --project-directory /srv/llm-eval-hub -f compose.server.yaml --env-file .env "$@"
}

check_health() {
    curl -q -fsS --max-time 8 http://127.0.0.1:48400/api/health \
        | jq -e --arg version "$tag" --arg revision "$revision" \
            '.status == "ok" and .version == $version and .revision == $revision'
}

if check_health >/dev/null 2>&1 && [[ "$(compose config --images)" == "$release_image" ]]; then
    echo "Luty Server is already running $tag ($revision)."
    exit 0
fi

previous_container="$(compose ps --all --quiet app)"
previous_image="$(docker inspect --format '{{.Image}}' "$previous_container")"
previous_ref="$(docker inspect --format '{{.Config.Image}}' "$previous_container")"
archive="$(mktemp)"
env_tmp=''
trap 'rm -f -- "$archive"; if [[ -n "$env_tmp" ]]; then rm -f -- "$env_tmp"; fi' EXIT
env_tmp="$(mktemp .env.next.XXXXXXXX)"

check_digest() {
    printf '%s  %s\n' "${digest#sha256:}" "$1" | sha256sum --check --status
}

cached_archive="/var/cache/llm-eval-hub/releases/$tag/$asset"
if [[ -f "$cached_archive" ]] && check_digest "$cached_archive"; then
    docker load --input "$cached_archive"
else
    curl -q -fsSL --proto '=https' --proto-redir '=https' --retry 3 --retry-max-time 2700 \
        --connect-timeout 15 --max-time 2700 --output "$archive" \
        "https://github.com/$repo/releases/download/$tag/$asset"
    check_digest "$archive"
    docker load --input "$archive"
fi
image_revision="$(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$release_image")"
test "$image_revision" = "$revision"

awk '!/^[[:space:]]*(export[[:space:]]+)?LLM_EVAL_HUB_IMAGE[[:space:]]*=/' .env > "$env_tmp"
printf 'LLM_EVAL_HUB_IMAGE=%s\n' "$release_image" >> "$env_tmp"
chown --reference=.env "$env_tmp"
chmod --reference=.env "$env_tmp"

if LLM_EVAL_HUB_IMAGE="$release_image" compose up --detach --no-deps --pull never --wait --wait-timeout 100 app \
    && check_health \
    && mv -T -- "$env_tmp" .env; then
    echo "Luty Server is running $tag ($revision)."
else
    echo 'Deployment failed. Restoring the previous image.' >&2
    docker tag "$previous_image" "$previous_ref"
    LLM_EVAL_HUB_IMAGE="$previous_ref" compose up --detach --no-deps --pull never --wait --wait-timeout 100 app
    exit 1
fi
