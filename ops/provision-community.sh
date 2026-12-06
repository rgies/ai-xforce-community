#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd "$(dirname "$0")/.."
fail(){ echo "$*" >&2; exit 1; }
[[ $# == 3 ]] || fail 'Usage: bash ops/provision-community.sh PROJECT bindings.json MODE'
project="$1"; bindings="$2"; mode="$3"
[[ "$project" =~ ^xforce-[a-z0-9][a-z0-9-]{0,40}$ ]] || fail 'Invalid project'
[[ "$bindings" =~ ^[a-zA-Z0-9][a-zA-Z0-9_-]*\.json$ ]] || fail 'Use a local bindings JSON filename'
case "$mode" in --check|--apply|--auto-check|--auto-apply) ;; *) fail 'Invalid mode';; esac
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
if [[ -z "${N8N_API_KEY:-}" ]]; then
  echo "AI-XForce Provisioning Key (nur fuer die Installation):"
  echo "Auf deinem Arbeitsplatz: SSH-Tunnel zum Zielserver oeffnen:"
  echo "  ssh -N -L 127.0.0.1:$port:127.0.0.1:$port BENUTZER@SERVER"
  echo "Im Browser http://127.0.0.1:$port oeffnen und n8n-Owner anlegen/anmelden."
  echo "Settings > n8n API > Create an API key; Name: AI-XForce Provisioning Key."
  echo "Volle API-Rechte (alle Scopes, falls auswaehlbar), Laufzeit 30 Tage waehlen."
  echo "Nur den Key dieser neuen Instanz verwenden. Nach Abnahme widerrufen."
fi
secret_input N8N_API_KEY 'AI-XForce Provisioning Key'
if [[ "$mode" == --auto-* ]]; then
  if [[ -z "${XFORCE_OPENAI_API_KEY:-}" ]]; then
    echo "OpenAI API-Key: https://platform.openai.com/api-keys"
    echo "Im gewuenschten OpenAI-Projekt einen neuen Secret Key erstellen."
  fi
  secret_input XFORCE_OPENAI_API_KEY 'OpenAI API-Key'
  echo "Optional: Gemini API-Key (Google AI Studio), SMTP-Daten vom Mailanbieter und Freigabe-E-Mail."
  echo "Optionale Eingaben vor Aufruf als Umgebungsvariablen setzen (siehe docs/customer-installation.md)."
fi
export XFORCE_HOST_VERIFIED_PORT="$port"
docker run --rm --pull never --network host --read-only --cap-drop ALL \
  --security-opt no-new-privileges --user "$(id -u):$(id -g)" \
  --mount "type=bind,source=$PWD,target=/installer" --workdir /installer \
  -e XFORCE_HOST_VERIFIED_PORT -e N8N_API_KEY -e XFORCE_OPENAI_API_KEY \
  -e XFORCE_GEMINI_API_KEY -e XFORCE_APPROVAL_RECIPIENT -e XFORCE_SMTP_HOST \
  -e XFORCE_SMTP_USER -e XFORCE_SMTP_PASSWORD -e XFORCE_SMTP_PORT \
  --entrypoint node "$image" ops/provision-community.mjs "$project" "$bindings" "$mode"

if [[ "$mode" == --auto-apply ]]; then
  unset N8N_API_KEY XFORCE_OPENAI_API_KEY XFORCE_GEMINI_API_KEY XFORCE_SMTP_PASSWORD
  tokenfile="community-${project}.portal-token"
  [[ -f "$tokenfile" && ! -L "$tokenfile" && "$(stat -c %a "$tokenfile")" == 600 ]] || fail 'Missing private portal token'
  docker exec -i "$portal" node -e '
const fs=require("node:fs"),path=require("node:path");
(async()=>{
  const token=fs.readFileSync(0,"utf8").trim();
  if(token.length<12||token.length>4096||/\s/.test(token))throw Error("Invalid portal token");
  const directoryUrl="http://n8n:5678/webhook/ai-xforce/directory";
  const r=await fetch(directoryUrl,{headers:{"X-Internal-Token":token},redirect:"error",signal:AbortSignal.timeout(30000)});
  if(!r.ok)throw Error("Directory HTTP "+r.status);
  const data=await r.json();
  if(data.version!==1||!Array.isArray(data.agents)||!Array.isArray(data.experts))throw Error("Invalid directory response");
  const file=path.join(process.env.PORTAL_DATA_DIR||"/app/data","workforce-config.json");
  if(fs.existsSync(file)){
    const old=JSON.parse(fs.readFileSync(file,"utf8"));
    if(old.version!==2||old.directoryUrl!==directoryUrl||old.headerToken!==token)throw Error("Existing configuration differs; no change");
  }else{
    fs.writeFileSync(file,JSON.stringify({version:2,directoryUrl,n8nMainUrl:"",headerToken:token,updatedAt:new Date().toISOString()},null,2)+"\n",{mode:0o600,flag:"wx"});
  }
  console.log("Portal connected:",{agents:data.agents.length,experts:data.experts.length});
})().catch(e=>{console.error("Portal connection failed:",e.message);process.exitCode=1});
' < "$tokenfile"
fi
