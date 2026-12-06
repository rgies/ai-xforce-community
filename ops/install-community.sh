#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd "$(dirname "$0")/.."
fail(){ printf '%s\n' "$*" >&2; exit 1; }
[[ $# -ge 4 && $# -le 5 ]] || fail 'Usage: bash ops/install-community.sh PROJECT HTTPS_URL N8N_PORT PORTAL_PORT [--dry-run]'
project="$1"; url="$2"; np="$3"; pp="$4"; mode="${5:-}"
[[ "$project" =~ ^xforce-[a-z0-9][a-z0-9-]{0,40}$ ]] || fail 'Use a unique xforce- prefixed project name.'
[[ "$url" =~ ^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?$ ]] || fail 'HTTPS URL required.'
for p in "$np" "$pp"; do [[ "$p" =~ ^[0-9]{4,5}$ ]] && ((10#$p>=1024 && 10#$p<=65535)) || fail 'Invalid port'; done
[[ "$np" != "$pp" ]] || fail 'Ports must be different.'
[[ -z "$mode" || "$mode" == "--dry-run" ]] || fail 'Invalid option.'
release_tag=latest
if [[ -f RELEASE_VERSION ]]; then
  release_tag=$(cat RELEASE_VERSION)
  [[ "$release_tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+([.-][A-Za-z0-9.-]+)?$ ]] || fail "Invalid release version."
fi
envfile="community-${project}.env"
[[ ! -e "$envfile" && ! -e .env ]] || fail 'Existing configuration detected; use a fresh installation directory.'
printf 'Project: %s\nPortal: %s (127.0.0.1:%s)\nn8n: 127.0.0.1:%s\n' "$project" "$url" "$pp" "$np"
if [[ "$mode" == "--dry-run" ]]; then echo 'No files or containers changed.'; exit 0; fi
command -v openssl >/dev/null || fail 'openssl required'
docker compose version >/dev/null
docker info >/dev/null
for v in db_data n8n_data portal_config; do
  if docker volume inspect "${project}_$v" >/dev/null 2>&1; then fail "Existing volume: ${project}_$v"; fi
done
[[ -z "$(docker ps -aq --filter "label=com.docker.compose.project=$project")" ]] || fail 'Existing Compose project.'
printf 'Create isolated PostgreSQL, n8n and portal stack? [y/N] '; read -r confirm
[[ "$confirm" == y ]] || fail 'Cancelled.'
tmp=$(mktemp); trap 'rm -f "$tmp"' EXIT
{
 printf 'XFORCE_PROJECT=%s\nBETTER_AUTH_URL=%s\nN8N_HOST_PORT=%s\nPORTAL_HOST_PORT=%s\n' "$project" "$url" "$np" "$pp"
 printf 'IMAGE_TAG=%s\n' "${IMAGE_TAG:-$release_tag}"
 for k in BOOTSTRAP_DB_PASSWORD N8N_DB_PASSWORD PORTAL_DB_PASSWORD N8N_ENCRYPTION_KEY; do printf '%s=%s\n' "$k" "$(openssl rand -hex 32)"; done
} > "$tmp"
cp --no-clobber "$tmp" "$envfile"; cmp -s "$tmp" "$envfile" || fail 'Configuration conflict.'
docker compose --env-file "$envfile" -f compose.community.yaml config --quiet
docker compose --env-file "$envfile" -f compose.community.yaml up -d --wait
echo 'Infrastructure started. Create n8n owner through an SSH tunnel to loopback; configure portal via HTTPS reverse proxy.'
echo "Local credentials: $envfile (never share). Portal DB: postgres:5432/portal, user xforce_portal. n8n workflow DB: postgres:5432/n8n, user xforce_n8n."
echo 'Workflow import and activation are separate; this is not a complete functional installation.'
