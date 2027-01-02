#!/usr/bin/env bash
# Creates and updates complete AI-XForce installations (PostgreSQL, n8n, portal)
# on one server. Each installation is its own Compose project with its own data.
#
#   bash ops/workforce-instance.sh create <name> --portal-domain <d> --n8n-domain <d> \
#        --admin-email <mail> --company "<Firma>" [--description "<Text>"] [--image-tag <tag>]
#   bash ops/workforce-instance.sh update <name>       # workflows/templates again (idempotent)
#   bash ops/workforce-instance.sh n8n-update <name> [2.x.y]  # n8n itself: backup, newest 2.x, check; never version 3
#   bash ops/workforce-instance.sh openai-key <name>   # reads the key from stdin, never from argv
#   bash ops/workforce-instance.sh openai-admin-key <name>  # optional admin key for billing costs (stdin)
#   bash ops/workforce-instance.sh smtp <name>         # SMTP access for agent e-mail (password hidden); sender goes to table Email Settings
#   bash ops/workforce-instance.sh status <name>
#   bash ops/workforce-instance.sh check <name>        # smoke test (no LLM calls)
#   bash ops/workforce-instance.sh errors <name> [n]   # last failed executions (workflow, node, message)
#   bash ops/workforce-instance.sh reset <name>        # back to a fresh install; keeps OpenAI keys, domains, login
#
# Instance data (secrets, state) lives in $XFORCE_HOME/<name> (default /opt/xforce-instances).
set -Eeuo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
XFORCE_HOME="${XFORCE_HOME:-/opt/xforce-instances}"
N8N_IMAGE="${N8N_IMAGE:-n8nio/n8n:2.49.9}"
export -n N8N_IMAGE # an exported value would override the version in the instance's .env (Compose precedence)
CADDY_SITES="${CADDY_SITES:-/etc/caddy/xforce}"

die() { echo "FEHLER: $*" >&2; exit 1; }
log() { echo "==> $*"; }
rand() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c "${1:-32}"; }
json_get() { python3 -c "import json,sys;d=json.load(open(sys.argv[1]));print(eval('d'+sys.argv[2]))" "$1" "$2"; }

cmd="${1:-}"; name="${2:-}"; shift 2 || true
[[ "$cmd" =~ ^(create|update|n8n-update|openai-key|openai-admin-key|smtp|status|check|errors|reset)$ ]] || die "Befehl: create|update|n8n-update|openai-key|openai-admin-key|smtp|status|check|errors|reset <name> ..."
[[ "$name" =~ ^[a-z][a-z0-9-]{1,30}$ ]] || die "Name: Kleinbuchstaben, Ziffern, Bindestrich (2-31 Zeichen)."
DIR="$XFORCE_HOME/$name"
compose() { docker compose --project-directory "$REPO" -f "$REPO/compose.workforce.yaml" --env-file "$DIR/.env" "$@"; }

free_port() { # first free port from $1 not used by another instance
  local p=$1
  while ss -ltn "( sport = :$p )" | grep -q ":$p" || grep -qs "=$p\$" "$XFORCE_HOME"/*/.env; do p=$((p+1)); done
  echo "$p"
}

wait_http() { # url, seconds
  for _ in $(seq 1 "$2"); do curl -fsS -o /dev/null "$1" 2>/dev/null && return 0; sleep 2; done
  return 1
}

create() {
  local portal_domain="" n8n_domain="" admin_email="" company="" description="" image_tag="latest"
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --portal-domain) portal_domain="$2"; shift 2;;
      --n8n-domain) n8n_domain="$2"; shift 2;;
      --admin-email) admin_email="$2"; shift 2;;
      --company) company="$2"; shift 2;;
      --description) description="$2"; shift 2;;
      --image-tag) image_tag="$2"; shift 2;;
      *) die "Unbekannte Option $1";;
    esac
  done
  local n8n_port portal_port admin_pw hash
  if [[ -f "$DIR/.env" && -f "$DIR/zugang.txt" && -f "$DIR/instance.json" ]]; then
    log "Setze unvollständige Installation $name fort"
    finish
    return
  fi
  [[ -n "$portal_domain" && -n "$n8n_domain" && -n "$admin_email" && -n "$company" ]] || die "--portal-domain, --n8n-domain, --admin-email und --company sind erforderlich."
  [[ -e "$DIR/.env" ]] && die "$DIR ist unvollständig angelegt. Bitte prüfen oder entfernen."
  install -d -m 700 "$DIR"

  n8n_port=$(free_port 5700); portal_port=$(free_port 3100)
  admin_pw="$(rand 20)"
  log "Erzeuge Passwort-Hash für den n8n-Owner"
  hash=$(docker run --rm --entrypoint sh -e PW="$admin_pw" "$N8N_IMAGE" -c \
    'cd /usr/local/lib/node_modules/n8n && node -e "process.stdout.write(require(\"bcryptjs\").hashSync(process.env.PW,10))"')
  [[ "$hash" == \$2* ]] || die "Passwort-Hash konnte nicht erzeugt werden."

  umask 077
  cat > "$DIR/.env" <<EOF
XFORCE_PROJECT=xforce-$name
PORTAL_DOMAIN=$portal_domain
N8N_DOMAIN=$n8n_domain
N8N_HOST_PORT=$n8n_port
PORTAL_HOST_PORT=$portal_port
IMAGE_TAG=$image_tag
N8N_IMAGE=$N8N_IMAGE
BOOTSTRAP_DB_PASSWORD=$(rand 32)
N8N_DB_PASSWORD=$(rand 32)
PORTAL_DB_PASSWORD=$(rand 32)
N8N_ENCRYPTION_KEY=$(rand 40)
N8N_OWNER_EMAIL=$admin_email
N8N_OWNER_PASSWORD_HASH='$hash'
EOF
  printf 'Portal: https://%s\nn8n:    https://%s\nE-Mail: %s\nPasswort (Portal und n8n): %s\n' \
    "$portal_domain" "$n8n_domain" "$admin_email" "$admin_pw" > "$DIR/zugang.txt"
  python3 - "$DIR/instance.json" "$n8n_port" "$n8n_domain" "$company" "$description" "$admin_email" <<'PY'
import json,sys
p,port,dom,company,desc,email=sys.argv[1:]
json.dump({"n8nApiUrl":f"http://127.0.0.1:{port}","n8nApiKey":"","publicN8nUrl":f"https://{dom}",
 "internalN8nUrl":"http://n8n:5678","companyName":company,"companyDescription":desc,"ownerEmail":email,
 "openAiApiKey":"not-configured","postgres":{"host":"postgres","port":5432,"database":"n8n","user":"xforce_n8n","password":""}},
 open(p,"w"),indent=2,ensure_ascii=False)
PY
  python3 - "$DIR/instance.json" "$DIR/.env" <<'PY'
import json,sys
inst=json.load(open(sys.argv[1])); env=dict(l.split("=",1) for l in open(sys.argv[2]).read().splitlines() if "=" in l)
inst["postgres"]["password"]=env["N8N_DB_PASSWORD"]; json.dump(inst,open(sys.argv[1],"w"),indent=2,ensure_ascii=False)
PY
  chmod 600 "$DIR"/*
  finish
}

envval() { grep "^$1=" "$DIR/.env" | cut -d= -f2-; }

brand_label() { # company name as login label (PORTAL_BRAND_LABEL) unless already set; single-quoted = no interpolation
  grep -q '^PORTAL_BRAND_LABEL=' "$DIR/.env" && return
  local c; c=$(json_get "$DIR/instance.json" "['companyName']" | tr -d '\000-\037')
  [[ -n "$c" ]] || return 0
  printf "PORTAL_BRAND_LABEL='%s'\n" "${c//\'/’}" >> "$DIR/.env"
}

openai_hint() {
  [[ -n "${OPENAI_KEY_RESTORE:-}" ]] && return
  log "OpenAI-Key setzen oder ändern:"
  echo "  bash $REPO/ops/workforce-instance.sh openai-key $name"
  echo "  (oder in n8n unter Credentials „AI-XForce OpenAI“ den API Key eintragen)"
}

finish() {
  local n8n_port portal_port portal_domain n8n_domain admin_email admin_pw
  n8n_port=$(envval N8N_HOST_PORT); portal_port=$(envval PORTAL_HOST_PORT)
  portal_domain=$(envval PORTAL_DOMAIN); n8n_domain=$(envval N8N_DOMAIN); admin_email=$(envval N8N_OWNER_EMAIL)
  admin_pw=$(sed -n 's/^Passwort (Portal und n8n): //p' "$DIR/zugang.txt")
  [[ -n "$admin_pw" ]] || die "Passwort in $DIR/zugang.txt nicht gefunden."

  brand_label
  log "Starte Container ($name)"
  compose up -d
  wait_http "http://127.0.0.1:$n8n_port/healthz/readiness" 120 || die "n8n startet nicht (compose logs n8n)."
  wait_http "http://127.0.0.1:$portal_port/api/health" 120 || die "Portal startet nicht (compose logs portal)."

  if [[ -z "$(json_get "$DIR/instance.json" "['n8nApiKey']")" ]]; then
  log "Lege n8n-API-Key an"
  local jar; jar=$(mktemp); trap 'rm -f "${jar:-}"; trap - RETURN' RETURN
  curl -fsS -c "$jar" -H 'Content-Type: application/json' \
    -d "$(python3 -c 'import json,sys;print(json.dumps({"emailOrLdapLoginId":sys.argv[1],"password":sys.argv[2]}))' "$admin_email" "$admin_pw")" \
    "http://127.0.0.1:$n8n_port/rest/login" >/dev/null || die "n8n-Login fehlgeschlagen."
  local scopes key
  scopes=$(curl -fsS -b "$jar" "http://127.0.0.1:$n8n_port/rest/api-keys/scopes" | python3 -c 'import json,sys;print(json.dumps(json.load(sys.stdin)["data"]))')
  key=$(curl -fsS -b "$jar" -H 'Content-Type: application/json' \
    -d "{\"label\":\"xforce-installer\",\"scopes\":$scopes,\"expiresAt\":null}" \
    "http://127.0.0.1:$n8n_port/rest/api-keys" | python3 -c 'import json,sys;print(json.load(sys.stdin)["data"]["rawApiKey"])')
  python3 - "$DIR/instance.json" "$key" <<'PY'
import json,sys
d=json.load(open(sys.argv[1])); d["n8nApiKey"]=sys.argv[2]; json.dump(d,open(sys.argv[1],"w"),indent=2,ensure_ascii=False)
PY
  fi

  run_installer

  if [[ "$(compose exec -T portal node -e "const f=require('fs'),p='/app/data/portal-config.json';process.stdout.write(f.existsSync(p)&&JSON.parse(f.readFileSync(p,'utf8')).stage==='complete'?'yes':'no')")" == yes ]]; then
    log "Portal ist bereits eingerichtet"
  else
  log "Richte Portal ein"
  curl -sS -o /dev/null "http://127.0.0.1:$portal_port/api/setup/status" || true
  local token
  token=$(compose exec -T portal node -e "const f=require('fs'),p='/app/data/setup-token';process.stdout.write(f.existsSync(p)?f.readFileSync(p,'utf8').trim():'')")
  if [[ -z "$token" ]]; then
    curl -sS -o /dev/null -X POST -H "Origin: https://$portal_domain" -H 'Content-Type: application/json' -d '{"token":"x"}' "http://127.0.0.1:$portal_port/api/setup/complete" || true
    token=$(compose exec -T portal node -e "process.stdout.write(require('fs').readFileSync('/app/data/setup-token','utf8').trim())")
  fi
  local body
  body=$(python3 - "$token" "$DIR/.env" "$admin_email" "$admin_pw" <<'PY'
import json,sys
token,envp,email,pw=sys.argv[1:]
env=dict(l.split("=",1) for l in open(envp).read().splitlines() if "=" in l)
print(json.dumps({"token":token,"database":{"host":"postgres","port":5432,"database":"portal","username":"xforce_portal","password":env["PORTAL_DB_PASSWORD"],"ssl":False},
 "administrator":{"name":"Administrator","email":email,"password":pw}}))
PY
)
  local code
  code=$(curl -sS -o "$DIR/setup-response.json" -w '%{http_code}' -X POST -H "Origin: https://$portal_domain" -H 'Content-Type: application/json' \
    --data-binary @- "http://127.0.0.1:$portal_port/api/setup/complete" <<<"$body")
  [[ "$code" == 201 ]] || die "Portal-Einrichtung fehlgeschlagen (HTTP $code): $(cat "$DIR/setup-response.json")"
  rm -f "$DIR/setup-response.json"
  fi
  connect_portal

  write_caddy "$portal_domain" "$portal_port" "$n8n_domain" "$n8n_port"
  update_service
  log "Fertig: $name"
  cat "$DIR/zugang.txt"
  openai_hint
}

update_service() { # updates from the portal (System Setup › Update); optional, never fails the installation
  command -v systemctl >/dev/null && [[ -d /run/systemd/system ]] || return 0
  python3 "$REPO/ops/update-service.py" install "$name" --auto || log "Update-Dienst nicht eingerichtet; Updates laufen weiter im Terminal"
}

run_installer() {
  log "Installiere AI-XForce-Workflows"
  docker run --rm --user 0:0 --network host -v "$REPO:/xforce:ro" -v "$DIR:/inst" --entrypoint node "$N8N_IMAGE" \
    /xforce/ops/n8n-install.mjs /inst/instance.json --state /inst/instance.state.json
}

connect_portal() {
  log "Verbinde Portal mit n8n"
  local token n8n_domain
  token=$(json_get "$DIR/instance.state.json" "['secrets']['portalToken']")
  n8n_domain=$(grep '^N8N_DOMAIN=' "$DIR/.env" | cut -d= -f2)
  compose exec -T -e TOKEN="$token" -e MAIN="https://$n8n_domain" portal node -e "
const fs=require('fs');const p='/app/data/workforce-config.json';
fs.writeFileSync(p+'.tmp',JSON.stringify({version:2,directoryUrl:'http://n8n:5678/webhook/ai-xforce/directory',n8nMainUrl:process.env.MAIN,headerToken:process.env.TOKEN,updatedAt:new Date().toISOString()},null,2)+'\n',{mode:0o600});
fs.renameSync(p+'.tmp',p);"
}

write_caddy() {
  [[ -d "$CADDY_SITES" ]] || { log "Caddy-Verzeichnis $CADDY_SITES fehlt; Proxy-Ziele: $1 -> 127.0.0.1:$2, $3 -> 127.0.0.1:$4"; return; }
  # Copied next to the site files: user caddy cannot read every clone location (e.g. below /root).
  install -m 644 "$REPO/ops/maintenance.html" "$CADDY_SITES/maintenance.html"
  cat > "$CADDY_SITES/$name.caddy" <<EOF
$1 {
	reverse_proxy 127.0.0.1:$2
	# Portal down (e.g. restart during an update): page views get the maintenance page, API calls keep the plain 502.
	handle_errors {
		@down {
			expression {err.status_code} == 502
			method GET HEAD
			header Accept *text/html*
		}
		handle @down {
			root * $CADDY_SITES
			rewrite * /maintenance.html
			header Cache-Control no-store
			header Retry-After 5
			file_server {
				status 503
			}
		}
	}
}
$3 {
	# Prometheus metrics stay internal (portal reads them via the Docker network).
	respond /metrics* 404
	reverse_proxy 127.0.0.1:$4
}
EOF
  chmod 644 "$CADDY_SITES/$name.caddy" # create runs with umask 077; Caddy reads as user caddy
  systemctl reload caddy && log "Caddy: $1, $3"
}

set_openai_key() { # key as $1; sets the installer's OpenAI credential via the n8n API
  [[ "$1" =~ ^sk-[A-Za-z0-9_-]{20,}$ ]] || die "Das sieht nicht nach einem OpenAI-Key aus."
  local port api cred
  port=$(envval N8N_HOST_PORT)
  api=$(json_get "$DIR/instance.json" "['n8nApiKey']"); cred=$(json_get "$DIR/instance.state.json" "['credentials']['OpenAI']")
  curl -fsS -o /dev/null -X PATCH -H "X-N8N-API-KEY: $api" -H 'Content-Type: application/json' \
    --data-binary @- "http://127.0.0.1:$port/api/v1/credentials/$cred" <<<"$(KEY="$1" python3 -c 'import json,os;print(json.dumps({"data":{"apiKey":os.environ["KEY"]}}))')" \
    || die "Key konnte nicht gesetzt werden."
  python3 - "$DIR/instance.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1])); d["openAiKeyConfigured"]=True; json.dump(d,open(sys.argv[1],"w"),indent=2,ensure_ascii=False)
PY
}

set_openai_admin_key() { # admin key as $1; checked against the OpenAI Costs API, then set as header credential
  [[ "$1" =~ ^sk-admin-[A-Za-z0-9_-]{20,}$ ]] || die "Das sieht nicht nach einem OpenAI-Admin-Key aus (sk-admin-…). Normale API-Keys reichen für die Kosten nicht."
  local code port api cred
  # Key via stdin header, never in argv
  code=$(printf 'Authorization: Bearer %s\n' "$1" | curl -sS -o /dev/null -w '%{http_code}' -H @- \
    "https://api.openai.com/v1/organization/costs?start_time=$(( $(date +%s) - 86400 ))&limit=1" || true)
  case "$code" in
    200) ;;
    401|403) die "OpenAI lehnt den Key für die Kosten-API ab (HTTP $code). Admin-Key (Read only) der richtigen Organisation verwenden.";;
    *) log "Hinweis: Key nicht prüfbar (OpenAI HTTP ${code:-keine Antwort}); wird trotzdem gesetzt.";;
  esac
  port=$(envval N8N_HOST_PORT)
  api=$(json_get "$DIR/instance.json" "['n8nApiKey']"); cred=$(json_get "$DIR/instance.state.json" "['credentials']['OpenAI Admin']")
  curl -fsS -o /dev/null -X PATCH -H "X-N8N-API-KEY: $api" -H 'Content-Type: application/json' \
    --data-binary @- "http://127.0.0.1:$port/api/v1/credentials/$cred" <<<"$(KEY="$1" python3 -c 'import json,os;print(json.dumps({"data":{"name":"Authorization","value":"Bearer "+os.environ["KEY"]}}))')" \
    || die "Admin-Key konnte nicht gesetzt werden."
  python3 - "$DIR/instance.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1])); d["openAiAdminKeyConfigured"]=True; json.dump(d,open(sys.argv[1],"w"),indent=2,ensure_ascii=False)
PY
}

read_credential() { # $1 credential key, $2 data field; decrypted from the running n8n; stdout only, the temp file stays in the container
  local cred; cred=$(json_get "$DIR/instance.state.json" "['credentials']['$1']" 2>/dev/null) || return 1
  compose exec -T n8n sh -c 'f=$(mktemp) && n8n export:credentials --id="$1" --decrypted --output="$f" >/dev/null 2>&1 && cat "$f"; r=$?; rm -f "$f"; exit $r' _ "$cred" \
    | python3 -c 'import json,sys;d=json.load(sys.stdin);d=d[0] if isinstance(d,list) else d;print(d["data"][sys.argv[1]])' "$2" 2>/dev/null
}
read_openai_key() { read_credential OpenAI apiKey; }
read_openai_admin_key() { local v; v=$(read_credential "OpenAI Admin" value) || return 1; echo "${v#Bearer }"; }

reset_instance_json() { # back to the fields create() writes; the n8n API key is created again by finish()
  python3 - "$DIR/instance.json" <<'PY'
import json,sys
keep=["n8nApiUrl","publicN8nUrl","internalN8nUrl","companyName","companyDescription","ownerEmail","openAiApiKey","postgres"]
d=json.load(open(sys.argv[1])); dropped=[k for k in d if k not in keep and k!="n8nApiKey"]
n={k:d[k] for k in keep if k in d}; n["n8nApiKey"]=""
json.dump(n,open(sys.argv[1],"w"),indent=2,ensure_ascii=False)
if dropped: print("  zurückgesetzt in instance.json:", ", ".join(dropped))
PY
}

reset() { # fresh install with the same .env (domains, ports, DB secrets) and zugang.txt (login); OpenAI keys carried over
  [[ -f "$DIR/.env" && -f "$DIR/zugang.txt" && -f "$DIR/instance.json" ]] || die "$name existiert nicht oder ist unvollständig."
  echo "ACHTUNG: $name wird auf den Zustand einer Neuinstallation zurückgesetzt."
  echo "  Gelöscht: n8n (Workflows, Credentials, Ausführungen, Tabellen), Datenbank (Company Brain, Wissen),"
  echo "            Portal (Benutzer, Chats, Einstellungen), SMTP-Zugang."
  echo "  Erhalten: OpenAI-Key und Admin-Key, Domains, Firma sowie Admin-E-Mail und Passwort (Portal und n8n)."
  local answer key="" admin_key=""
  read -r -p "Zum Bestätigen den Namen der Installation eingeben: " answer
  [[ "$answer" == "$name" ]] || die "Abgebrochen, nichts geändert."

  if [[ "$(json_get "$DIR/instance.json" ".get('openAiKeyConfigured',False)")" == True ]]; then
    log "Sichere OpenAI-Key (nur im Arbeitsspeicher)"
    if ! key=$(read_openai_key) || [[ "$key" != sk-* ]]; then
      key=""
      read -r -p "OpenAI-Key nicht lesbar (läuft n8n?). Ohne Key zurücksetzen? (ja/nein): " answer
      [[ "$answer" == ja ]] || die "Abgebrochen, nichts geändert."
    fi
  fi
  if [[ "$(json_get "$DIR/instance.json" ".get('openAiAdminKeyConfigured',False)")" == True ]]; then
    log "Sichere OpenAI-Admin-Key (nur im Arbeitsspeicher)"
    if ! admin_key=$(read_openai_admin_key) || [[ "$admin_key" != sk-admin-* ]]; then
      admin_key=""
      read -r -p "Admin-Key nicht lesbar (läuft n8n?). Ohne Admin-Key zurücksetzen? (ja/nein): " answer
      [[ "$answer" == ja ]] || die "Abgebrochen, nichts geändert."
    fi
  fi

  log "Lösche Container und Daten von $name"
  compose down -v --remove-orphans
  rm -f "$DIR/instance.state.json" "$DIR/setup-response.json"
  reset_instance_json

  OPENAI_KEY_RESTORE="$key"
  finish
  if [[ -n "$key" ]]; then set_openai_key "$key"; log "OpenAI-Key übernommen."; fi
  if [[ -n "$admin_key" ]]; then set_openai_admin_key "$admin_key"; log "OpenAI-Admin-Key übernommen."; fi
  log "$name ist zurückgesetzt."
}

latest_n8n_v2() { # n8n's own release line for version 2; "latest" and "stable" point to version 3 on Docker Hub
  curl -fsS --max-time 20 https://registry.npmjs.org/-/package/n8n/dist-tags \
    | python3 -c 'import json,sys;print(json.load(sys.stdin)["release-v2"])' 2>/dev/null
}

set_n8n_image() {
  if grep -q '^N8N_IMAGE=' "$DIR/.env"; then sed -i "s|^N8N_IMAGE=.*|N8N_IMAGE=$1|" "$DIR/.env"
  else echo "N8N_IMAGE=$1" >> "$DIR/.env"; fi
}

restore_n8n_db() { # dump file; restores next to the current database and swaps only after success
  local pg=(compose exec -T postgres)
  "${pg[@]}" dropdb -U bootstrap --if-exists --force n8n_restore \
    && "${pg[@]}" createdb -U bootstrap -O xforce_n8n n8n_restore \
    && "${pg[@]}" pg_restore -U bootstrap --exit-on-error -d n8n_restore < "$1" \
    && "${pg[@]}" psql -X -q -v ON_ERROR_STOP=1 -U bootstrap -d postgres \
      -c 'REVOKE CONNECT ON DATABASE n8n_restore FROM PUBLIC' \
      -c 'DROP DATABASE n8n WITH (FORCE)' -c 'ALTER DATABASE n8n_restore RENAME TO n8n'
}

n8n_update() { # [version]; moves n8n within version 2, with database backup and automatic way back
  local target="${1:-}" image repo version url dump found
  image=$(envval N8N_IMAGE || true); image="${image:-$N8N_IMAGE}"
  [[ "$image" =~ ^([A-Za-z0-9][A-Za-z0-9._:/-]*):(2\.[0-9]+\.[0-9]+)$ ]] || die "N8N_IMAGE in $DIR/.env ist keine feste Version 2.x.y: $image"
  repo="${BASH_REMATCH[1]}"; version="${BASH_REMATCH[2]}"
  if [[ -z "$target" ]]; then
    target=$(latest_n8n_v2) || die "Letzte n8n-Version 2 nicht ermittelbar. Version angeben: n8n-update $name 2.x.y"
  fi
  [[ "$target" =~ ^2\.[0-9]+\.[0-9]+$ ]] || die "Nur feste Versionen 2.x.y erlaubt, nicht: $target. Nichts geändert."
  [[ "$(printf '%s\n' "$version" "$target" | sort -V | tail -n 1)" == "$target" ]] || die "$target ist älter als die installierte Version $version. Nichts geändert."
  url="http://127.0.0.1:$(envval N8N_HOST_PORT)/healthz/readiness"

  if [[ "$version" == "$target" ]]; then
    log "n8n $version ist bereits die gewünschte Version"
    compose up -d --no-deps n8n
    wait_http "$url" 120 || die "n8n startet nicht (compose logs n8n)."
    return
  fi

  log "Hole n8n $target (installiert: $version)"
  docker pull -q "$repo:$target" >/dev/null || die "Image $repo:$target nicht verfügbar. Nichts geändert."
  found=$(docker run --rm --entrypoint node "$repo:$target" -p 'require("/usr/local/lib/node_modules/n8n/package.json").version') || found=""
  [[ "$found" == "$target" ]] || die "Image $repo:$target enthält n8n ${found:-unbekannt} statt $target. Nichts geändert."
  compose exec -T postgres pg_isready -q -U bootstrap || die "PostgreSQL läuft nicht. Nichts geändert."

  install -d -m 700 "$DIR/backups"
  dump="$DIR/backups/n8n-$version-$(date +%Y%m%d-%H%M%S).dump"
  log "Halte n8n an und sichere die Datenbank"
  compose stop n8n
  if ! (umask 077; compose exec -T postgres pg_dump -U bootstrap -Fc n8n > "$dump"); then
    rm -f "$dump"; compose up -d --no-deps n8n
    die "Sicherung fehlgeschlagen. n8n läuft weiter mit $version."
  fi

  log "Starte n8n $target (Datenbank wird angepasst)"
  set_n8n_image "$repo:$target"
  if ! { compose up -d --no-deps n8n && wait_http "$url" 300; }; then
    compose logs --tail 30 n8n >&2 || true
    log "n8n $target startet nicht; stelle $version wieder her"
    compose stop n8n || true
    restore_n8n_db "$dump" || die "Wiederherstellung fehlgeschlagen. n8n ist angehalten, Sicherung: $dump"
    set_n8n_image "$image"
    compose up -d --no-deps n8n && wait_http "$url" 120 || die "n8n $version startet nicht. Sicherung: $dump"
    die "Update auf $target fehlgeschlagen. n8n läuft wieder mit $version, die Daten sind unverändert."
  fi
  log "n8n läuft mit $target. Sicherung: $dump"
}

wait_directory() { # webhooks are registered shortly after readiness
  local token; token=$(json_get "$DIR/instance.state.json" "['secrets']['portalToken']")
  for _ in $(seq 1 30); do
    curl -fsS -o /dev/null -H "X-Internal-Token: $token" "http://127.0.0.1:$(envval N8N_HOST_PORT)/webhook/ai-xforce/directory" 2>/dev/null && return
    sleep 2
  done
}

check() { # smoke test without LLM calls; exit code = number of failed checks
  local fails=0 n8n_port portal_port portal_domain n8n_domain api token base
  ok() { echo "  OK    $*"; }; bad() { echo "  FEHLER $*"; fails=$((fails+1)); }
  n8n_port=$(envval N8N_HOST_PORT); portal_port=$(envval PORTAL_HOST_PORT)
  portal_domain=$(envval PORTAL_DOMAIN); n8n_domain=$(envval N8N_DOMAIN)
  api=$(json_get "$DIR/instance.json" "['n8nApiKey']"); token=$(json_get "$DIR/instance.state.json" "['secrets']['portalToken']")
  base="http://127.0.0.1:$n8n_port"
  log "Prüfe $name"
  local running; running=$(compose ps --status running --format '{{.Service}}' | sort | tr '\n' ' ' || true)
  [[ "$running" == "n8n portal postgres " ]] && ok "Container laufen" || bad "Container: $running"
  local code
  code=$(curl -sS -o /dev/null -w '%{http_code}' "https://$portal_domain/api/health" || true) ; [[ "$code" == 200 ]] && ok "Portal https://$portal_domain" || bad "Portal https://$portal_domain -> $code"
  code=$(curl -sS -o /dev/null -w '%{http_code}' "https://$n8n_domain/healthz" || true) ; [[ "$code" == 200 ]] && ok "n8n https://$n8n_domain" || bad "n8n https://$n8n_domain -> $code"
  local agents
  agents=$(curl -fsS -H "X-Internal-Token: $token" "$base/webhook/ai-xforce/directory" | python3 -c 'import json,sys;d=json.load(sys.stdin);print(len(d.get("agents") or d.get("teamMembers") or []))' 2>/dev/null) \
    && ok "Directory ($agents Agenten)" || bad "Directory nicht erreichbar"
  code=$(curl -sS -o /dev/null -w '%{http_code}' -H "X-Internal-Token: $token" "$base/webhook/ai-xforce/activity?view=live" || true); [[ "$code" == 200 ]] && ok "Activity API" || bad "Activity API -> $code"
  local mcp; mcp=$(json_get "$DIR/instance.state.json" "['config']['MCP Path Tools']")
  code=$(curl -sS -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "$base/mcp/$mcp" || true); [[ "$code" =~ ^40[13]$ ]] && ok "MCP ohne Token abgewiesen ($code)" || bad "MCP ohne Token -> $code"
  code=$(curl -sS -o /dev/null -w '%{http_code}' "https://$n8n_domain/metrics" || true); [[ "$code" == 404 ]] && ok "n8n-Metriken nicht öffentlich" || bad "n8n-Metriken öffentlich erreichbar ($code)"
  local wf
  wf=$(curl -fsS -H "X-N8N-API-KEY: $api" "$base/api/v1/workflows?limit=250" | python3 -c '
import json,sys
m=json.load(open(sys.argv[1])); st=json.load(open(sys.argv[2]))["workflows"]
d={w["id"]:w for w in json.load(sys.stdin)["data"]}
wfs=[w for w in m["workflows"] if w.get("activate") is not False]  # Vorlagen wie Email Trigger Template bleiben bewusst inaktiv
ids=[st.get(w["key"]) for w in wfs]
inactive=[w["key"] for w,i in zip(wfs,ids) if not (i in d and d[i]["active"])]
left=sum(1 for w in d.values() if w["name"].startswith("AI-XForce Setup - "))
print(len(ids)-len(inactive), len(ids), left, ", ".join(inactive) or "-")' "$REPO/n8n/install/install.json" "$DIR/instance.state.json") || wf="0 0 0 API-Fehler"
  read -r act total left inactive <<<"$wf"
  [[ "$act" == "$total" ]] && ok "Workflows aktiv ($act/$total)" || bad "Workflows aktiv $act/$total; inaktiv: $inactive"
  [[ "$left" == 0 ]] || echo "  HINWEIS $left temporäre Setup-Workflows (verschwinden mit update)"
  [[ "$(json_get "$DIR/instance.json" "['openAiApiKey']")" != not-configured || "$(json_get "$DIR/instance.json" ".get('openAiKeyConfigured',False)")" == True ]] \
    && ok "OpenAI-Key per Skript gesetzt" || echo "  HINWEIS OpenAI-Key nicht per Skript gesetzt (Teilnehmer trägt ihn in n8n ein)"
  [[ "$(json_get "$DIR/instance.json" ".get('openAiAdminKeyConfigured',False)")" == True ]] \
    && ok "OpenAI-Admin-Key gesetzt (Rechnungskosten)" || echo "  HINWEIS Kein OpenAI-Admin-Key per Skript gesetzt: keine Rechnungskosten im Activity Center (openai-admin-key)"
  [[ $fails == 0 ]] && log "$name: alles in Ordnung" || log "$name: $fails Prüfung(en) fehlgeschlagen"
  return "$fails"
}

case "$cmd" in
  create) create "$@";;
  update) [[ -f "$DIR/.env" ]] || die "$name existiert nicht."; log "Aktualisiere Portal-Image"; brand_label; [[ -n "${XFORCE_SKIP_PULL:-}" ]] || compose pull -q portal; compose up -d; run_installer; connect_portal
    write_caddy "$(envval PORTAL_DOMAIN)" "$(envval PORTAL_HOST_PORT)" "$(envval N8N_DOMAIN)" "$(envval N8N_HOST_PORT)"; update_service; openai_hint;;
  n8n-update) [[ -f "$DIR/.env" && -f "$DIR/instance.state.json" ]] || die "$name existiert nicht oder ist unvollständig."; n8n_update "$@"; wait_directory; check;;
  openai-key)
    [[ -f "$DIR/instance.json" ]] || die "$name existiert nicht."
    read -r -s -p "OpenAI-API-Key: " key; echo
    set_openai_key "$key"
    log "OpenAI-Key gesetzt."
    ;;
  openai-admin-key)
    [[ -f "$DIR/instance.state.json" ]] || die "$name existiert nicht."
    read -r -s -p "OpenAI-Admin-Key (sk-admin-…): " key; echo
    set_openai_admin_key "$key"
    log "OpenAI-Admin-Key gesetzt. Rechnungskosten erscheinen im Activity Center (erster Abruf bis ca. 20 s)."
    ;;
  smtp)
    [[ -f "$DIR/instance.state.json" ]] || die "$name existiert nicht."
    read -r -p "SMTP-Server: " host; read -r -p "Port [587]: " sport; sport=${sport:-587}
    read -r -p "Benutzer: " user; read -r -s -p "Passwort: " pass; echo
    read -r -p "Absenderadresse: " from
    [[ "$host" =~ ^[A-Za-z0-9.-]+$ && "$sport" =~ ^[0-9]+$ && "$from" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[A-Za-z]{2,}$ ]] || die "Ungültige Eingabe."
    port=$(envval N8N_HOST_PORT)
    api=$(json_get "$DIR/instance.json" "['n8nApiKey']"); cred=$(json_get "$DIR/instance.state.json" "['credentials']['SMTP']")
    curl -fsS -o /dev/null -X PATCH -H "X-N8N-API-KEY: $api" -H 'Content-Type: application/json' \
      --data-binary @- "http://127.0.0.1:$port/api/v1/credentials/$cred" <<<"$(H="$host" P="$sport" U="$user" W="$pass" python3 -c '
import json,os;p=int(os.environ["P"])
print(json.dumps({"data":{"host":os.environ["H"],"port":p,"user":os.environ["U"],"password":os.environ["W"],"secure":p==465}}))')" \
      || die "SMTP-Zugang konnte nicht gesetzt werden."
    python3 - "$DIR/instance.json" "$from" <<'PY'
import json,sys
d=json.load(open(sys.argv[1])); d["emailSender"]=sys.argv[2]; json.dump(d,open(sys.argv[1],"w"),indent=2,ensure_ascii=False)
PY
    # Absender und Modus liegen in der Datentabelle „Email Settings“ (fachlich führend, ohne Portal pflegbar).
    # Fehlt sie noch (Installation vor dem Update), legt der Installer sie mit dieser Adresse an.
    if [[ -z "$(json_get "$DIR/instance.state.json" ".get('tables',{}).get('Email Settings','')")" ]]; then run_installer; fi
    N8N="http://127.0.0.1:$port/api/v1" KEY="$api" FROM="$from" TABLE="$(json_get "$DIR/instance.state.json" "['tables']['Email Settings']")" python3 - <<'PY' || die "Absender konnte nicht in Email Settings gespeichert werden."
import json,os,sys,urllib.request
base,key,table=os.environ["N8N"],os.environ["KEY"],os.environ["TABLE"]
def call(method,path,body=None):
  req=urllib.request.Request(base+path,method=method,data=None if body is None else json.dumps(body).encode(),
    headers={"X-N8N-API-KEY":key,"Content-Type":"application/json","Accept":"application/json"})
  with urllib.request.urlopen(req,timeout=30) as r: t=r.read(); return json.loads(t) if t else {}
rows=call("GET",f"/data-tables/{table}/rows?limit=10").get("data",[])
if len(rows)>1: sys.exit("Tabelle Email Settings hat mehr als eine Zeile; bitte in n8n bereinigen.")
if rows: call("PATCH",f"/data-tables/{table}/rows/update",{"filter":{"type":"and","filters":[{"columnName":"id","condition":"eq","value":rows[0]["id"]}]},"data":{"senderEmail":os.environ["FROM"]}})
else: call("POST",f"/data-tables/{table}/rows",{"data":[{"mode":2,"senderEmail":os.environ["FROM"]}],"returnType":"count"})
PY
    log "SMTP gesetzt (Absender in Tabelle Email Settings; Modus unverändert)."
    ;;
  status) [[ -f "$DIR/.env" ]] || die "$name existiert nicht."; compose ps;;
  reset) reset;;
  check) [[ -f "$DIR/instance.state.json" ]] || die "$name existiert nicht."; check;;
  errors)
    [[ -f "$DIR/instance.json" ]] || die "$name existiert nicht."
    limit=${1:-5}; [[ "$limit" =~ ^[0-9]{1,2}$ ]] || die "Anzahl 1-99."
    port=$(envval N8N_HOST_PORT); api=$(json_get "$DIR/instance.json" "['n8nApiKey']")
    wf=$(mktemp); trap 'rm -f "$wf"' EXIT
    curl -fsS -o "$wf" -H "X-N8N-API-KEY: $api" "http://127.0.0.1:$port/api/v1/workflows?limit=250" || die "n8n-API nicht erreichbar."
    curl -fsS -H "X-N8N-API-KEY: $api" "http://127.0.0.1:$port/api/v1/executions?status=error&limit=$limit&includeData=true" | python3 -c '
import json,sys
names={w["id"]:w["name"] for w in json.load(open(sys.argv[1]))["data"]}
rows=json.load(sys.stdin)["data"]
if not rows: print("Keine fehlgeschlagenen Ausführungen.")
for e in rows:
    r=(e.get("data") or {}).get("resultData",{}); err=r.get("error") or {}
    print(e["id"], (e.get("startedAt") or "")[:19].replace("T"," "), "UTC |", names.get(e["workflowId"],e["workflowId"]), "|", r.get("lastNodeExecuted"), "|", (err.get("message") or "")[:300], "|", (err.get("description") or "")[:200])' "$wf"
    ;;
esac
