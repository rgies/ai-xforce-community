/**
 * „Neural Core“: räumliche Punktkugel der mobilen Startseite, aus dem Übergabepaket „Smart Assistant“ (runtime/neural-core.js).
 * Canvas mit Perspektivprojektion, höchstens 30 Bilder je Sekunde; ruht bei verdecktem Tab, außerhalb des Bildschirms und bei
 * „Bewegung reduzieren“ (dann Standbild). Kein Mikrofon- und kein Netzzugriff: Den Pegel (0–1) reicht die Aufnahme herein.
 *
 * Gegenüber der Vorlage: Alles skaliert mit der Kugel (sie schrumpft neben einer Antwort), und Drehung, Farbe und Ausschlag
 * laufen beim Zustandswechsel weich weiter, statt zu springen.
 */
export type CoreState = "idle" | "listen" | "transcribe" | "route" | "speak" | "confirm" | "success" | "error";
export type NeuralCore = { setState: (next: CoreState) => void; setLevel: (next: number | null) => void; destroy: () => void };

type Point = { x: number; y: number; z: number; s: number; a: number };
type Look = { glow: readonly [number, number, number]; amplitude: number; speed: number; wobble: number };
/** Entwurfsmaß: In dieser Höhe ist R = 96 und jede Strichstärke wie in der Vorlage. */
const DESIGN_HEIGHT = 270, COUNT = 218, PHI = Math.PI * (3 - Math.sqrt(5)), FRAME_MS = 33;
const seed = (i: number) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const listening = (s: CoreState) => s === "listen" || s === "speak";
const working = (s: CoreState) => s === "route" || s === "transcribe";

/** Zielwerte je Zustand; `level` (0–1) nur, solange ein echter Pegel vorliegt. */
export function coreLook(state: CoreState, level: number | null): Look {
  const active = listening(state), busy = working(state);
  return {
    glow: state === "confirm" ? [244, 120, 54] : state === "success" ? [110, 224, 210] : state === "error" ? [218, 115, 130] : [53, 156, 235],
    amplitude: active ? level === null ? .1 : .023 + level * .085 : busy ? .058 : .023,
    speed: busy ? .48 : active ? .25 : .12, wobble: active ? 3 : 1.4,
  };
}
/** Punkte gleichmäßig auf der Kugel (goldener Winkel), je Punkt höchstens zwei kurze Verbindungen. */
export function coreMesh(): { points: Point[]; edges: [number, number][] } {
  const points = Array.from({ length: COUNT }, (_, i) => {
    const y = 1 - 2 * (i + .5) / COUNT, r = Math.sqrt(1 - y * y), a = i * PHI;
    return { x: r * Math.cos(a), y, z: r * Math.sin(a), s: seed(i), a: seed(i + 800) * Math.PI * 2 };
  });
  const edges: [number, number][] = [];
  for (let i = 0; i < COUNT; i++) {
    const near: { j: number; dist: number }[] = [];
    for (let j = i + 1; j < COUNT; j++) {
      const v = points[i], w = points[j], dist = (v.x - w.x) ** 2 + (v.y - w.y) ** 2 + (v.z - w.z) ** 2;
      if (dist < .082) near.push({ j, dist });
    }
    near.sort((a, b) => a.dist - b.dist).slice(0, 2).forEach(n => edges.push([i, n.j]));
  }
  return { points, edges };
}

export function mountNeuralCore(canvas: HTMLCanvasElement, initial: CoreState): NeuralCore {
  const context = canvas.getContext("2d");
  if (!context) return { setState() {}, setLevel() {}, destroy() {} };
  const ctx = context, { points, edges } = coreMesh(), media = window.matchMedia("(prefers-reduced-motion: reduce)");
  let state = initial, level: number | null = null, width = 0, height = 0, ratio = 1;
  let last = 0, time = 0, yaw = .6, wobble = 0, frame = 0, onScreen = true, destroyed = false;
  let look = coreLook(state, level), glow = [...look.glow], amplitude = look.amplitude, loudness = 0;

  function draw() {
    if (width <= 0 || height <= 0) return;
    // In Entwurfseinheiten zeichnen: Höhe immer 270, die Breite folgt dem Seitenverhältnis (schmal: nach der Breite).
    const scale = Math.min(height / DESIGN_HEIGHT, width / 315), W = width / scale, H = height / scale;
    ctx.setTransform(ratio * scale, 0, 0, ratio * scale, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // Klein dargestellt würden Haarlinien und Punkte verschwinden: etwas kräftiger zeichnen.
    const bold = Math.min(2, Math.max(1, .75 / scale));
    const cx = W / 2, cy = H / 2, R = Math.min(W * .305, H * .355), t = media.matches ? 0 : time;
    const active = listening(state), busy = working(state), warm = state === "confirm", done = state === "success", error = state === "error";
    const tint = (alpha: number) => `rgba(${glow.map(Math.round).join(",")},${alpha})`;

    const halo = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.min(R * 1.65, H / 2));
    halo.addColorStop(0, tint(.26)); halo.addColorStop(.48, tint(.13)); halo.addColorStop(1, tint(0));
    ctx.fillStyle = halo; ctx.fillRect(0, 0, W, H);

    ctx.save(); ctx.translate(cx, cy);
    [1.32, 1.5].forEach((ring, i) => {
      ctx.beginPath(); ctx.setLineDash(i ? [2, 8] : []); ctx.strokeStyle = i ? "#80cdf421" : "#77caff24";
      ctx.lineWidth = .65 * bold; ctx.arc(0, 0, Math.min(R * ring, H / 2 - 1), 0, Math.PI * 2); ctx.stroke();
    });
    ctx.setLineDash([]);
    for (let i = 0; i < 38; i++) {
      const a = i * PHI + t * .025, r = R * (1.34 + .28 * seed(i + 250));
      ctx.beginPath(); ctx.fillStyle = i % 13 === 0 ? "#ffb475a5" : `rgba(139,233,255,${.1 + seed(i + 12) * .36})`;
      ctx.arc(Math.cos(a) * r, Math.sin(a) * r * .87, .55 + seed(i + 300), 0, Math.PI * 2); ctx.fill();
    }
    for (let j = 0; j < 3; j++) {
      const flat = R * (.36 + j * .11), a = t * (.5 + j * .23) + j * 2;
      ctx.save(); ctx.rotate((j - 1) * .86 + t * .09); ctx.beginPath(); ctx.ellipse(0, 0, R * 1.38, flat, 0, 0, Math.PI * 2);
      ctx.strokeStyle = j === 1 ? "#8be9ff46" : "#397fb347"; ctx.lineWidth = (j === 1 ? 1.15 : .65) * bold; ctx.stroke();
      ctx.shadowBlur = 10; ctx.shadowColor = j === 2 ? "#f47836" : "#8be9ff"; ctx.fillStyle = j === 2 ? "#ffb475" : "#c3f6ff";
      ctx.beginPath(); ctx.arc(Math.cos(a) * R * 1.38, Math.sin(a) * flat, (j === 2 ? 2.35 : 1.9) * bold, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
    ctx.restore();

    const sphere = ctx.createRadialGradient(cx - R * .24, cy - R * .3, R * .04, cx, cy, R * 1.04);
    sphere.addColorStop(0, tint(.36)); sphere.addColorStop(.48, "rgba(39,93,135,.38)"); sphere.addColorStop(.84, "rgba(8,27,43,.84)"); sphere.addColorStop(1, "rgba(74,169,224,.29)");
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = sphere; ctx.fill();

    const pitch = .22 + .13 * Math.sin(t * .12), c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const projected = points.map(p => {
      const x = p.x * c + p.z * s, z = -p.x * s + p.z * c, y = p.y * cp - z * sp, depth = p.y * sp + z * cp;
      const swell = R * (1 + amplitude * Math.sin(wobble + p.a + 3 * p.y)) / (1 - depth * .15);
      return { x: cx + x * swell, y: cy + y * swell, z: depth, s: p.s };
    });
    for (const [a, b] of edges) {
      const u = projected[a], v = projected[b], depth = (u.z + v.z + 2) / 4;
      ctx.strokeStyle = `rgba(104,207,255,${.04 + depth * .23})`; ctx.lineWidth = (.45 + depth * .4) * bold;
      ctx.beginPath(); ctx.moveTo(u.x, u.y); ctx.lineTo(v.x, v.y); ctx.stroke();
    }
    for (const p of [...projected].sort((a, b) => a.z - b.z)) {
      const depth = (p.z + 1) / 2, color = p.s > .965 || warm && p.s > .8 ? "255,180,117" : "139,233,255";
      ctx.fillStyle = `rgba(${color},${.16 + depth * .68})`; ctx.beginPath();
      ctx.arc(p.x, p.y, (.55 + 1.15 * depth + (p.s > .965 ? .5 : 0)) * Math.min(bold, 1.3), 0, Math.PI * 2); ctx.fill();
      if (depth > .78 && p.s > .7) { ctx.fillStyle = `rgba(${color},.1)`; ctx.beginPath(); ctx.arc(p.x, p.y, 3.8, 0, Math.PI * 2); ctx.fill(); }
    }

    ctx.lineCap = ctx.lineJoin = "round";
    if (done || warm || error) {
      ctx.save(); ctx.translate(cx, cy); ctx.strokeStyle = done ? "#b5ffee" : warm ? "#fff0dd" : "#ffdadf"; ctx.lineWidth = 2.8 * bold; ctx.beginPath();
      if (bold > 1) ctx.scale(1.25, 1.25);
      if (done) { ctx.moveTo(-21, 0); ctx.lineTo(-7, 14); ctx.lineTo(24, -17); }
      else if (warm) { ctx.rect(-10, -4, 20, 16); ctx.moveTo(-6, -4); ctx.lineTo(-6, -10); ctx.arc(0, -10, 6, Math.PI, 0); ctx.lineTo(6, -4); }
      else { ctx.moveTo(0, -17); ctx.lineTo(0, 2); ctx.moveTo(0, 10); ctx.lineTo(0, 13); }
      ctx.stroke(); ctx.restore();
      return;
    }
    ctx.strokeStyle = "#c9f8ff"; ctx.globalAlpha = .72; ctx.lineWidth = 2.1 * Math.min(bold, 1.3);
    for (let i = 0; i < 21; i++) {
      const env = (1 - Math.abs(i - 10) / 10) ** .7, x = cx - 42 + i * 4.2;
      const wave = active ? level === null ? .25 + .75 * Math.abs(Math.sin(i * .68 + t * 5) + .28 * Math.cos(t * 7 + i * .37)) : loudness * (.65 + .35 * Math.abs(Math.sin(i * .68 + t * 5)))
        : busy ? .35 + .65 * Math.abs(Math.sin(t * 4 - i * .64)) : .15 + .4 * Math.abs(Math.sin(i * .56 + t * 1.3));
      const h = 3 + env * (active ? 40 : busy ? 25 : 17) * wave;
      ctx.beginPath(); ctx.moveTo(x, cy - h / 2); ctx.lineTo(x, cy + h / 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  const settle = () => { glow = [...look.glow]; amplitude = look.amplitude; };
  function step(seconds: number) {
    const ease = 1 - Math.exp(-seconds * 6), quick = 1 - Math.exp(-seconds * 14);
    look = coreLook(state, level);
    glow = glow.map((v, i) => v + (look.glow[i] - v) * ease);
    amplitude += (look.amplitude - amplitude) * ease; loudness += ((level ?? 0) - loudness) * quick;
    // Winkel aufsummieren statt aus der Zeit zu berechnen: Ein anderes Tempo ändert die Drehung, nicht die Stellung.
    time += seconds; yaw += seconds * look.speed; wobble += seconds * look.wobble;
  }
  const idle = () => destroyed || !onScreen || document.hidden || media.matches;
  function tick(now: number) {
    frame = 0;
    if (idle()) return;
    if (now - last > FRAME_MS) { step(Math.min((now - last) / 1000, .067)); last = now; draw(); }
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (destroyed || !onScreen || document.hidden) return;
    if (media.matches) { settle(); draw(); return; }
    last = performance.now(); frame = requestAnimationFrame(tick);
  }
  function resize() {
    width = canvas.clientWidth; height = canvas.clientHeight; ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio); draw();
  }
  const size = new ResizeObserver(resize), view = new IntersectionObserver(entries => { onScreen = entries[entries.length - 1].isIntersecting; sync(); });
  size.observe(canvas); view.observe(canvas);
  document.addEventListener("visibilitychange", sync); media.addEventListener("change", sync);
  resize(); sync();
  return {
    setState(next) { if (next === state) return; state = next; look = coreLook(state, level); if (media.matches) settle(); draw(); },
    setLevel(next) { level = next === null ? null : Math.max(0, Math.min(1, next || 0)); },
    destroy() { destroyed = true; if (frame) cancelAnimationFrame(frame); size.disconnect(); view.disconnect(); document.removeEventListener("visibilitychange", sync); media.removeEventListener("change", sync); },
  };
}
