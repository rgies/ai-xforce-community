#!/usr/bin/env bash
# Prepares a fresh Ubuntu/Debian server for AI-XForce installations:
# Docker Engine + Compose plugin (official apt repository), Caddy (official apt
# repository) with automatic HTTPS, and one Caddy site file per installation in
# /etc/caddy/xforce. Safe to run again.
set -Eeuo pipefail
[[ $EUID -eq 0 ]] || { echo "Bitte als root ausführen." >&2; exit 1; }
. /etc/os-release
[[ "$ID" == ubuntu || "$ID" == debian ]] || { echo "Nur Ubuntu/Debian werden unterstützt." >&2; exit 1; }

apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg openssl python3 git debian-keyring debian-archive-keyring apt-transport-https

if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$ID ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

if ! command -v caddy >/dev/null; then
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq
  apt-get install -y -qq caddy
fi

install -d -m 755 /etc/caddy/xforce /opt/xforce-instances
chmod 700 /opt/xforce-instances
if ! grep -q 'import /etc/caddy/xforce/\*.caddy' /etc/caddy/Caddyfile; then
  cp /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.bak.$(date +%s)"
  # Replace the default welcome site; keep any custom content otherwise.
  if grep -q 'root \* /usr/share/caddy' /etc/caddy/Caddyfile; then
    printf 'import /etc/caddy/xforce/*.caddy\n' > /etc/caddy/Caddyfile
  else
    printf '\nimport /etc/caddy/xforce/*.caddy\n' >> /etc/caddy/Caddyfile
  fi
fi
systemctl enable --now docker caddy
bash "$(dirname "$0")/caddy-http2-only.sh" || echo "Hinweis: HTTP/3 nicht abgeschaltet (siehe Meldung oben)."
systemctl reload caddy

if command -v ufw >/dev/null && ufw status | grep -q active; then
  ufw allow 22/tcp; ufw allow 80/tcp; ufw allow 443/tcp
fi

docker --version; docker compose version; caddy version
echo "Server bereit. Nächster Schritt: bash ops/workforce-instance.sh create <name> ..."
