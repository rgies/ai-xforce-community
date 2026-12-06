#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
source_root="$(cd "$(dirname "$0")/.." && pwd)"
cd "${XFORCE_INSTALL_DIR:?Set XFORCE_INSTALL_DIR to the existing installation}"
fail(){ echo "$*" >&2; exit 1; }
[[ $# == 3 ]] || fail 'Usage: bash ops/update-community.sh PROJECT bindings.json --check|--apply'
project="$1"; bindings="$2"; mode="$3"
[[ "$project" =~ ^xforce-[a-z0-9][a-z0-9-]{0,40}$ ]] || fail 'Invalid project'
[[ "$bindings" =~ ^[a-zA-Z0-9][a-zA-Z0-9_-]*\.json$ ]] || fail 'Use a local bindings JSON filename'
case "$mode" in --check|--apply) ;; *) fail 'Invalid mode';; esac
envfile="community-${project}.env"
[[ -f "$envfile" && ! -L "$envfile" ]] || fail 'Missing installation marker'
[[ "$(stat -c %a "$envfile")" == 600 ]] || fail 'Installation marker must have mode 600'
[[ "$(grep -x "XFORCE_PROJECT=$project" "$envfile")" == "XFORCE_PROJECT=$project" ]] || fail 'Project mismatch'
port="$(sed -n 's/^N8N_HOST_PORT=//p' "$envfile")"
[[ "$port" =~ ^[1-9][0-9]{3,4}$ ]] && ((port>=1024 && port<=65535)) || fail 'Invalid port'
container="$(docker ps -q --filter "label=com.docker.compose.project=$project" --filter 'label=com.docker.compose.service=n8n')"
[[ "$container" =~ ^[a-f0-9]+$ ]] || fail 'Exactly one running n8n container required'
actual="$(docker inspect --format '{{range (index .NetworkSettings.Ports "5678/tcp")}}{{.HostIp}}:{{.HostPort}}{{println}}{{end}}' "$container")"
[[ "$actual" == "127.0.0.1:$port" ]] || fail 'n8n loopback mapping mismatch'
docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$container" | grep -Fx 'DB_POSTGRESDB_USER=xforce_n8n' >/dev/null || fail 'Unexpected n8n database user'
docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$container" | grep -Fx 'DB_POSTGRESDB_DATABASE=n8n' >/dev/null || fail 'Unexpected n8n database'
portal="$(docker ps -q --filter "label=com.docker.compose.project=$project" --filter 'label=com.docker.compose.service=portal')"
[[ "$portal" =~ ^[a-f0-9]+$ ]] || fail 'Exactly one running community portal required'
image="$(docker inspect --format '{{.Image}}' "$portal")"
[[ "$image" =~ ^sha256:[a-f0-9]{64}$ ]] || fail 'Invalid local portal image'
secret_input(){
  local var="$1" label="$2"
  [[ -n "${!var:-}" ]] || {
    [[ -t 0 ]] || fail "Missing $label ($var)"
    read -rs -p "$label: " "$var"; echo
  }
  [[ -n "${!var:-}" ]] || fail "$label required"
  export "$var"
}
secret_input N8N_API_KEY 'AI-XForce Provisioning Key (existing instance)'
if [[ "$mode" == --apply ]]; then
  read -r -p "Update $project after backup? Type $project: " confirmation
  [[ "$confirmation" == "$project" ]] || fail 'Cancelled'
fi
export XFORCE_HOST_VERIFIED_PORT="$port"
docker run --rm --pull never --network host --read-only --cap-drop ALL \
  --security-opt no-new-privileges --user "$(id -u):$(id -g)" \
  --mount "type=bind,source=$PWD,target=/installation" \
  --mount "type=bind,source=$source_root,target=/release,readonly" \
  --workdir /installation -e XFORCE_HOST_VERIFIED_PORT -e N8N_API_KEY \
  --entrypoint node "$image" /release/ops/update-community.mjs "$project" "$bindings" "$mode"
