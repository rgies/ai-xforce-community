#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
fail(){ echo "$*" >&2; exit 1; }
[[ $# == 2 || $# == 4 ]] || fail 'Usage: bash download-community.sh VERSION DEST [LOCAL_ZIP LOCAL_SHA256]'
version="$1"; dest="$2"
[[ "$version" == latest || "$version" =~ ^v[0-9]+\.[0-9]+\.[0-9]+([.-][A-Za-z0-9.-]+)?$ ]] || fail 'Invalid release version'
[[ ! -e "$dest" && ! -L "$dest" ]] || fail 'Destination must not exist'
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
if [[ $# == 4 ]]; then
  cp -- "$3" "$tmp/ai-xforce-installer.zip"
  cp -- "$4" "$tmp/ai-xforce-installer.zip.sha256"
else
  base=https://github.com/rgies/ai-xforce-community/releases
  if [[ "$version" == latest ]]; then base="$base/latest/download"; else base="$base/download/$version"; fi
  for file in ai-xforce-installer.zip ai-xforce-installer.zip.sha256; do
    curl --fail --show-error --silent --location --proto '=https' --proto-redir '=https' "$base/$file" -o "$tmp/$file"
  done
fi
cd "$tmp"
check(){ local file="$1" hash; hash=$(awk -v f="$file" 'NF==2 && $2==f && length($1)==64 && $1 !~ /[^a-fA-F0-9]/ {print $1}' "$file.sha256"); [[ "$hash" =~ ^[a-fA-F0-9]{64}$ ]] || fail "Invalid checksum: $file"; printf '%s  %s\n' "$hash" "$file" | sha256sum -c -; }
check ai-xforce-installer.zip
for file in ai-xforce-installer.tar.gz ai-xforce-installer.tar.gz.sha256; do unzip -p ai-xforce-installer.zip "$file" > "$file"; done
check ai-xforce-installer.tar.gz
mkdir unpack
tar -xzf ai-xforce-installer.tar.gz -C unpack --no-same-owner --no-same-permissions
actual=$(cat unpack/RELEASE_VERSION)
[[ "$actual" =~ ^v[0-9]+\.[0-9]+\.[0-9]+([.-][A-Za-z0-9.-]+)?$ ]] || fail 'Not a tagged release'
[[ "$version" == latest || "$version" == "$actual" ]] || fail 'Release mismatch'
cd - >/dev/null
mkdir -- "$dest"
cp -a "$tmp/unpack/." "$dest/"
printf 'Release %s verified and extracted to %s\n' "$actual" "$dest"
echo 'Next: cd into the installation directory and run bash ops/install-community.sh PROJECT HTTPS_URL N8N_PORT PORTAL_PORT --dry-run'
