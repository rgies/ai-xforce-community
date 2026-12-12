#!/usr/bin/env bash
# Entfernt alte Portal-Images nach einem erfolgreichen Deployment und warnt bei knappem Speicherplatz.
# Behalten werden das laufende Image und die neuesten weiteren Portal-Images (Rollback), insgesamt PORTAL_KEEP_IMAGES (Standard 3).
# Erkannt werden Portal-Images am OCI-Label org.opencontainers.image.source des laufenden Images, auch ohne Tag.
# Andere Images, Container und Volumes bleiben unberührt; ein Fehler hier bricht das Deployment nie ab.
# Usage: prune-portal-images.sh <container-id> [verzeichnis-für-speicherprüfung]
set -uo pipefail
container="${1:-}"
dir="${2:-.}"
keep="${PORTAL_KEEP_IMAGES:-3}"
[[ "$keep" =~ ^[1-9][0-9]?$ ]] || keep=3

if [[ -n "$container" ]]; then
  current="$(docker inspect --format '{{.Image}}' "$container" 2>/dev/null)"
  source="$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.source"}}' "$current" 2>/dev/null)"
  if [[ -z "$current" || -z "$source" || "$source" == "<no value>" ]]; then
    echo "Hinweis: Portal-Image nicht eindeutig erkannt; alte Images werden nicht aufgeräumt."
  else
    # Neueste zuerst; dasselbe Image mit mehreren Tags zählt einmal.
    mapfile -t images < <(docker image ls --no-trunc --filter "label=org.opencontainers.image.source=$source" --format '{{.ID}}' | awk '!seen[$0]++')
    kept=("$current")
    for id in "${images[@]}"; do
      [[ "$id" == "$current" ]] && continue
      if (( ${#kept[@]} < keep )); then kept+=("$id"); continue; fi
      # Ohne -f: von Containern genutzte Images bleiben stehen.
      docker image rm "$id" >/dev/null 2>&1 && echo "Altes Portal-Image entfernt: ${id#sha256:}" | cut -c1-48
    done
  fi
fi

usage="$(df -P "$dir" 2>/dev/null | awk 'NR==2{gsub("%","",$5);print $5}')"
if [[ "$usage" =~ ^[0-9]+$ ]] && (( usage >= 85 )); then
  echo "WARNUNG: Speicherplatz zu ${usage} % belegt. Bei 100 % fallen Datenbank, n8n und Portal aus. Bitte aufräumen (z. B. docker image prune, journalctl --vacuum-size)." >&2
fi
exit 0
