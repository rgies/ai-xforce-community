#!/usr/bin/env bash
set -Eeuo pipefail

# Usage: ./deploy.sh [latest|vX.Y.Z|sha-<commit>] [--migrate]
# Ohne Versionsangabe wird stets das zuletzt veröffentlichte main-Image genutzt.
# Optional: PORTAL_COMPOSE_OVERRIDE=compose.proxy-network.yaml ./deploy.sh
TAG="${1:-latest}"
RUN_MIGRATION="${2:-}"
if [[ "$TAG" == "--migrate" ]]; then
  [[ -z "$RUN_MIGRATION" ]] || { echo "Fehler: --migrate nur einmal angeben." >&2; exit 2; }
  RUN_MIGRATION="--migrate"
  TAG="latest"
fi
if [[ ! "$TAG" =~ ^(latest|v[0-9]+\.[0-9]+\.[0-9]+|sha-[0-9a-f]{7,40})$ ]]; then
  echo "Fehler: Version als latest, vX.Y.Z oder sha-<commit> angeben." >&2; exit 2
fi
if [[ -n "$RUN_MIGRATION" && "$RUN_MIGRATION" != "--migrate" ]]; then
  echo "Nur --migrate als zweites Argument erlaubt." >&2; exit 2
fi
cd "$(dirname "$0")/.."
[[ -f .env ]] || { echo "Fehler: .env fehlt." >&2; exit 2; }
export IMAGE_TAG="$TAG"
# Nach einem interaktiven Installationslauf sind Overrides in .env gespeichert.
# Niemals .env als Shell-Skript ausführen (keine source/eval).
if [[ -z "${PORTAL_COMPOSE_OVERRIDE:-}" ]]; then
  PORTAL_COMPOSE_OVERRIDE="$(sed -n 's/^PORTAL_COMPOSE_OVERRIDE=//p' .env | tail -n 1)"
fi
compose=(docker compose --env-file .env -f compose.yaml)
if [[ -n "${PORTAL_COMPOSE_OVERRIDE:-}" ]]; then
  # Mehrere optionale Override-Dateien sind durch ":" getrennt.
  IFS=':' read -r -a extra_compose_files <<< "$PORTAL_COMPOSE_OVERRIDE"
  for extra_file in "${extra_compose_files[@]}"; do
    [[ -n "$extra_file" && -f "$extra_file" ]] || {
      echo "Fehler: Compose-Override fehlt: $extra_file" >&2; exit 2;
    }
    compose+=(-f "$extra_file")
  done
fi
"${compose[@]}" config --quiet
"${compose[@]}" pull portal
if [[ "$RUN_MIGRATION" == "--migrate" ]]; then
  echo "Datenbankmigration wird separat im temporären Container ausgeführt."
  "${compose[@]}" run --rm --no-deps portal npm run migrate
fi
"${compose[@]}" up -d --no-deps --wait portal
"${compose[@]}" ps
# Alte Portal-Images aufräumen (Rollback-Reserve bleibt) und bei knappem Speicher warnen; bricht nie ab.
bash ops/prune-portal-images.sh "$("${compose[@]}" ps -q portal 2>/dev/null | head -n 1)" . || true
printf 'Deployment fertig: %s\n' "$TAG"
