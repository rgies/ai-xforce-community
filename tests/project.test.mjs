import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync, existsSync } from "node:fs";

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("Public sign-up is disabled after bootstrap", () => {
  assert.match(read("src/lib/auth.ts"), /disableSignUp:\s*!allowBootstrapSignup/);
  assert.match(read("src/app/api/auth/[...all]/route.ts"), /isPortalConfigured/);
});
test("Database operations use isolated search_path", () => {
  assert.match(read("src/lib/auth.ts"), /search_path=ai_portal/);
  assert.match(read("src/lib/setup-install.ts"), /CREATE SCHEMA ai_portal/);
});
test("Image does not include production credentials", () => {
  assert.ok(existsSync(new URL("../.env.example", import.meta.url)));
  assert.match(read(".dockerignore"), /\.env/);
  assert.match(read("compose.yaml"), /portal_config:\/app\/data/);
  assert.doesNotMatch(read("Dockerfile"), /BETTER_AUTH_SECRET=/);
});
test("Setup requires a token and origin and stops after installation", () => {
  const guard = read("src/lib/setup-request.ts");
  assert.match(guard, /validateSetupToken/);
  assert.match(guard, /isPortalConfigured/);
  assert.match(guard, /headers\.get\("origin"\)/);
});
test("Setup status never confuses temporary database outage with missing configuration", () => {
  const config = read("src/lib/setup-config.ts");
  assert.match(config, /existsSync\(configPath\(\)\)/);
  assert.match(config, /stage === "complete"/);
  assert.doesNotMatch(config, /pool\.query/);
});

test("Deployment stays installation-neutral and supports proxy variants", () => {
  const compose = read("compose.yaml");
  const env = read(".env.example");
  const readme = read("README.md");
  assert.match(compose, /portal_internal/);
  assert.match(read("compose.shared-network.yaml"), /PORTAL_DOCKER_NETWORK/);
  assert.match(read("compose.shared-network.yaml"), /PORTAL_NETWORK_ALIAS/);
  assert.match(compose, /BETTER_AUTH_URL:\s*\$\{BETTER_AUTH_URL:\?/);
  assert.doesNotMatch(compose + env + readme, /customer_specific_network|\/opt\/customer\/Caddyfile|portal\.customer\.example/);
  assert.doesNotMatch(compose, /container_name:/);
  assert.match(read("compose.proxy-network.yaml"), /PORTAL_PROXY_NETWORK/);
  assert.match(read("compose.host-port.yaml"), /127\.0\.0\.1/);
  assert.match(read("ops/deploy.sh"), /PORTAL_COMPOSE_OVERRIDE/);
  assert.match(read("ops/deploy.sh"), /extra_compose_files/);
});
test("Public URL is mandatory and only configured at runtime", () => {
  assert.match(read("src/lib/portal-url.ts"), /BETTER_AUTH_URL muss/);
  assert.match(read("src/lib/auth.ts"), /getPortalBaseUrl\(\)/);
  assert.match(read("src/lib/setup-request.ts"), /getPortalBaseUrl\(\)/);
  assert.match(read("scripts/setup-start.ts"), /getPortalBaseUrl\(\)/);
});

test("Portal project and network alias use consistent default names", () => {
  assert.match(read("compose.yaml"), /PORTAL_PROJECT_NAME:-ai-xforce-web/);
  assert.match(read(".env.example"), /^PORTAL_PROJECT_NAME=ai-xforce-web$/m);
  assert.match(read("ops/install.sh"), /Docker-Compose-Projektname" "ai-xforce-web"/);
  assert.match(read("ops/install.sh"), /Netzwerkalias für das Portal" "\$\{project_name\}"/);
});

test("Latest GitHub main image is the default while explicit tags remain available", () => {
  assert.match(read(".env.example"), /^IMAGE_TAG=latest$/m);
  const installer = read("ops/install.sh");
  const deploy = read("ops/deploy.sh");
  const ci = read(".github/workflows/build.yaml");
  assert.match(installer, /image_tag="\$\{requested_tag:-latest\}"/);
  assert.match(deploy, /TAG="\$\{1:-latest\}"/);
  assert.match(ci, /type=raw,value=latest,enable=/);
  assert.match(ci, /latest=false/);
});

test("Existing customer-managed schema is not recreated during first setup", () => {
  const setup = read("src/lib/setup-install.ts");
  assert.match(setup, /schemaExists: row\.schema_exists as boolean/);
  assert.match(setup, /if \(!connection\.schemaExists\)/);
  assert.match(setup, /CREATE SCHEMA ai_portal/);
  assert.doesNotMatch(setup, /CREATE SCHEMA IF NOT EXISTS ai_portal/);
});

test("Portal never accesses n8n technical REST workflow listing", () => {
  const gateway = read("src/lib/workforce-gateway.ts");
  assert.doesNotMatch(gateway, /\/api\/v1\/workflows|X-N8N-API-KEY/);
  assert.match(gateway, /X-Internal-Token/);
  assert.match(gateway, /config\.directoryUrl/);
  const ui = read("src/components/workforce-settings.tsx");
  assert.doesNotMatch(ui, /Workflows aus n8n laden|Agentenauswahl speichern|workflow:read/);
  assert.match(ui, /Verzeichnis-Webhook/);
});

test("Chat remains a dedicated menu item for all signed-in users", () => {
  const layout = read("src/app/dashboard/layout.tsx");
  const page = read("src/app/dashboard/chat/page.tsx");
  const chat = read("src/app/api/workforce/chat/route.ts");
  const ui = read("src/components/chat-panel.tsx");
  assert.match(layout, /href="\/dashboard\/chat"/);
  assert.match(page, /<ChatPanel/);
  assert.match(chat, /guardWorkforceRequest\(request, \{ write: true \}\)/);
  assert.doesNotMatch(chat, /admin:\s*true/);
  assert.match(ui, /<select/);
  assert.match(ui, /findMention/);
  assert.match(ui, /Chat-Nachricht/);
  assert.match(ui, /Shift\+Enter/);
  assert.match(ui, /type="file"/);
  assert.doesNotMatch(ui, /MediaRecorder|SpeechRecognition/);
});

test("Build and CI pull base images from the Docker Hub mirror, not rate-limited Docker Hub", () => {
  const dockerfile = read("Dockerfile");
  const ci = read(".github/workflows/build.yaml");
  assert.doesNotMatch(dockerfile, /^FROM (?!mirror\.gcr\.io\/)/m);
  assert.match(ci, /image: mirror\.gcr\.io\/library\/postgres:16/);
});
