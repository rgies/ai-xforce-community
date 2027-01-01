#!/usr/bin/env bash
# AI-XForce First-Run Installer: Nur eigener Docker-Service, keine fremden Stack-Änderungen.
set -Eeuo pipefail
umask 077

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

fail() { printf 'Fehler: %s\n' "$*" >&2; exit 1; }
say() { printf '%s\n' "$*"; }
answer=""
ask() {
  local question="$1" default="${2:-}"
  if [[ -n "$default" ]]; then
    printf '%s [%s]: ' "$question" "$default" >&2
  else
    printf '%s: ' "$question" >&2
  fi
  IFS= read -r answer || fail "Eingabe beendet."
  if [[ -z "$answer" ]]; then answer="$default"; fi
}
validate_docker_network() {
  local name="$1"
  [[ "$name" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]] || fail "Ungültiger Docker-Netzwerkname."
  if [[ "$dry_run" != "true" ]]; then
    docker network inspect "$name" >/dev/null 2>&1 || fail "Docker-Netzwerk existiert nicht: $name"
  fi
}
usage() {
  cat <<'HELP'
AI-XForce: Interaktive Kundeninstallation
Verwendung: bash ops/install.sh [--tag latest|v1.2.3|sha-abcdef0] [--dry-run]

--tag: Optional; ohne Angabe wird das neueste erfolgreich gebaute main-Image (latest) verwendet.
--dry-run: Konfiguration interaktiv simulieren, ohne Dateien, Docker oder DB zu ändern.

Voraussetzung: Die Installationsdateien (compose.yaml und Overrides)
sind im selben Verzeichnis wie dieses Skript verfügbar.
HELP
}
dry_run=false
requested_tag=""
while (( $# > 0 )); do
  case "$1" in
    --dry-run) dry_run=true; shift ;;
    --tag) (( $# >= 2 )) || fail "--tag erfordert einen Wert."; requested_tag="$2"; shift 2 ;;
    --help|-h) usage; exit 0 ;;
    *) fail "Unbekanntes Argument: $1" ;;
  esac
done

[[ -f compose.yaml && -f compose.shared-network.yaml && -f compose.proxy-network.yaml && -f compose.host-port.yaml ]] ||
  fail "Installationsdateien fehlen. Bitte vollständiges Installationspaket verwenden."
[[ ! -e .env ]] || fail "Eine .env existiert bereits. Bestehende Installation nicht überschreiben! Für Updates ops/deploy.sh verwenden."

if [[ "$dry_run" != "true" ]]; then
  command -v docker >/dev/null 2>&1 || fail "Docker ist nicht installiert."
  docker compose version >/dev/null 2>&1 || fail "Docker Compose V2 wird benötigt."
  docker info >/dev/null 2>&1 || fail "Keine Verbindung zum Docker-Daemon. Docker-Berechtigungen prüfen."
fi

say ""
say "=== AI-XForce – Installationsassistent ==="
say "Das Skript installiert ausschließlich den eigenen Portal-Service."
say "Bestehende n8n- und PostgreSQL-Container sowie Proxy-Konfigurationen bleiben unverändert."
say ""

ask "Öffentliche Portal-Adresse (https://...)" "https://portal.example.com"
public_url="$answer"
[[ "$public_url" =~ ^https://[a-zA-Z0-9.-]+(:[0-9]{1,5})?$ ]] ||
  fail "Bitte eine HTTPS-Domain ohne Pfad oder abschließenden Slash angeben."
[[ "$public_url" != "https://portal.example.com" ]] || fail "Beispiel-Domain bitte ersetzen."

ask "Eindeutiger Docker-Compose-Projektname" "ai-xforce-web"
project_name="$answer"
[[ "$project_name" =~ ^[a-z0-9][a-z0-9_-]{0,60}$ ]] || fail "Ungültiger Compose-Projektname."

# Standard: immer das aktuell veröffentlichte main-Image. Für Rollbacks --tag nutzen.
image_tag="${requested_tag:-latest}"
[[ "$image_tag" =~ ^(latest|v[0-9]+\.[0-9]+\.[0-9]+|sha-[0-9a-f]{7,40})$ ]] ||
  fail "Image-Tag muss latest, vX.Y.Z oder sha-<7-40 hex Zeichen> sein."

ask "OCI-Image" "ghcr.io/rgies/ai-xforce-community"
image_name="$answer"
[[ "$image_name" =~ ^[a-zA-Z0-9][a-zA-Z0-9./:_-]*$ ]] || fail "Ungültiger Image-Name."

say ""
say "PostgreSQL: Der bestehende Dienst wird später im Web-Assistenten verbunden."
say "Wenn PostgreSQL als Container läuft, benötigen wir sein Docker-Netzwerk."
if [[ "$dry_run" != "true" ]]; then
  say "Vorhandene Docker-Netzwerke:"
  docker network ls --format '  - {{.Name}}'
fi
ask "PostgreSQL über bestehendes Docker-Netzwerk erreichbar? (j/n)" "j"
db_network=""
case "$answer" in
  j|J|ja|Ja|JA)
    ask "Name des bestehenden PostgreSQL-Netzwerks" ""
    db_network="$answer"
    validate_docker_network "$db_network"
    ;;
  n|N|nein|Nein|NEIN) ;;
  *) fail "Bitte j oder n eingeben." ;;
esac

say ""
say "Reverse Proxy: Wir ändern weder Caddy noch nginx/Traefik automatisch."
say "  1) Reverse Proxy läuft in einem Docker-Netzwerk"
say "  2) Reverse Proxy läuft direkt auf dem Docker-Host (Loopback-Port)"
ask "Proxy-Anbindung (1/2)" "1"
proxy_network=""
host_port=""
case "$answer" in
  1)
    ask "Docker-Netzwerk des Reverse Proxys" "$db_network"
    proxy_network="$answer"
    [[ -n "$proxy_network" ]] || fail "Docker-Netzwerk des Proxys fehlt."
    validate_docker_network "$proxy_network"
    ;;
  2)
    ask "Lokaler HTTP-Port auf dem Host (nur 127.0.0.1)" "3180"
    host_port="$answer"
    [[ "$host_port" =~ ^[0-9]{4,5}$ ]] && (( 10#$host_port >= 1024 && 10#$host_port <= 65535 )) ||
      fail "Port muss zwischen 1024 und 65535 liegen."
    ;;
  *) fail "Bitte 1 oder 2 auswählen." ;;
esac

ask "Netzwerkalias für das Portal" "${project_name}"
network_alias="$answer"
[[ "$network_alias" =~ ^[a-z0-9][a-z0-9_.-]*$ ]] || fail "Ungültiger Netzwerkalias."

overrides=()
if [[ -n "$db_network" ]]; then overrides+=("compose.shared-network.yaml"); fi
if [[ -n "$proxy_network" && "$proxy_network" != "$db_network" ]]; then
  overrides+=("compose.proxy-network.yaml")
fi
if [[ -n "$host_port" ]]; then overrides+=("compose.host-port.yaml"); fi
overrides_value=""
if (( ${#overrides[@]} > 0 )); then
  overrides_value="$(IFS=:; printf '%s' "${overrides[*]}")"
fi

say ""
say "=== Vorgesehene Installation ==="
say "Domain:        $public_url"
say "Projekt:       $project_name"
say "Docker-Image:  $image_name:$image_tag"
say "DB-Netzwerk:   ${db_network:-extern/TCP (im Websetup angeben)}"
say "Proxy-Netz:    ${proxy_network:-Host oder nicht erforderlich}"
say "Proxy-Port:    ${host_port:-nur intern :3000}"
say "Alias:         $network_alias"
say "Compose:       compose.yaml ${overrides_value:-ohne Override}"
say "DB-Passwörter und Administrator-Daten werden ausschließlich im geschützten Websetup eingegeben."
say ""

if [[ "$dry_run" == "true" ]]; then
  say "DRY RUN: Keine Dateien erstellt, kein Container gestartet, keine DB geändert."
  exit 0
fi

# Existierende Volumes weisen auf eine bereits verwendete Installation hin.
if docker volume inspect "${project_name}_portal_config" >/dev/null 2>&1; then
  fail "Konfigurationsvolume existiert bereits: ${project_name}_portal_config. Nicht automatisch überschreiben."
fi

ask "Neuen Portal-Container jetzt installieren? (j/N)" "n"
case "$answer" in
  j|J|ja|Ja|JA) ;;
  *) say "Abgebrochen. Nichts geändert."; exit 0 ;;
esac

# Keine Kennwörter und kein Shell-Eval. Nur geprüfte Werte in lokale .env schreiben.
tmp_file="$(mktemp "./.env.install.XXXXXX")"
cleanup() { [[ -z "${tmp_file:-}" ]] || rm -f -- "$tmp_file"; }
trap cleanup EXIT
{
  printf 'IMAGE_TAG=%s\n' "$image_tag"
  printf 'PORTAL_IMAGE=%s\n' "$image_name"
  printf 'PORTAL_PROJECT_NAME=%s\n' "$project_name"
  printf 'PORTAL_NETWORK_ALIAS=%s\n' "$network_alias"
  printf 'BETTER_AUTH_URL=%s\n' "$public_url"
  printf 'PORTAL_COMPOSE_OVERRIDE=%s\n' "$overrides_value"
  [[ -z "$db_network" ]] || printf 'PORTAL_DOCKER_NETWORK=%s\n' "$db_network"
  [[ -z "$proxy_network" || "$proxy_network" == "$db_network" ]] ||
    printf 'PORTAL_PROXY_NETWORK=%s\n' "$proxy_network"
  [[ -z "$host_port" ]] || printf 'PORTAL_HOST_PORT=%s\n' "$host_port"
} > "$tmp_file"
chmod 600 "$tmp_file"

# Exklusiv anlegen: vorhandene Konfiguration selbst bei zeitgleichem Start nicht ersetzen.
ln "$tmp_file" .env || fail "Konnte .env nicht exklusiv anlegen."
rm -f "$tmp_file"
tmp_file=""

say ""
say "Lokale Konfiguration gespeichert (.env, Zugriffsmodus 600)."
say "Privates GHCR-Image? Bei fehlender Registry-Anmeldung jetzt mit"
say "  docker login ghcr.io -u <GitHub-Benutzer>"
say "anmelden (Token mit read:packages, nicht in Chat/Dateien kopieren)."
ask "Docker-Deployment starten? (j/N)" "n"
case "$answer" in
  j|J|ja|Ja|JA) ;;
  *) say "Deployment nicht gestartet. Später: bash ops/deploy.sh"; exit 0 ;;
esac

say "Starte ausschließlich den Portal-Compose-Service..."
bash ops/deploy.sh "$image_tag"

say ""
say "=== Nächste Schritte ==="
if [[ -n "$host_port" ]]; then
  say "Reverse Proxy auf 127.0.0.1:$host_port richten und HTTPS aktivieren."
else
  say "Reverse Proxy im Docker-Netzwerk auf $network_alias:3000 richten und HTTPS aktivieren."
fi
say "Caddy-Beispiel (nur als Vorschlag, nicht automatisch angewendet):"
if [[ -n "$host_port" ]]; then
  say "$public_url { reverse_proxy 127.0.0.1:$host_port }"
else
  say "$public_url { reverse_proxy $network_alias:3000 }"
fi
say "DNS auf den öffentlich erreichbaren Proxy-Server richten."
say "Im bestehenden PostgreSQL eine separate Rolle für das Schema ai_portal einrichten."
say "Danach: $public_url/setup"
say "Setup-Token nur lokal über die Portal-Logs ablesen:"
say "  docker compose --env-file .env -f compose.yaml logs portal"
say "Im Browser DB-Verbindung testen und den ersten Administrator anlegen."
say "Optional, für Updates aus dem Portal (root): python3 ops/update-service.py install"
