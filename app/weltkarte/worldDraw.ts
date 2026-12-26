import { headUrl } from "@/lib/ui/format";

/** Daten und Zeichnen der Weltkarte (ohne React) */

export interface MapPlayer {
  id: string;
  name: string;
  uuid: string | null;
  n: number;
}
export interface Points {
  n: number;
  t: Uint32Array;
  x: Int32Array;
  z: Int32Array;
  y: Int16Array;
  vod: Uint16Array;
  player: Uint8Array;
  dim: Uint8Array;
  /** 1 = gehört zum selben Weg wie der Punkt davor */
  linked: Uint8Array;
  /** erster Punkt je Spieler, am Ende n */
  start: number[];
}
/** Ausschnitt: Blockkoordinate der Mitte und Bildpixel je Block */
export interface View {
  x: number;
  z: number;
  k: number;
}
export type Mode = "heat" | "ways" | "lapse";
export interface Scene {
  mode: Mode;
  dim: number;
  /** ausgewählte Spieler, leer = alle */
  picked: ReadonlySet<number>;
  from: number;
  until: number;
  /** Zeitpunkt im Zeitraffer */
  now: number;
}

const GAP = 330; // s; die meisten Spieler haben jede Minute einen Punkt, der Rest alle fünf
const TAIL = 1800; // s Spur im Zeitraffer
const MAX_SPEED = 45; // Blöcke je s, schneller ist keine Elytra
export const HEAD = 22;

export function parsePoints(buf: ArrayBuffer, n: number, players: number): Points {
  if (buf.byteLength !== n * 18) throw new Error("Karte und Daten passen nicht zusammen");
  const p = {
    n,
    t: new Uint32Array(buf, 0, n),
    x: new Int32Array(buf, 4 * n, n),
    z: new Int32Array(buf, 8 * n, n),
    y: new Int16Array(buf, 12 * n, n),
    vod: new Uint16Array(buf, 14 * n, n),
    player: new Uint8Array(buf, 16 * n, n),
    dim: new Uint8Array(buf, 17 * n, n),
  };
  const linked = new Uint8Array(n);
  const start = new Array<number>(players + 1).fill(n);
  for (let i = n - 1; i >= 0; i--) {
    start[p.player[i]] = i;
    if (!i || p.player[i] !== p.player[i - 1] || p.dim[i] !== p.dim[i - 1]) continue;
    const dt = p.t[i] - p.t[i - 1];
    if (dt <= GAP && Math.hypot(p.x[i] - p.x[i - 1], p.z[i] - p.z[i - 1]) <= MAX_SPEED * dt + 40) linked[i] = 1;
  }
  return { ...p, linked, start };
}

export const playerColor = (i: number) => `hsl(${Math.round(i * 137.5) % 360} 85% 65%)`;

/** letzter Punkt des Spielers bis Zeit t (oder -1) */
export function lastAt(p: Points, player: number, t: number): number {
  let a = p.start[player], b = p.start[player + 1];
  const first = a;
  while (a < b) {
    const m = (a + b) >> 1;
    if (p.t[m] <= t) a = m + 1;
    else b = m;
  }
  return a > first ? a - 1 : -1;
}

/** Wo ein Spieler gerade ist; null = kein Punkt um diese Zeit */
export function placeAt(p: Points, player: number, t: number): { i: number; x: number; z: number } | null {
  const i = lastAt(p, player, t);
  if (i < 0 || t - p.t[i] > GAP) return null;
  const j = i + 1;
  if (j < p.start[player + 1] && p.linked[j]) {
    const f = (t - p.t[i]) / Math.max(1, p.t[j] - p.t[i]);
    return { i, x: p.x[i] + (p.x[j] - p.x[i]) * f, z: p.z[i] + (p.z[j] - p.z[i]) * f };
  }
  return { i, x: p.x[i], z: p.z[i] };
}

const shown = (s: Scene, player: number) => !s.picked.size || s.picked.has(player);

/** Nächster Zeitpunkt ab t mit einem Punkt der gezeigten Spieler (überspringt leere Zeiten) */
export function nextTime(p: Points, s: Scene, t: number): number {
  let best = Infinity;
  for (let pl = 0; pl + 1 < p.start.length; pl++) {
    if (!shown(s, pl)) continue;
    const i = lastAt(p, pl, t);
    if (i >= 0 && t - p.t[i] <= GAP) return t;
    const j = i < 0 ? p.start[pl] : i + 1;
    if (j < p.start[pl + 1]) best = Math.min(best, p.t[j]);
  }
  return best;
}

/** Nächstgelegener gezeigter Punkt unter der Maus, höchstens `reach` Blöcke entfernt */
export function nearest(p: Points, s: Scene, x: number, z: number, reach: number): number {
  let best = -1, d = reach * reach;
  const test = (i: number, px: number, pz: number) => {
    const e = (px - x) ** 2 + (pz - z) ** 2;
    if (e < d) { d = e; best = i; }
  };
  if (s.mode === "lapse") {
    for (let pl = 0; pl + 1 < p.start.length; pl++) {
      const at = shown(s, pl) ? placeAt(p, pl, s.now) : null;
      if (at && p.dim[at.i] === s.dim) test(at.i, at.x, at.z);
    }
    return best;
  }
  for (let i = 0; i < p.n; i++) if (p.dim[i] === s.dim && p.t[i] >= s.from && p.t[i] < s.until && shown(s, p.player[i])) test(i, p.x[i], p.z[i]);
  return best;
}

/** Ausschnitt, der die mittleren 98 % der gezeigten Punkte enthält */
export function fitView(p: Points, s: Scene, w: number, h: number): View {
  const xs: number[] = [], zs: number[] = [];
  for (let i = 0; i < p.n; i++) if (p.dim[i] === s.dim && p.t[i] >= s.from && p.t[i] < s.until && shown(s, p.player[i])) { xs.push(p.x[i]); zs.push(p.z[i]); }
  if (!xs.length) return { x: 0, z: 0, k: 0.15 };
  const span = (a: number[]) => {
    a.sort((u, v) => u - v);
    return [a[Math.floor((a.length - 1) * 0.01)], a[Math.ceil((a.length - 1) * 0.99)]];
  };
  const [x0, x1] = span(xs), [z0, z1] = span(zs);
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, k: Math.min(2, w / (x1 - x0 + 200), h / (z1 - z0 + 200)) };
}

// Heatmap: dunkel → rot → gelb → weiß
const RAMP = Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return [Math.min(255, 70 + 380 * v), Math.max(0, Math.min(255, 420 * v - 110)), Math.max(0, Math.min(255, v < 0.5 ? 90 - 160 * v : 900 * (v - 0.75)))];
});

function heat(g: CanvasRenderingContext2D, p: Points, s: Scene, v: View, w: number, h: number) {
  const CELL = 3;
  const W = Math.ceil(w / CELL), H = Math.ceil(h / CELL);
  const c = new Uint32Array(W * H);
  let max = 1;
  for (let i = 0; i < p.n; i++) {
    if (p.dim[i] !== s.dim || p.t[i] < s.from || p.t[i] >= s.until || !shown(s, p.player[i])) continue;
    const cx = Math.floor(((p.x[i] - v.x) * v.k + w / 2) / CELL), cz = Math.floor(((p.z[i] - v.z) * v.k + h / 2) / CELL);
    if (cx < 0 || cz < 0 || cx >= W || cz >= H) continue;
    const q = ++c[cz * W + cx];
    if (q > max) max = q;
  }
  const im = new ImageData(W, H);
  const top = Math.log(max + 1);
  for (let i = 0; i < c.length; i++) {
    if (!c[i]) continue;
    const [r, gr, b] = RAMP[Math.round(255 * Math.min(1, 0.15 + (0.85 * Math.log(c[i] + 1)) / top))];
    im.data.set([r, gr, b, 255], i * 4);
  }
  const tmp = document.createElement("canvas");
  tmp.width = W;
  tmp.height = H;
  tmp.getContext("2d")!.putImageData(im, 0, 0);
  g.imageSmoothingEnabled = false;
  g.drawImage(tmp, 0, 0, W * CELL, H * CELL);
}

export function grid(g: CanvasRenderingContext2D, v: View, w: number, h: number) {
  const step = [10, 50, 100, 250, 500, 1000, 2500, 5000, 10_000, 25_000].find((n) => n * v.k >= 70) ?? 50_000;
  g.font = "11px ui-monospace, monospace";
  g.lineWidth = 1;
  const line = (n: number, pos: number, vert: boolean) => {
    g.strokeStyle = n === 0 ? "rgb(255 255 255 / 0.4)" : "rgb(255 255 255 / 0.1)";
    g.beginPath();
    if (vert) { g.moveTo(pos, 0); g.lineTo(pos, h); } else { g.moveTo(0, pos); g.lineTo(w, pos); }
    g.stroke();
    g.fillStyle = "rgb(255 255 255 / 0.65)";
    if (vert) g.fillText(`x ${n}`, pos + 4, h - 6);
    else g.fillText(`z ${n}`, 4, pos - 4);
  };
  for (let n = Math.ceil((v.x - w / 2 / v.k) / step) * step; n <= v.x + w / 2 / v.k; n += step) line(n, Math.round((n - v.x) * v.k + w / 2) + 0.5, true);
  for (let n = Math.ceil((v.z - h / 2 / v.k) / step) * step; n <= v.z + h / 2 / v.k; n += step) line(n, Math.round((n - v.z) * v.k + h / 2) + 0.5, false);
}

const heads = new Map<string, HTMLImageElement>();
/** Kopf laden (einmal je Spieler, höchstens so viele wie Spieler auf der Karte) */
export function headImage(p: MapPlayer, onLoad: () => void): HTMLImageElement | null {
  let im = heads.get(p.id);
  if (!im) {
    im = new Image();
    im.onload = onLoad;
    im.src = headUrl(p.uuid ?? undefined, 32, p.id);
    heads.set(p.id, im);
  }
  return im.complete && im.naturalWidth ? im : null;
}

/**
 * Rekonstruierte Oberwelt aus den Minimap-Bildern (~/craftattack-stats/scripts/chat/welt-job.mjs): Kacheln mit 1 Pixel
 * je Block (512 × 512 Blöcke) und eine Übersicht mit 1 Pixel je 8 Blöcke (4096 × 4096 Blöcke je Kachel).
 */
export interface WorldTiles {
  /** vorhandene Kacheln je Stufe als "x_z" */
  one: ReadonlySet<string>;
  eight: ReadonlySet<string>;
  href: (level: 1 | 8, x: number, z: number) => string;
  /** Karte vom Start als Grund (linke obere Ecke x/z, s Blöcke je Bildpunkt) */
  under?: { src: string; x: number; z: number; s: number } | null;
}
/** Waypoint eines Spielers, aus den Minimap-Bildern erkannt (Farbe des Kästchens, erste und letzte Sichtung) */
export interface Waypoint {
  p: string;
  x: number;
  z: number;
  n: number;
  c: string;
  from: string;
  to: string;
}
const TILE = 512;
const tileCache = new Map<string, HTMLImageElement>();
function tileImage(src: string, onLoad: () => void): HTMLImageElement | null {
  let im = tileCache.get(src);
  if (im) {
    tileCache.delete(src); // zuletzt benutzt nach hinten
    tileCache.set(src, im);
  } else {
    im = new Image();
    im.onload = onLoad;
    im.src = src;
    tileCache.set(src, im);
    // höchstens 120 Kacheln im Speicher
    for (const k of tileCache.keys()) {
      if (tileCache.size <= 120) break;
      tileCache.delete(k);
    }
  }
  return im.complete && im.naturalWidth ? im : null;
}
export function world(g: CanvasRenderingContext2D, t: WorldTiles, v: View, w: number, h: number, redraw: () => void) {
  // Unter 1 Bildpunkt je 2 Blöcke reicht die Übersicht
  const level: 1 | 8 = v.k < 0.5 && t.eight.size ? 8 : 1;
  const span = TILE * level, have = level === 8 ? t.eight : t.one;
  const x0 = Math.floor((v.x - w / 2 / v.k) / span), x1 = Math.floor((v.x + w / 2 / v.k) / span);
  const z0 = Math.floor((v.z - h / 2 / v.k) / span), z1 = Math.floor((v.z + h / 2 / v.k) / span);
  if ((x1 - x0 + 1) * (z1 - z0 + 1) > 400) return;
  g.imageSmoothingEnabled = v.k < 2;
  if (t.under) {
    const im = tileImage(t.under.src, redraw);
    if (im) g.drawImage(im, (t.under.x - v.x) * v.k + w / 2, (t.under.z - v.z) * v.k + h / 2, im.naturalWidth * t.under.s * v.k, im.naturalHeight * t.under.s * v.k);
  }
  for (let tz = z0; tz <= z1; tz++)
    for (let tx = x0; tx <= x1; tx++) {
      if (!have.has(`${tx}_${tz}`)) continue;
      const im = tileImage(t.href(level, tx, tz), redraw);
      if (!im) continue;
      const sx = (tx * span - v.x) * v.k + w / 2, sz = (tz * span - v.z) * v.k + h / 2;
      g.drawImage(im, Math.floor(sx), Math.floor(sz), Math.ceil(span * v.k) + 1, Math.ceil(span * v.k) + 1);
    }
}

function waypoints(g: CanvasRenderingContext2D, list: readonly Waypoint[], players: MapPlayer[], s: Scene, v: View, w: number, h: number) {
  const idx = new Map(players.map((pl, i) => [pl.id, i]));
  const named = v.k >= 0.6;
  g.font = "11px ui-monospace, monospace";
  for (const wp of list) {
    const pl = idx.get(wp.p);
    if (pl === undefined || !shown(s, pl)) continue;
    const x = Math.round((wp.x - v.x) * v.k + w / 2), z = Math.round((wp.z - v.z) * v.k + h / 2);
    if (x < -20 || z < -20 || x > w + 20 || z > h + 20) continue;
    g.fillStyle = playerColor(pl);
    g.fillRect(x - 7, z - 7, 14, 14);
    g.fillStyle = wp.c;
    g.fillRect(x - 5, z - 5, 10, 10);
    if (named) {
      const t = players[pl].name;
      g.fillStyle = "rgb(0 0 0 / 0.7)";
      g.fillRect(x + 9, z - 8, g.measureText(t).width + 6, 16);
      g.fillStyle = "#fff";
      g.fillText(t, x + 12, z + 4);
    }
  }
}

/** `opt.under`: zeichnet Ebenen über der Landschaft und unter den Positionen; `opt.noPoints`: Positionen aus (nur Ebenen) */
export function draw(g: CanvasRenderingContext2D, p: Points, players: MapPlayer[], s: Scene, v: View, w: number, h: number, hover: number, redraw: () => void, tiles?: WorldTiles | null, wps?: readonly Waypoint[] | null, opt?: { under?: () => void; noPoints?: boolean }) {
  g.fillStyle = "#14111c";
  g.fillRect(0, 0, w, h);
  const bg = !!tiles && s.dim === 0;
  if (bg) world(g, tiles, v, w, h, redraw);
  if (opt?.under) {
    if (bg) {
      g.fillStyle = "rgb(20 17 28 / 0.4)";
      g.fillRect(0, 0, w, h);
    }
    opt.under();
  }
  const pts = !opt?.noPoints;
  if (pts && s.mode === "heat") {
    g.globalAlpha = bg ? 0.6 : 1;
    heat(g, p, s, v, w, h);
    g.globalAlpha = 1;
  }
  grid(g, v, w, h);
  const X = (x: number) => (x - v.x) * v.k + w / 2, Z = (z: number) => (z - v.z) * v.k + h / 2;

  if (pts && s.mode !== "heat") {
    const lapse = s.mode === "lapse";
    const from = lapse ? s.now - TAIL : s.from, until = lapse ? s.now : s.until;
    const few = s.picked.size > 0 && s.picked.size <= 6;
    g.lineWidth = lapse ? 2 : 1.25;
    g.lineJoin = "round";
    for (let pl = 0; pl < players.length; pl++) {
      if (!shown(s, pl)) continue;
      g.strokeStyle = g.fillStyle = playerColor(pl);
      g.globalAlpha = lapse ? 0.7 : few ? 0.6 : 0.25;
      g.beginPath();
      const dots = new Path2D();
      let pen = false;
      for (let i = Math.max(p.start[pl], lastAt(p, pl, from)); i < p.start[pl + 1] && p.t[i] < until; i++) {
        if (p.t[i] < from || p.dim[i] !== s.dim) { pen = false; continue; }
        const x = X(p.x[i]), z = Z(p.z[i]);
        if (pen && p.linked[i]) g.lineTo(x, z);
        else g.moveTo(x, z);
        pen = true;
        if (!lapse) dots.rect(x - 1, z - 1, 2, 2);
      }
      const at = lapse ? placeAt(p, pl, s.now) : null;
      if (at && pen && p.dim[at.i] === s.dim) g.lineTo(X(at.x), Z(at.z));
      g.stroke();
      g.fill(dots);
    }
    g.globalAlpha = 1;
    if (lapse)
      for (let pl = 0; pl < players.length; pl++) {
        const at = shown(s, pl) ? placeAt(p, pl, s.now) : null;
        if (!at || p.dim[at.i] !== s.dim) continue;
        const x = Math.round(X(at.x) - HEAD / 2), z = Math.round(Z(at.z) - HEAD / 2);
        g.fillStyle = playerColor(pl);
        g.fillRect(x - 2, z - 2, HEAD + 4, HEAD + 4);
        g.imageSmoothingEnabled = false;
        const im = headImage(players[pl], redraw);
        if (im) g.drawImage(im, x, z, HEAD, HEAD);
      }
  }
  if (wps?.length && s.dim === 0) waypoints(g, wps, players, s, v, w, h);
  if (pts && hover >= 0 && s.mode !== "lapse") {
    g.strokeStyle = "#fff";
    g.lineWidth = 2;
    g.beginPath();
    g.arc(X(p.x[hover]), Z(p.z[hover]), 6, 0, 7);
    g.stroke();
  }
}

/** Tod auf der Karte (lib/world/worldMarks.ts), `pl` = Index in `players` */
export interface DeathPin {
  id: string;
  pl: number;
  x: number;
  y: number;
  z: number;
  dim: number;
  t: number;
  text: string;
}
/** Basis eines Spielers (Oberwelt) */
export interface BasePin {
  pl: number;
  x: number;
  z: number;
  hours: number;
  days: number;
  /** Zuletzt getragenes Präfix im Ingame-Chat (lib/players/prefixHistory.ts): färbt das Dach, steht vor dem Namen */
  pf?: { text: string; color: string; bracket: string; bold?: boolean };
}
export type MarkSel = { kind: "tod"; i: number } | { kind: "basis"; i: number } | null;

/** Gezeigte Tode: Dimension, Zeitraum, Spielerauswahl */
export const deathShown = (d: DeathPin, s: Scene) => d.dim === s.dim && d.t >= s.from && d.t < s.until && shown(s, d.pl);
export const baseShown = (b: BasePin, s: Scene) => s.dim === 0 && shown(s, b.pl);

/** Markierung unter der Maus (Bildpunkte), Basen vor Toden */
export function nearestMark(deaths: readonly DeathPin[] | null, bases: readonly BasePin[] | null, s: Scene, v: View, w: number, h: number, px: number, py: number): MarkSel {
  const X = (x: number) => (x - v.x) * v.k + w / 2, Z = (z: number) => (z - v.z) * v.k + h / 2;
  let best: MarkSel = null, d = 14 * 14;
  bases?.forEach((b, i) => {
    if (!baseShown(b, s)) return;
    const e = (X(b.x) - px) ** 2 + (Z(b.z) - 4 - py) ** 2;
    if (e < d) { d = e; best = { kind: "basis", i }; }
  });
  if (best) return best;
  d = 9 * 9;
  deaths?.forEach((m, i) => {
    if (!deathShown(m, s)) return;
    const e = (X(m.x) - px) ** 2 + (Z(m.z) - py) ** 2;
    if (e < d) { d = e; best = { kind: "tod", i }; }
  });
  return best;
}

/** Tode als Kreuze in der Farbe des Spielers, Basen als Haus mit Kopf */
export function drawMarks(g: CanvasRenderingContext2D, players: MapPlayer[], s: Scene, v: View, w: number, h: number, deaths: readonly DeathPin[] | null, bases: readonly BasePin[] | null, sel: MarkSel, redraw: () => void) {
  const X = (x: number) => Math.round((x - v.x) * v.k + w / 2), Z = (z: number) => Math.round((z - v.z) * v.k + h / 2);
  const out = (x: number, z: number) => x < -30 || z < -30 || x > w + 30 || z > h + 30;
  if (deaths) {
    g.lineCap = "round";
    deaths.forEach((m, i) => {
      if (!deathShown(m, s)) return;
      const x = X(m.x), z = Z(m.z);
      if (out(x, z)) return;
      const on = sel?.kind === "tod" && sel.i === i, r = on ? 6 : 4;
      for (const [lw, col] of [[4.5, "rgb(0 0 0 / 0.85)"], [2, on ? "#fff" : playerColor(m.pl)]] as const) {
        g.lineWidth = lw;
        g.strokeStyle = col;
        g.beginPath();
        g.moveTo(x - r, z - r);
        g.lineTo(x + r, z + r);
        g.moveTo(x + r, z - r);
        g.lineTo(x - r, z + r);
        g.stroke();
      }
    });
  }
  if (bases && s.dim === 0) {
    const named = v.k >= 0.25;
    g.font = "11px ui-monospace, monospace";
    bases.forEach((b, i) => {
      if (!baseShown(b, s)) return;
      const x = X(b.x), z = Z(b.z);
      if (out(x, z)) return;
      const on = sel?.kind === "basis" && sel.i === i, S = 16;
      // Rahmen in der Farbe des Spielers, darin der Kopf; das Dach in der Farbe seines Präfixes (sonst wie der Rahmen)
      g.fillStyle = on ? "#fff" : (b.pf?.color ?? playerColor(b.pl));
      g.beginPath();
      g.moveTo(x - S / 2 - 4, z - S / 2 + 1);
      g.lineTo(x, z - S / 2 - 8);
      g.lineTo(x + S / 2 + 4, z - S / 2 + 1);
      g.closePath();
      g.fill();
      g.fillStyle = on ? "#fff" : playerColor(b.pl);
      g.fillRect(x - S / 2 - 2, z - S / 2, S + 4, S + 4);
      g.imageSmoothingEnabled = false;
      const im = headImage(players[b.pl], redraw);
      if (im) g.drawImage(im, x - S / 2, z - S / 2 + 2, S, S);
      if (named || on) {
        const t = b.pf ? `[${b.pf.text}] ${players[b.pl].name}` : players[b.pl].name;
        g.fillStyle = "rgb(0 0 0 / 0.7)";
        g.fillRect(x + S / 2 + 5, z - 6, g.measureText(t).width + 6, 16);
        g.fillStyle = "#fff";
        g.fillText(t, x + S / 2 + 8, z + 6);
      }
    });
  }
}
