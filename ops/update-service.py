#!/usr/bin/env python3
"""Update-Dienst: führt Updates aus, die Administratoren im Portal anstoßen (System Setup › Update).

  python3 ops/update-service.py install [name]    # einrichten; ohne Name alle Installationen dieses Ordners
  python3 ops/update-service.py uninstall [name]  # entfernen (bleibt entfernt, auch nach `update`)
  python3 ops/update-service.py status            # Stand aller eingerichteten Installationen

Das Portal hat keinen Zugriff auf Docker. Es legt nur `update-request.json` in sein Datenverzeichnis; systemd
startet daraufhin diesen Dienst. Er kennt genau zwei Aufträge (nach Updates suchen, das offizielle Update
ausführen) und nimmt vom Portal weder Befehle noch Image-Namen an. Den Stand schreibt er als
`update-status.json` zurück. Das Datenverzeichnis gehört dem Container und gilt als nicht vertrauenswürdig:
Dateien darin werden nie über symbolische Links gelesen oder geschrieben.

Zwei Arten von Installationen:
  instance-<name>  Komplettinstallation (ops/workforce-instance.sh): Portal und Kern-Workflows
  addon            Portal zu einer vorhandenen Workforce (ops/deploy.sh): nur das Portal, n8n bleibt unberührt
"""
import fcntl
import json
import os
import re
import secrets
import shutil
import stat
import subprocess
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
XFORCE_HOME = Path(os.environ.get("XFORCE_HOME", "/opt/xforce-instances"))
STATE_HOME = Path(os.environ.get("XFORCE_UPDATE_STATE", "/var/lib/ai-xforce-update"))
UNIT_DIR = Path(os.environ.get("XFORCE_UNIT_DIR", "/etc/systemd/system"))
LOCK = Path(os.environ.get("XFORCE_UPDATE_LOCK", "/run/lock/ai-xforce-update.lock"))
PG_IMAGE = os.environ.get("XFORCE_UPDATE_PG_IMAGE", "postgres:18-alpine")  # pg_dump sichert auch ältere Server
REQUEST, STATUS = "update-request.json", "update-status.json"
REQUEST_MAX_AGE = 600  # Sekunden; ein liegengebliebener Auftrag startet nicht Stunden später
KEEP_BACKUPS, KEEP_HISTORY, MAX_CHANGES = 3, 10, 30
FREE_BYTES = 2 * 1024 ** 3
NAME = re.compile(r"^[a-z][a-z0-9-]{1,30}$")
SHA = re.compile(r"^[0-9a-f]{40}$")


class UpdateError(Exception):
    """Meldung, die Administratoren im Portal sehen; technische Einzelheiten stehen im Journal."""


class CommandError(RuntimeError):
    """Fehlgeschlagener Befehl mit seiner Fehlerausgabe, um die Ursache benennen zu können."""
    def __init__(self, text, stderr=""):
        super().__init__(text)
        self.stderr = stderr


def log(text):
    print(text, flush=True)


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def run(cmd, *, env=None, timeout=900, cwd=None, stdout=None, quiet=False):
    """Führt einen Befehl aus; Ausgabe als Text, Fehlerausgabe ins Journal."""
    full = {**os.environ, **(env or {})}
    try:
        done = subprocess.run([str(c) for c in cmd], env=full, cwd=cwd, timeout=timeout, stdin=subprocess.DEVNULL,
                              stdout=stdout or subprocess.PIPE, stderr=subprocess.PIPE)
    except subprocess.TimeoutExpired:
        raise RuntimeError(f"Zeitüberschreitung: {cmd[0]} {cmd[1] if len(cmd) > 1 else ''}")
    if done.returncode:
        if not quiet:
            log(f"Fehler ({done.returncode}) bei {cmd[0]}: {done.stderr.decode(errors='replace')[-2000:].strip()}")
        raise CommandError(f"{cmd[0]} endete mit {done.returncode}", done.stderr.decode(errors="replace"))
    return "" if stdout else done.stdout.decode(errors="replace").strip()


# --- Dateien im Datenverzeichnis des Portals (nicht vertrauenswürdig) ---

def read_untrusted(path, limit=4096):
    """Liest nur eine gewöhnliche, kleine Datei; folgt keinem Link und blockiert nicht an einer FIFO."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    except OSError:
        return None
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_size > limit:
            return None
        return os.read(fd, limit + 1)
    finally:
        os.close(fd)


def write_untrusted(directory, name, text):
    """Schreibt über einen neuen Dateideskriptor und benennt um: ein untergeschobener Link wird ersetzt, nie verfolgt."""
    temp = Path(directory) / f".{name}.{secrets.token_hex(8)}"
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600)
    try:
        os.write(fd, text.encode())
        os.fchmod(fd, 0o644)  # der Portal-Benutzer liest mit; enthält keine Geheimnisse
    finally:
        os.close(fd)
    os.rename(temp, Path(directory) / name)


def take_request(directory):
    """Nimmt den Auftrag entgegen und entfernt ihn sofort, damit er genau einmal läuft."""
    path = Path(directory) / REQUEST
    raw = read_untrusted(path)
    try:
        os.unlink(path)
    except IsADirectoryError:
        os.rename(path, Path(directory) / f".{REQUEST}.{secrets.token_hex(8)}")
    except FileNotFoundError:
        return None
    return parse_request(raw, time.time())


def parse_request(raw, clock):
    try:
        value = json.loads(raw)
        action, requested = value["action"], value["requestedAt"]
        age = clock - datetime.fromisoformat(requested.replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError, KeyError, AttributeError):
        return None
    if action not in ("check", "update") or not -60 <= age <= REQUEST_MAX_AGE:
        return None
    if action == "check":
        return {"action": "check"}
    target, by = value.get("target"), value.get("requestedBy")
    if not isinstance(target, str) or not SHA.match(target):
        return None
    by = re.sub(r"[\x00-\x1f\x7f]", " ", by).strip()[:80] if isinstance(by, str) else ""
    return {"action": "update", "target": target, "requestedAt": requested[:40], "requestedBy": by or "Administrator"}


# --- Installationen ---

class Target:
    def __init__(self, ident):
        self.id = ident
        self.full = ident.startswith("instance-")
        self.name = ident[len("instance-"):] if self.full else ""
        if self.full:
            if not NAME.match(self.name):
                raise UpdateError("Ungültiger Name der Installation.")
            self.dir = XFORCE_HOME / self.name
            self.compose_cmd = ["docker", "compose", "--project-directory", REPO, "-f", REPO / "compose.workforce.yaml",
                                "--env-file", self.dir / ".env"]
            self.env = {}
        elif ident == "addon":
            self.dir = REPO
            self.compose_cmd = ["docker", "compose", "--env-file", ".env", "-f", "compose.yaml"]
            for extra in self._env("PORTAL_COMPOSE_OVERRIDE").split(":"):
                if extra:
                    self.compose_cmd += ["-f", extra]
            self.env = {"IMAGE_TAG": "latest"}  # wie ops/deploy.sh ohne Versionsangabe
        else:
            raise UpdateError("Unbekannte Installation.")
        self.unit = f"ai-xforce-update-{ident}"
        self.state_file = STATE_HOME / f"{ident}.json"

    def _env(self, key):
        value = ""
        for line in (self.dir / ".env").read_text().splitlines():
            if line.startswith(key + "="):
                value = line.split("=", 1)[1].strip().strip("'\"")
        return value

    def compose(self, *args, **kw):
        return run([*self.compose_cmd, *args], env=self.env, cwd=REPO, **kw)

    def image(self):
        return json.loads(self.compose("config", "--format", "json"))["services"]["portal"]["image"]

    def container(self):
        ident = self.compose("ps", "-a", "-q", "portal").splitlines()
        if not ident:
            raise UpdateError("Der Portal-Container wurde nicht gefunden.")
        return json.loads(run(["docker", "inspect", ident[0]]))[0]

    def volume(self):
        for mount in self.container()["Mounts"]:
            if mount.get("Destination") == "/app/data":
                return Path(mount["Source"])
        raise UpdateError("Das Datenverzeichnis des Portals wurde nicht gefunden.")


def targets(name=None):
    if name:
        found = [f"instance-{name}"] if name != "addon" else ["addon"]
    else:
        found = [f"instance-{p.parent.name}" for p in sorted(XFORCE_HOME.glob("*/.env")) if NAME.match(p.parent.name)]
        if (REPO / ".env").is_file():
            found.insert(0, "addon")
    out = [Target(f) for f in found]
    for t in out:
        if not (t.dir / ".env").is_file():
            raise UpdateError(f"{t.dir}/.env fehlt; diese Installation gibt es nicht.")
    return out


def load_state(target):
    try:
        return json.loads(target.state_file.read_text())
    except (FileNotFoundError, ValueError):
        return {}


def save_state(target, state):
    STATE_HOME.mkdir(parents=True, exist_ok=True, mode=0o700)
    temp = target.state_file.with_suffix(".tmp")
    temp.write_text(json.dumps(state, ensure_ascii=False, indent=1))
    temp.replace(target.state_file)


def publish(target, state, volume):
    """Stand sichern und dem Portal zeigen."""
    save_state(target, state)
    view = {k: state.get(k) for k in ("installed", "available", "changes", "checkedAt", "checkError", "pinned", "run", "history")}
    write_untrusted(volume, STATUS, json.dumps({"version": 1, "mode": "full" if target.full else "portal", **view}, ensure_ascii=False))


# --- Versionen ---

def release(labels):
    labels = labels or {}
    revision, created = labels.get("org.opencontainers.image.revision"), labels.get("org.opencontainers.image.created")
    if not isinstance(revision, str) or not SHA.match(revision):
        return None
    return {"revision": revision, "created": created if isinstance(created, str) else None}


def image_release(image):
    return release((json.loads(run(["docker", "image", "inspect", image]))[0].get("Config") or {}).get("Labels"))


def registry_problem(image, stderr):
    """Häufige Ursachen mit dem passenden Befehl nennen; der Dienst läuft als root und braucht dessen Anmeldung."""
    first = image.split("/")[0]
    host = first if "/" in image and ("." in first or ":" in first) else "docker.io"
    if re.search(r"\b(401|403)\b|unauthorized|denied|failed to authorize", stderr, re.I):
        return f"Der Server ist bei {host} nicht angemeldet oder das Zugangstoken ist abgelaufen. Im Terminal als root: docker login {host}"
    if re.search(r"not a docker command|unknown command|unknown shorthand", stderr, re.I):
        return "Auf dem Server fehlt das Docker-Paket buildx. Im Terminal als root: apt-get install docker-buildx-plugin"
    return f"Die verfügbare Version ließ sich bei {host} nicht abfragen (Einzelheiten im Journal des Servers)."


def remote_labels(image):
    """Labels des veröffentlichten Images, ohne es zu laden (eine Plattform oder Liste je Plattform)."""
    try:
        value = json.loads(run(["docker", "buildx", "imagetools", "inspect", image, "--format", "{{json .Image}}"], timeout=120))
    except (RuntimeError, ValueError) as error:
        raise UpdateError(registry_problem(image, getattr(error, "stderr", "")))
    if "config" not in value:
        value = value.get("linux/amd64") or next((v for v in value.values() if isinstance(v, dict) and "config" in v), {})
    return (value.get("config") or {}).get("Labels") or {}


def pr_titles(commits):
    """Titel der übernommenen Pull Requests, neueste zuerst."""
    out = []
    for commit in commits:
        lines = [l.strip() for l in commit["commit"]["message"].splitlines()]
        if re.match(r"^Merge pull request #\d+ ", lines[0]):
            title = next((l for l in lines[1:] if l), "")
        elif re.search(r" \(#\d+\)$", lines[0]):
            title = re.sub(r" \(#\d+\)$", "", lines[0])
        else:
            continue
        if title:
            out.append({"title": title[:200], "date": commit["commit"]["committer"]["date"]})
    return out[::-1][:MAX_CHANGES]


def changes(source, old, new):
    match = re.match(r"^https://github\.com/([\w.-]+/[\w.-]+?)(?:\.git)?$", source or "")
    if not match or not old or old == new:
        return []
    request = urllib.request.Request(f"https://api.github.com/repos/{match[1]}/compare/{old}...{new}",
                                     headers={"Accept": "application/vnd.github+json", "User-Agent": "ai-xforce-update"})
    with urllib.request.urlopen(request, timeout=20) as response:
        return pr_titles(json.load(response).get("commits", []))


def refresh(target, state):
    """Installierte und verfügbare Version neu bestimmen. Fehler stehen danach in `checkError`."""
    state["checkedAt"], state["checkError"] = now(), None
    try:
        container = target.container()
        installed, before = image_release(container["Image"]), state.get("installed")
        if before and installed and before["revision"] != installed["revision"]:  # nicht über diesen Dienst gewechselt
            add_history(state, {"at": container["State"]["StartedAt"][:19] + "Z", "by": "Terminal", "release": installed, "result": "success"})
        state["installed"] = installed
        image = target.image()
        tag = image.rsplit(":", 1)[-1]
        state["pinned"] = None if tag == "latest" else tag[:60]
        labels = remote_labels(image)
        available = release(labels)
        if not available:
            raise UpdateError("Das veröffentlichte Image nennt keine Version.")
        span = [installed and installed["revision"], available["revision"]]
        if state.get("changesFor") != span:
            state["changes"], state["changesFor"] = [], None
            try:
                state["changes"] = changes(labels.get("org.opencontainers.image.source"), *span)
                state["changesFor"] = span
            except (OSError, ValueError, KeyError) as error:
                log(f"Änderungsliste nicht verfügbar: {error}")
        state["available"] = available
    except (UpdateError, RuntimeError) as error:
        state["checkError"] = str(error) if isinstance(error, UpdateError) else "Die Versionen ließen sich nicht prüfen (Einzelheiten im Journal des Servers)."


def add_history(state, entry):
    state["history"] = [entry, *state.get("history", [])][:KEEP_HISTORY]


# --- Update ---

def backup(target):
    folder = target.dir / "backups"
    folder.mkdir(mode=0o700, exist_ok=True)
    folder.chmod(0o700)
    need = FREE_BYTES
    if target.full:
        size = target.compose("exec", "-T", "postgres", "psql", "-XAtU", "bootstrap", "-d", "postgres", "-c",
                              "select pg_database_size('portal') + pg_database_size('n8n')")
        need += int(size)
    if shutil.disk_usage(folder).free < need:
        raise UpdateError(f"Zu wenig freier Speicherplatz auf dem Server (nötig sind etwa {need / 1024 ** 3:.0f} GB).")
    stamp, files = datetime.now().strftime("%Y%m%d-%H%M%S"), []
    try:
        for database in ("portal", "n8n") if target.full else ("portal",):
            path = folder / f"update-{stamp}-{database}.dump"
            files.append(path)
            with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as out:
                if target.full:
                    target.compose("exec", "-T", "postgres", "pg_dump", "-U", "bootstrap", "-Fc", database, stdout=out, timeout=1800)
                else:
                    dump_external(target, out)
            if path.stat().st_size < 100:
                raise RuntimeError("leere Sicherung")
    except (RuntimeError, OSError, ValueError, KeyError) as error:
        log(f"Sicherung: {error}")
        for path in files:
            path.unlink(missing_ok=True)
        raise UpdateError("Die Datenbank ließ sich nicht sichern.")
    stamps = sorted({p.name[7:22] for p in folder.glob("update-*.dump")})
    for old in stamps[:-KEEP_BACKUPS]:
        for path in folder.glob(f"update-{old}-*.dump"):
            path.unlink()
    log(f"Sicherung: {folder}/update-{stamp}-*.dump")


def dump_external(target, out):
    """Portal-Schema über das Netzwerk des Portal-Containers sichern; die Adresse steht nur in der Umgebung."""
    raw = read_untrusted(target.volume() / "portal-config.json", 65536)
    url = json.loads(raw or b"null")["databaseUrl"]
    if not isinstance(url, str) or not url.startswith("postgresql://"):
        raise ValueError("keine Datenbankadresse")
    run(["docker", "run", "--rm", "--network", "container:" + target.container()["Id"], "-e", "XFORCE_DB_URL", PG_IMAGE,
         "sh", "-c", 'exec pg_dump -Fc --schema=ai_portal -d "$XFORCE_DB_URL"'], env={"XFORCE_DB_URL": url}, stdout=out, timeout=1800)


def load(target, image, revision):
    """Neues Image holen; bei Komplettinstallationen den Ordner auf genau denselben Stand bringen."""
    try:
        target.compose("pull", "-q", "portal", timeout=1800)
    except RuntimeError:
        raise UpdateError("Die neue Version ließ sich nicht laden.")
    got = image_release(image)
    if not got or got["revision"] != revision:
        raise UpdateError("Inzwischen ist eine andere Version veröffentlicht. Bitte neu suchen und noch einmal starten.")
    if not target.full:
        return
    git = ["git", "-C", REPO]
    try:
        run([*git, "fetch", "-q", "origin", revision], timeout=300)
        run([*git, "merge", "-q", "--ff-only", revision])
    except RuntimeError:
        raise UpdateError(f"Der Programmordner {REPO} ließ sich nicht aktualisieren (eigene Änderungen darin?).")


def start_portal(target):
    target.compose("up", "-d", "--no-deps", "--wait", "--wait-timeout", "240", "portal", timeout=400)


def instance_script(target, command):
    run(["bash", REPO / "ops/workforce-instance.sh", command, target.name], env={"XFORCE_SKIP_PULL": "1", "XFORCE_HOME": str(XFORCE_HOME)},
        cwd=REPO, timeout=2400, stdout=sys.stderr)


def check_portal(target):
    run(["docker", "exec", target.container()["Id"], "node", "-e",
         "fetch('http://127.0.0.1:3000/login').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"], timeout=60)


def update(target, state, volume, request):
    names = ["backup", "load", "restart", *(["workflows"] if target.full else []), "check"]
    current = {"state": "running", "target": request["target"], "by": request["requestedBy"], "startedAt": now(), "finishedAt": None,
               "message": None, "steps": [{"id": n, "state": "waiting"} for n in names]}
    state["run"], changed = current, False

    def step(name, value="running"):
        next(s for s in current["steps"] if s["id"] == name)["state"] = value
        publish(target, state, volume)

    def finish(result, message=None):
        for s in current["steps"]:
            s["state"] = {"waiting": "skipped", "running": "failed"}.get(s["state"], s["state"])
        current.update(state=result, message=message, finishedAt=now())
        log(f"Ergebnis: {result} {message or ''}")

    publish(target, state, volume)
    try:
        refresh(target, state)
        if state["checkError"]:
            raise UpdateError(state["checkError"])
        wanted = state["available"]
        if wanted["revision"] != request["target"]:
            raise UpdateError("Inzwischen gibt es eine neuere Version. Bitte ansehen und noch einmal starten.")
        image, old = target.image(), target.container()["Image"]
        step("backup"); backup(target); step("backup", "done")
        step("load")
        try:
            load(target, image, request["target"])
        except (UpdateError, RuntimeError):
            run(["docker", "tag", old, image])  # ein späterer Neustart soll nicht unbemerkt die neue Version nehmen
            raise
        step("load", "done")
        changed = True
        step("restart")
        try:
            start_portal(target)
        except RuntimeError:
            log("Neues Portal startet nicht; stelle die vorige Version wieder her")
            try:
                run(["docker", "tag", old, image])
                start_portal(target)
                finish("rolled_back", "Das neue Portal ist nicht gestartet." + (" Die Kern-Workflows wurden nicht verändert." if target.full else ""))
            except RuntimeError:
                finish("broken", "Weder die neue noch die vorige Version startet. Bitte auf dem Server prüfen.")
        else:
            state["installed"] = wanted
            step("restart", "done")
            problem = None
            if target.full:
                step("workflows")
                try:
                    instance_script(target, "update"); step("workflows", "done")
                except RuntimeError:
                    problem = "Das neue Portal läuft, aber die Kern-Workflows sind nicht vollständig aktualisiert."
            if not problem:
                step("check")
                try:
                    instance_script(target, "check") if target.full else check_portal(target)
                    step("check", "done")
                except RuntimeError:
                    problem = "Die neue Version ist installiert, aber eine Prüfung ist fehlgeschlagen."
            finish("incomplete" if problem else "success", problem)
            prune = REPO / "ops/prune-portal-images.sh"
            if not problem and prune.is_file():
                run(["bash", prune, target.container()["Id"], REPO], quiet=True)
    except UpdateError as error:
        finish("failed", f"{str(error).rstrip('.')}. Es wurde nichts verändert.")
    except Exception as error:  # ein laufendes Update darf im Portal nie hängen bleiben
        log(f"Unerwarteter Fehler: {type(error).__name__}: {error}")
        if current["state"] == "running":
            if changed:
                finish("incomplete", "Das Update ist abgebrochen. Bitte auf dem Server prüfen (Einzelheiten im Journal).")
            else:
                finish("failed", "Das Update ließ sich nicht vorbereiten (Einzelheiten im Journal des Servers). Es wurde nichts verändert.")
    add_history(state, {"at": current["startedAt"], "by": request["requestedBy"], "result": current["state"],
                        "release": state["available"] if state.get("available") and state["available"]["revision"] == request["target"] else {"revision": request["target"], "created": None}})
    refresh(target, state)
    publish(target, state, volume)


def service(ident):
    target = Target(ident)
    state, volume = load_state(target), target.volume()
    request = take_request(volume)
    if (state.get("run") or {}).get("state") == "running":  # systemd startet je Installation nur einen Lauf
        state["run"].update(state="incomplete", finishedAt=now(), message="Das Update wurde unterbrochen. Bitte prüfen und erneut versuchen.")
        for s in state["run"]["steps"]:
            s["state"] = {"waiting": "skipped", "running": "failed"}.get(s["state"], s["state"])
    LOCK.parent.mkdir(parents=True, exist_ok=True)
    with open(LOCK, "w") as handle:  # mehrere Installationen teilen sich Ordner und Docker
        fcntl.flock(handle, fcntl.LOCK_EX)
        if request and request["action"] == "update":
            update(target, state, volume, request)
        else:
            refresh(target, state)
            publish(target, state, volume)
    return state


# --- Einrichtung ---

def units(target, volume):
    script = Path(__file__).resolve()
    return {
        f"{target.unit}.service": f"""[Unit]
Description=AI-XForce Update ({target.id})
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
Environment=HOME={Path.home()}
Environment=XFORCE_HOME={XFORCE_HOME}
ExecStart=/usr/bin/env python3 "{script}" run {target.id}
TimeoutStartSec=7200
""",
        f"{target.unit}.path": f"""[Unit]
Description=AI-XForce Update-Auftrag aus dem Portal ({target.id})

[Path]
PathExists={volume}/{REQUEST}

[Install]
WantedBy=multi-user.target
""",
        f"{target.unit}.timer": f"""[Unit]
Description=AI-XForce täglich nach Updates suchen ({target.id})

[Timer]
OnCalendar=*-*-* 05:00
RandomizedDelaySec=2h
Persistent=true

[Install]
WantedBy=timers.target
""",
    }


def install(name, auto):
    if not auto and os.geteuid() != 0:
        raise UpdateError("Bitte als root ausführen.")
    found = targets(name)
    if not found:
        raise UpdateError("Keine Installation gefunden.")
    for target in found:
        state = load_state(target)
        if auto and state.get("disabled"):
            continue
        state.pop("disabled", None)
        save_state(target, state)
        for file, text in units(target, target.volume()).items():
            (UNIT_DIR / file).write_text(text)
        run(["systemctl", "daemon-reload"])
        run(["systemctl", "enable", "--now", f"{target.unit}.path", f"{target.unit}.timer"])
        if auto:
            run(["systemctl", "start", "--no-block", f"{target.unit}.service"])
            log(f"Update-Dienst aktiv: {target.id} (Portal: System Setup › Update)")
            continue
        run(["systemctl", "start", f"{target.unit}.service"], timeout=600)
        describe(target)


def uninstall(name):
    for target in targets(name):
        run(["systemctl", "disable", "--now", f"{target.unit}.path", f"{target.unit}.timer"], quiet=True)
        for suffix in ("service", "path", "timer"):
            (UNIT_DIR / f"{target.unit}.{suffix}").unlink(missing_ok=True)
        run(["systemctl", "daemon-reload"])
        (target.volume() / STATUS).unlink(missing_ok=True)
        save_state(target, {**load_state(target), "disabled": True})
        log(f"Update-Dienst entfernt: {target.id}")


def describe(target):
    state = load_state(target)
    short = lambda r: f"{r['revision'][:7]} ({(r['created'] or '')[:10]})" if r else "unbekannt"
    log(f"{target.id}: installiert {short(state.get('installed'))}, verfügbar {short(state.get('available'))}")
    if state.get("checkError"):
        log(f"  HINWEIS: {state['checkError']}")
    log(f"  Protokoll: journalctl -u {target.unit}.service")


def main(args):
    auto = "--auto" in args
    args = [a for a in args if a != "--auto"]
    command, name = (args + ["", ""])[:2]
    if command == "run" and name:
        service(name)
    elif command == "install":
        install(name or None, auto)
    elif command == "uninstall":
        uninstall(name or None)
    elif command == "status":
        for target in targets(name or None):
            describe(target) if (UNIT_DIR / f"{target.unit}.service").is_file() else log(f"{target.id}: Update-Dienst nicht eingerichtet")
    else:
        raise UpdateError("Befehl: install|uninstall|status [name]")


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except (UpdateError, RuntimeError) as error:
        sys.exit(f"FEHLER: {error}")
