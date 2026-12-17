#!/usr/bin/env bash
# Schaltet HTTP/3 (QUIC über UDP) in Caddy ab; Browser nutzen HTTP/2 bzw. HTTP/1.1 über TCP.
# Grund: Über manche Mobilfunkzugänge kommt UDP zum Server nicht zuverlässig durch; Chrome bleibt
# dann an der gestörten QUIC-Verbindung hängen, statt auf TCP zurückzufallen (Seiten laden nicht).
# Setzt die globale Option `servers { protocols h1 h2 }` an den Anfang der Caddyfile, prüft die
# Konfiguration und startet Caddy neu (wenige Sekunden Unterbrechung aller Seiten). Mehrfach ausführbar; bei Fehlern bleibt die alte Datei aktiv.
set -Eeuo pipefail
[[ $EUID -eq 0 ]] || { echo "Bitte als root ausführen." >&2; exit 1; }
CADDYFILE="${CADDYFILE:-/etc/caddy/Caddyfile}"
[[ -f "$CADDYFILE" ]] || { echo "$CADDYFILE fehlt." >&2; exit 1; }

if grep -Eq '^[[:space:]]*protocols[[:space:]]+h1[[:space:]]+h2[[:space:]]*$' "$CADDYFILE"; then
  echo "HTTP/3 ist bereits abgeschaltet ($CADDYFILE)."
  exit 0
fi
# Ein vorhandener globaler Block muss der erste Block sein; ein zweiter wäre ungültig.
if grep -Ev '^[[:space:]]*(#.*)?$' "$CADDYFILE" | head -1 | grep -Eq '^[[:space:]]*\{[[:space:]]*$'; then
  echo "$CADDYFILE hat bereits einen globalen Block. Bitte dort ergänzen und Caddy neu laden:" >&2
  printf '\tservers {\n\t\tprotocols h1 h2\n\t}\n' >&2
  exit 1
fi

backup="$CADDYFILE.bak.$(date +%s)"
cp "$CADDYFILE" "$backup"
{ printf '{\n\tservers {\n\t\tprotocols h1 h2\n\t}\n}\n\n'; cat "$backup"; } > "$CADDYFILE.new"
chmod --reference="$backup" "$CADDYFILE.new"
if ! caddy validate --config "$CADDYFILE.new" --adapter caddyfile >/dev/null 2>&1; then
  rm -f "$CADDYFILE.new" "$backup"
  echo "Konfiguration ungültig, nichts geändert (Prüfung: caddy validate --config $CADDYFILE)." >&2
  exit 1
fi
mv "$CADDYFILE.new" "$CADDYFILE"
# Neustart statt Neuladen: beim Neuladen bleibt der bisherige UDP-Listener (HTTP/3) offen.
if systemctl is-active --quiet caddy; then systemctl restart caddy; fi
echo "HTTP/3 abgeschaltet. Sicherung: $backup (Rückgängig: cp $backup $CADDYFILE && systemctl restart caddy)"
