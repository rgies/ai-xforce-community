// Update aus dem Portal: Dienst auf dem Server (ops/update-service.py, mit nachgebautem docker/git/systemctl) und Portal-Seite.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";

const script = new URL("../ops/update-service.py", import.meta.url).pathname;
const read = f => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const OLD = "a".repeat(40), NEW = "b".repeat(40), OTHER = "c".repeat(40);

/** Nachgebautes Docker: `tags` zeigt lokale Tags, `container` das laufende Image, `remote` die Registry. */
const FAKE = `#!/usr/bin/env python3
import json, os, sys
home = os.environ["FAKE_HOME"]; tool = os.path.basename(sys.argv[0]); a = sys.argv[1:]; line = " ".join(a)
with open(home + "/calls", "a") as f: f.write(tool + " " + line + "\\n")
fail = os.environ.get("FAIL", "").split(",")
def out(v): print(v if isinstance(v, str) else json.dumps(v)); sys.exit(0)
def labels(i): return {"config" if i == "remote" else "Config": {"Labels": {"org.opencontainers.image.revision": s["rev"][s["remote"] if i == "remote" else i], "org.opencontainers.image.created": "2027-01-01T10:00:00Z", "org.opencontainers.image.source": "https://example.com/x"}}}
p = home + "/docker.json"; s = json.load(open(p))
def save(): json.dump(s, open(p, "w"))
if tool == "git": sys.exit(1 if "git" in fail and "merge" in a else 0)
if tool == "bash": sys.exit(1 if ("workflows" in fail and "update" in a) or ("check" in fail and "check" in a) else 0)
if tool == "systemctl": sys.exit(0)
if a[0] == "buildx":
    if "registry" in fail: sys.exit(1)
    if "auth" in fail: sys.exit("ERROR: failed to authorize: failed to fetch anonymous token: unexpected status: 401 Unauthorized")
    if "plugin" in fail: sys.exit("docker: 'buildx' is not a docker command.")
    out({"linux/amd64": labels("remote"), "unknown/unknown": {}})
if a[:2] == ["image", "inspect"]: out([labels(s["tags"].get(a[2], a[2]))])
if a[0] == "inspect": out([{"Id": "cid", "Image": s["container"], "State": {"StartedAt": "2027-01-01T09:00:00.123456789Z"}, "Mounts": [{"Destination": "/app/data", "Source": home + "/vol"}]}])
if a[0] == "tag": s["tags"][a[2]] = a[1]; save(); sys.exit(0)
if a[0] == "run": out("PGDMP" + "x" * 200)
if a[0] == "compose":
    if "config" in a: out({"services": {"portal": {"image": "reg/portal:latest"}}})
    if "ps" in a: out("cid")
    if "psql" in a: out("1000")
    if "pg_dump" in a: sys.exit(1) if "dump" in fail else out("PGDMP" + "x" * 200)
    if "pull" in a: s["tags"]["reg/portal:latest"] = s["remote"]; save(); sys.exit(0)
    if "up" in a:
        s["container"] = s["tags"]["reg/portal:latest"]; save()
        sys.exit(1 if ("start" in fail and s["container"] == "new") or "startall" in fail else 0)
sys.exit(0)
`;
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "update-")), bin = join(dir, "bin"), vol = join(dir, "vol"), inst = join(dir, "inst", "ws1");
  for (const d of [bin, vol, inst, join(dir, "units")]) mkdirSync(d, { recursive: true });
  for (const t of ["docker", "git", "bash", "systemctl"]) { writeFileSync(join(bin, t), FAKE); chmodSync(join(bin, t), 0o755); }
  writeFileSync(join(dir, "calls"), ""); writeFileSync(join(inst, ".env"), "XFORCE_PROJECT=xforce-ws1\n");
  writeFileSync(join(dir, "docker.json"), JSON.stringify({ tags: { "reg/portal:latest": "old" }, container: "old", remote: "new", rev: { old: OLD, new: NEW } }));
  const service = (args, env = {}) => spawnSync("python3", ["-B", script, ...args], { encoding: "utf8", env: { ...process.env, PATH: bin + ":" + process.env.PATH, FAKE_HOME: dir, XFORCE_HOME: join(dir, "inst"), XFORCE_UPDATE_STATE: join(dir, "state"), XFORCE_UNIT_DIR: join(dir, "units"), XFORCE_UPDATE_LOCK: join(dir, "lock"), ...env } });
  return {
    dir, vol, inst, service,
    request: (v = {}) => writeFileSync(join(vol, "update-request.json"), JSON.stringify({ version: 1, action: "update", target: NEW, requestedBy: "Ada", requestedAt: new Date().toISOString(), ...v })),
    run: env => { const r = service(["run", "instance-ws1"], env); assert.equal(r.status, 0, r.stderr + r.stdout); return JSON.parse(readFileSync(join(vol, "update-status.json"), "utf8")); },
    docker: () => JSON.parse(readFileSync(join(dir, "docker.json"), "utf8")),
    calls: () => readFileSync(join(dir, "calls"), "utf8").split("\n").filter(Boolean),
  };
}
const states = s => s.run.steps.map(x => x.state);

test("ohne Auftrag wird nur gesucht, nichts geladen oder gestartet", () => {
  const t = setup(), s = t.run();
  assert.deepEqual([s.mode, s.installed.revision, s.available.revision, s.run, s.checkError], ["full", OLD, NEW, null, null]);
  assert.ok(!t.calls().some(c => / (pull|up|tag|pg_dump) ?/.test(c)));
  assert.equal(t.run({ FAIL: "registry" }).checkError.includes("nicht abfragen"), true);
  assert.match(t.run({ FAIL: "auth" }).checkError, /nicht angemeldet .*als root: docker login docker\.io$/);
  assert.match(t.run({ FAIL: "plugin" }).checkError, /apt-get install docker-buildx-plugin$/);
});
test("Update: erst sichern, dann laden, Portal, Workflows, Prüfung; Auftrag läuft genau einmal", () => {
  const t = setup(); t.request(); const s = t.run();
  assert.deepEqual([s.run.state, s.run.by, s.installed.revision], ["success", "Ada", NEW]);
  assert.deepEqual(states(s), ["done", "done", "done", "done", "done"]);
  const calls = t.calls(), at = re => calls.findIndex(c => re.test(c));
  const order = [at(/pg_dump .*portal$/), at(/pg_dump .*n8n$/), at(/ pull /), at(/^git .*merge .*--ff-only b{40}$/), at(/ up -d --no-deps --wait .*portal$/), at(/^bash .*workforce-instance\.sh update ws1$/), at(/^bash .*workforce-instance\.sh check ws1$/)];
  assert.ok(order.every((v, i) => v >= 0 && (!i || v > order[i - 1])), JSON.stringify(order) + calls.join("\n"));
  assert.ok(!existsSync(join(t.vol, "update-request.json")));
  assert.deepEqual(s.history.map(h => [h.result, h.by, h.release.revision]), [["success", "Ada", NEW]]);
  const dumps = readdirSync(join(t.inst, "backups")); assert.equal(dumps.length, 2);
  assert.equal(statSync(join(t.inst, "backups", dumps[0])).mode & 0o777, 0o600);
  const before = t.calls().length; t.run(); assert.ok(!t.calls().slice(before).some(c => / up /.test(c)));
});
test("startet das neue Portal nicht, läuft das vorige wieder und n8n bleibt unberührt", () => {
  const t = setup(); t.request(); const s = t.run({ FAIL: "start" });
  assert.deepEqual([s.run.state, s.installed.revision], ["rolled_back", OLD]);
  assert.deepEqual(states(s), ["done", "done", "failed", "skipped", "skipped"]);
  assert.deepEqual([t.docker().container, t.docker().tags["reg/portal:latest"]], ["old", "old"]);
  assert.ok(!t.calls().some(c => c.startsWith("bash")));
  const b = setup(); b.request(); assert.equal(b.run({ FAIL: "startall" }).run.state, "broken");
});
test("Fehler vor dem Neustart ändern nichts, auch nicht das lokale latest", () => {
  for (const [fail, text] of [["dump", "nicht sichern"], ["git", "nicht aktualisieren"], ["registry", "nicht abfragen"]]) {
    const t = setup(); t.request(); const s = t.run({ FAIL: fail });
    assert.equal(s.run.state, "failed"); assert.match(s.run.message, new RegExp(text)); assert.match(s.run.message, /nichts verändert/);
    assert.deepEqual([t.docker().container, t.docker().tags["reg/portal:latest"]], ["old", "old"]);
    assert.ok(!t.calls().some(c => / up /.test(c)));
    if (fail === "dump") assert.deepEqual(readdirSync(join(t.inst, "backups")), []);
  }
});
test("unvollständige Workflows oder Prüfungen werden gemeldet, das neue Portal bleibt", () => {
  for (const fail of ["workflows", "check"]) { const t = setup(); t.request(); const s = t.run({ FAIL: fail }); assert.deepEqual([s.run.state, s.installed.revision], ["incomplete", NEW]); }
});
test("Portal zu vorhandener Workforce: nur das Portal, Datenbankadresse nie in Befehlen", () => {
  const t = setup(), repo = join(t.dir, "repo"); mkdirSync(join(repo, "ops"), { recursive: true });
  writeFileSync(join(repo, "ops", "update-service.py"), readFileSync(script)); writeFileSync(join(repo, ".env"), "PORTAL_COMPOSE_OVERRIDE=compose.shared-network.yaml\n");
  writeFileSync(join(t.vol, "portal-config.json"), JSON.stringify({ databaseUrl: "postgresql://u:geheim@db:5432/x" })); t.request();
  const r = spawnSync("python3", ["-B", join(repo, "ops", "update-service.py"), "run", "addon"], { encoding: "utf8", env: { ...process.env, PATH: join(t.dir, "bin") + ":" + process.env.PATH, FAKE_HOME: t.dir, XFORCE_HOME: join(t.dir, "none"), XFORCE_UPDATE_STATE: join(t.dir, "state"), XFORCE_UPDATE_LOCK: join(t.dir, "lock") } });
  assert.equal(r.status, 0, r.stderr); const s = JSON.parse(readFileSync(join(t.vol, "update-status.json"), "utf8")), calls = t.calls();
  assert.deepEqual([s.mode, s.run.state, s.run.steps.map(x => x.id).join()], ["portal", "success", "backup,load,restart,check"]);
  assert.ok(calls.some(c => /^docker run --rm --network container:cid -e XFORCE_DB_URL .*--schema=ai_portal/.test(c)));
  assert.ok(calls.some(c => c.includes("-f compose.yaml -f compose.shared-network.yaml up -d --no-deps --wait")));
  assert.ok(!calls.some(c => /^git|workforce-instance|geheim/.test(c)) && !(r.stdout + r.stderr).includes("geheim"));
});
test("fremde, veraltete und falsche Aufträge starten nichts", () => {
  const cases = [{ target: OTHER }, { target: "latest; rm -rf /" }, { action: "shell" }, { requestedAt: new Date(Date.now() - 3_600_000).toISOString() }, { requestedAt: "x" }];
  for (const c of cases) { const t = setup(); t.request(c); const s = t.run(); assert.ok(!t.calls().some(x => / (pull|up) /.test(x))); assert.ok(!s.run || s.run.state === "failed"); assert.ok(!existsSync(join(t.vol, "update-request.json"))); }
});
test("Links aus dem Container werden nie verfolgt", () => {
  const t = setup(), victim = join(t.dir, "victim"), lure = join(t.dir, "lure");
  writeFileSync(victim, "unverändert"); writeFileSync(lure, JSON.stringify({ action: "update", target: NEW, requestedAt: new Date().toISOString() }));
  symlinkSync(victim, join(t.vol, "update-status.json")); symlinkSync(lure, join(t.vol, "update-request.json"));
  const s = t.run();
  assert.equal(s.run, null); assert.equal(readFileSync(victim, "utf8"), "unverändert"); assert.ok(existsSync(lure));
  assert.ok(lstatSync(join(t.vol, "update-status.json")).isFile());
});
test("ein abgebrochener Lauf bleibt nicht auf „läuft“ stehen; Wechsel im Terminal stehen im Protokoll", () => {
  const t = setup(); t.request(); t.run({ FAIL: "start" });
  const file = join(t.dir, "state", "instance-ws1.json"), state = JSON.parse(readFileSync(file, "utf8"));
  state.run.state = "running"; writeFileSync(file, JSON.stringify(state));
  assert.equal(t.run().run.state, "incomplete");
  writeFileSync(join(t.dir, "docker.json"), JSON.stringify({ ...t.docker(), container: "new" }));
  const h = t.run().history[0]; assert.deepEqual([h.by, h.at, h.release.revision], ["Terminal", "2027-01-01T09:00:00Z", NEW]);
});
test("Einrichtung: Auslöser und tägliche Suche; entfernt bleibt entfernt", () => {
  const t = setup(), r = t.service(["install", "ws1", "--auto"]); assert.equal(r.status, 0, r.stderr);
  const unit = s => readFileSync(join(t.dir, "units", "ai-xforce-update-instance-ws1." + s), "utf8");
  assert.ok(unit("path").includes("PathExists=" + join(t.vol, "update-request.json")));
  assert.match(unit("service"), /Type=oneshot[\s\S]*update-service\.py" run instance-ws1/); assert.match(unit("timer"), /OnCalendar=\*-\*-\* 05:00/);
  assert.equal(t.service(["uninstall", "ws1"]).status, 0); assert.deepEqual(readdirSync(join(t.dir, "units")), []);
  t.service(["install", "ws1", "--auto"]); assert.deepEqual(readdirSync(join(t.dir, "units")), []);
  const sh = read("ops/workforce-instance.sh"); assert.match(sh, /XFORCE_SKIP_PULL/); assert.match(sh, /update-service\.py" install "\$name" --auto \|\|/);
});
test("Anmeldehinweis nennt die Registry des Images", () => {
  const code = `import importlib.util,sys
spec=importlib.util.spec_from_file_location("u",sys.argv[1]);u=importlib.util.module_from_spec(spec);spec.loader.exec_module(u)
print(u.registry_problem("ghcr.io/a/b:latest","unexpected status: 401 Unauthorized"));print(u.registry_problem("localhost:5055/a:latest","denied"))`;
  const r = spawnSync("python3", ["-B", "-c", code, script], { encoding: "utf8" });
  assert.match(r.stdout, /docker login ghcr\.io\n.*docker login localhost:5055\n$/, r.stderr);
});
test("Änderungsliste nennt die Titel der Pull Requests, neueste zuerst", () => {
  const code = `import importlib.util,json,sys
spec=importlib.util.spec_from_file_location("u",sys.argv[1]);u=importlib.util.module_from_spec(spec);spec.loader.exec_module(u)
c=lambda m:{"commit":{"message":m,"committer":{"date":"2027-01-01T10:00:00Z"}}}
print(json.dumps([x["title"] for x in u.pr_titles([c("Zwischenstand"),c("Merge pull request #1 from a/b\\n\\nErstes Thema"),c("Zweites Thema (#2)\\n\\nText")])]))`;
  const r = spawnSync("python3", ["-B", "-c", code, script], { encoding: "utf8" });
  assert.deepEqual(JSON.parse(r.stdout), ["Zweites Thema", "Erstes Thema"]);
});

const out = await build({ entryPoints: ["src/lib/system-update.ts"], bundle: true, write: false, platform: "node", format: "esm" });
const u = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
test("Portal versteht den Stand des Dienstes und verwirft Unbekanntes", () => {
  const t = setup(); t.request(); const s = u.parseUpdateState(t.run());
  assert.deepEqual([s.mode, s.run.state, s.run.steps.length, s.history.length, u.updateAvailable(s), u.canStartUpdate(s)], ["full", "success", 5, 1, false, false]);
  assert.equal(u.visibleResult(s, Date.now()).state, "success"); assert.equal(u.visibleResult(s, Date.now() + 7_200_000), null);
  assert.equal(u.parseUpdateState({ version: 2 }), null); assert.equal(u.parseUpdateState(null), null);
  const f = setup(); f.request(); const back = u.parseUpdateState(f.run({ FAIL: "start" }));
  assert.ok(u.canStartUpdate(back)); assert.equal(u.visibleResult(back, Date.now()).state, "rolled_back");
  const open = setup(); open.request(); const inc = u.parseUpdateState(open.run({ FAIL: "check" }));
  assert.ok(!u.updateAvailable(inc) && u.canStartUpdate(inc), "unvollständig lässt sich wiederholen");
});
test("„Erneut versuchen“ steht nur nach einem nicht gelungenen Update", () => {
  const t = setup(); t.request(); const s = u.parseUpdateState(t.run()), next = { ...s, available: { ...s.available, revision: OTHER } };
  assert.ok(u.canStartUpdate(next)); assert.equal(u.visibleResult(next, Date.now()).state, "success");
  assert.equal(u.startLabel(u.visibleResult(next, Date.now())), "Jetzt aktualisieren"); assert.equal(u.startLabel(null), "Jetzt aktualisieren");
  for (const state of ["rolled_back", "failed", "incomplete", "broken"]) assert.equal(u.startLabel({ ...s.run, state }), "Erneut versuchen");
});
test("Portal nimmt nur die zwei Aufträge an", () => {
  assert.deepEqual(u.parseUpdateRequest({ action: "check", target: "x" }), { action: "check" });
  assert.deepEqual(u.parseUpdateRequest({ action: "update", target: NEW, image: "evil" }), { action: "update", target: NEW });
  for (const bad of [{ action: "update", target: "latest" }, { action: "update" }, { action: "run" }, null, []]) assert.equal(u.parseUpdateRequest(bad), null);
  const at = "2027-01-01T10:00:00.500Z", s = { run: { startedAt: "2027-01-01T10:00:00Z" }, checkedAt: "2027-01-01T09:00:00Z" };
  assert.ok(u.requestAnswered(s, { action: "update", requestedAt: at })); assert.ok(!u.requestAnswered(s, { action: "check", requestedAt: at }));
});
test("Suche ohne Treffer wird bestätigt, aber nur nach eigener, fehlerfreier Suche", () => {
  const search = { action: "check", requestedAt: "2027-01-02T11:18:00.500Z" }, r = revision => ({ revision, created: null });
  const s = { installed: r(OLD), available: r(OLD), checkedAt: "2027-01-02T11:18:00Z", checkError: null, run: null };
  assert.ok(u.searchFoundNothing(s, search)); assert.ok(u.searchFoundNothing({ ...s, run: { state: "success" } }, search));
  assert.ok(!u.searchFoundNothing(s, null), "ohne Klick keine Meldung"); assert.ok(!u.searchFoundNothing(null, search));
  for (const other of [{ checkedAt: "2027-01-02T11:17:59Z" }, { available: r(NEW) }, { checkError: "x" }, { run: { state: "incomplete" } }, { run: { state: "running" } }]) assert.ok(!u.searchFoundNothing({ ...s, ...other }, search), JSON.stringify(other));
});
test("nur Administratoren, mit Ursprungsprüfung und ohne Docker-Zugriff des Portals", () => {
  const route = read("src/app/api/workforce/update/route.ts");
  assert.match(route, /GET[\s\S]*?\{ admin: true, system: true \}/); assert.match(route, /POST[\s\S]*?\{ admin: true, system: true, write: true \}/); assert.match(route, /readSystemHalt\(true\)/);
  for (const f of ["compose.yaml", "compose.workforce.yaml"]) assert.doesNotMatch(read(f), /docker\.sock/);
  assert.doesNotMatch(read("src/lib/system-update-server.ts") + route, /child_process|docker\.sock/);
  assert.match(read("src/components/workforce-settings.tsx"), /id: "update", label: "Update"/);
});
