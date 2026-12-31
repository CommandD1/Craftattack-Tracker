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
/** Ansichten, kombinierbar */
export type Mode = "heat" | "ways" | "lapse";
export interface Scene {
  heat: boolean;
  ways: boolean;
  lapse: boolean;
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
  if (s.lapse) {
    for (let pl = 0; pl + 1 < p.start.length; pl++) {
      const at = shown(s, pl) ? placeAt(p, pl, s.now) : null;
      if (at && p.dim[at.i] === s.dim) test(at.i, at.x, at.z);
    }
    if (best >= 0 || !s.ways) return best;
  }
  if (!s.ways) return -1;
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

/** `opt.under`: zeichnet Ebenen über der Landschaft und unter den Positionen; `opt.area`: markierter Kreis der Gebietsauswertung */
export function draw(g: CanvasRenderingContext2D, p: Points, players: MapPlayer[], s: Scene, v: View, w: number, h: number, hover: number, redraw: () => void, tiles?: WorldTiles | null, opt?: { under?: () => void; veil?: boolean; area?: { x: number; z: number; r: number } | null }) {
  g.fillStyle = "#14111c";
  g.fillRect(0, 0, w, h);
  const bg = !!tiles && s.dim === 0;
  if (bg) world(g, tiles, v, w, h, redraw);
  if (opt?.under) {
    // Schleier nur für die Gebiete (deren Flächen sind blass); Baustellen sollen die Landschaft nicht ausgrauen
    if (bg && opt.veil) {
      g.fillStyle = "rgb(20 17 28 / 0.3)";
      g.fillRect(0, 0, w, h);
    }
    opt.under();
  }
  if (s.heat) {
    g.globalAlpha = bg ? 0.6 : 1;
    heat(g, p, s, v, w, h);
    g.globalAlpha = 1;
  }
  grid(g, v, w, h);
  const X = (x: number) => (x - v.x) * v.k + w / 2, Z = (z: number) => (z - v.z) * v.k + h / 2;

  const few = s.picked.size > 0 && s.picked.size <= 6;
  // Wege über den ganzen Zeitraum (blasser, wenn der Zeitraffer darüber läuft), dann die Spur des Zeitraffers
  for (const lapse of [false, true]) {
    if (lapse ? !s.lapse : !s.ways) continue;
    const from = lapse ? s.now - TAIL : s.from, until = lapse ? s.now : s.until;
    g.lineWidth = lapse ? 2 : 1.25;
    g.lineJoin = "round";
    for (let pl = 0; pl < players.length; pl++) {
      if (!shown(s, pl)) continue;
      g.strokeStyle = g.fillStyle = playerColor(pl);
      g.globalAlpha = lapse ? 0.75 : (few ? 0.6 : 0.25) * (s.lapse ? 0.5 : 1);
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
  }
  if (s.lapse)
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
  if (opt?.area) {
    g.strokeStyle = "#ffd23f";
    g.lineWidth = 2;
    g.setLineDash([6, 4]);
    g.beginPath();
    g.arc(X(opt.area.x), Z(opt.area.z), Math.max(6, opt.area.r * v.k), 0, 7);
    g.stroke();
    g.setLineDash([]);
  }
  if (hover >= 0) {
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
  hours: number | null;
  days: number | null;
  /** Marker auf Gustafs Karte (Servertour) */
  tour?: boolean;
  note?: string;
  /** Zuletzt getragenes Präfix im Ingame-Chat (lib/players/prefixHistory.ts): färbt das Dach, steht vor dem Namen */
  pf?: { text: string; color: string; bracket: string; bold?: boolean };
}
export type MarkSel = { kind: "tod"; i: number } | { kind: "basis"; i: number } | null;

/** Gezeigte Tode: Dimension, Zeitraum, Spielerauswahl */
export const deathShown = (d: DeathPin, s: Scene) => d.dim === s.dim && d.t >= s.from && d.t < s.until && shown(s, d.pl);
export const baseShown = (b: BasePin, s: Scene) => s.dim === 0 && shown(s, b.pl);

/** Farbe eines Basis-Markers: die des zuletzt getragenen Präfix, sonst die des Spielers */
const baseColor = (b: BasePin) => b.pf?.color ?? playerColor(b.pl);

/** Relative Helligkeit (WCAG) einer #rrggbb-Farbe */
function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 1;
  const c = [0, 2, 4].map((o) => parseInt(m[1].slice(o, o + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
/** Kontrast des Präfix zum dunklen Schild (≈ #1b1b1b); darunter bekommt das Schild einen hellen Grund (Dunkelrot, Dunkelblau …) */
const darkTag = (hex: string) => (luminance(hex) + 0.05) / (0.011 + 0.05) < 4.5;

/** Platz eines Basis-Markers (Bildpunkte) bei voller Größe */
const BASE_W = 26, BASE_H = 30;
/** Weit herausgezoomt werden die Marker kleiner (bis zur Hälfte), sonst passen die Basen nicht nebeneinander */
export const baseScale = (k: number) => Math.max(0.5, Math.min(1, k / 0.4));
/** Zoomstufen, an denen die Ausweich-Anordnung neu berechnet wird (je Faktor √2) */
const LAYOUT_STEP = Math.SQRT2;
/** Größte Gruppe, die sich als Kreis legt; weit herausgezoomt würden sonst alle Basen ein Riesenkreis */
const MAX_GROUP = 9;
/** Zoomstufe der Anordnung */
const layoutK = (k: number) => LAYOUT_STEP ** Math.floor(Math.log(k) / Math.log(LAYOUT_STEP) + 1e-9);
const layoutCache = new WeakMap<readonly BasePin[], Map<string, ([number, number] | null)[]>>();

/**
 * Versatz (Bildpunkte) je Basis, damit Marker nicht übereinander liegen. Hängt nur von der Zoomstufe (gerundet nach
 * unten auf LAYOUT_STEP) und den gezeigten Spielern ab, nicht vom Ausschnitt: beim Verschieben bleibt alles, wo es ist.
 * Marker, die sich überdecken, bilden eine Gruppe; die Gruppe legt sich als Kreis um ihren Mittelpunkt. Jeder bekommt
 * den Platz in der Richtung seiner echten Stelle (gleiche Reihenfolge rundherum) – so kreuzen sich die Linien nicht und
 * die Lage zueinander bleibt. Gruppen, deren Kreise sich berühren würden, werden zusammengelegt.
 */
function baseOffsets(bases: readonly BasePin[], s: Scene, k: number): ([number, number] | null)[] {
  const kq = layoutK(k);
  const key = `${kq}|${[...s.picked].sort().join(",")}`;
  let m = layoutCache.get(bases);
  if (!m) layoutCache.set(bases, (m = new Map()));
  const hit = m.get(key);
  if (hit) return hit;
  const out: ([number, number] | null)[] = bases.map(() => null);
  const ids = bases.flatMap((b, i) => (baseShown(b, s) ? [i] : []));
  // ganz weit draußen (Überblick): keine Kreise, alle an ihrer echten Stelle
  if (kq < 0.09) {
    for (const i of ids) out[i] = [0, 0];
    m.set(key, out);
    return out;
  }
  const px = (i: number) => bases[i].x * kq, pz = (i: number) => bases[i].z * kq;
  const f = baseScale(kq), BW = BASE_W * f, BH = BASE_H * f;
  // Abstand zweier Plätze auf dem Kreis (Bildpunkte)
  const SP = Math.hypot(BW, BH) * 0.82;
  // Gruppen: zuerst alle, die sich überdecken
  let groups: number[][] = [];
  for (const i of ids) {
    const touch = groups.filter((g) => g.some((j) => Math.abs(px(i) - px(j)) < BW && Math.abs(pz(i) - pz(j)) < BH));
    groups = groups.filter((g) => !touch.includes(g));
    groups.push([i, ...touch.flat()]);
  }
  const shape = (g: number[]) => {
    const cx = g.reduce((t, i) => t + px(i), 0) / g.length, cz = g.reduce((t, i) => t + pz(i), 0) / g.length;
    return { cx, cz, r: g.length > 1 ? Math.max(SP * 0.85, (g.length * SP) / (2 * Math.PI)) : 0 };
  };
  // Kreise, die sich mit anderen Gruppen überschneiden würden: zusammenlegen, bis nichts mehr stößt
  for (let merged = true, guard = 0; merged && guard < 200; guard++) {
    merged = false;
    const sh = groups.map(shape);
    outer: for (let a = 0; a < groups.length; a++)
      for (let b = a + 1; b < groups.length; b++) {
        if ((!sh[a].r && !sh[b].r) || groups[a].length + groups[b].length > MAX_GROUP) continue;
        if (Math.hypot(sh[a].cx - sh[b].cx, sh[a].cz - sh[b].cz) < sh[a].r + sh[b].r + SP) {
          groups[a] = [...groups[a], ...groups[b]];
          groups.splice(b, 1);
          merged = true;
          break outer;
        }
      }
  }
  for (const g of groups) {
    if (g.length === 1) {
      out[g[0]] = [0, 0];
      continue;
    }
    const { cx, cz, r } = shape(g);
    const n = g.length, step = (2 * Math.PI) / n;
    // Richtung der echten Stelle vom Mittelpunkt aus; liegen alle auf einem Fleck, von oben im Uhrzeigersinn nach Reihenfolge
    const ang = (i: number) => (Math.hypot(px(i) - cx, pz(i) - cz) < 0.5 ? -Math.PI / 2 + g.indexOf(i) * step : Math.atan2(pz(i) - cz, px(i) - cx));
    const sorted = [...g].sort((a, b) => ang(a) - ang(b) || a - b);
    // Drehung des Kreises so, dass jeder möglichst in seiner Richtung sitzt
    let best = 0, bestErr = Infinity;
    for (let t = 0; t < 48; t++) {
      const rot = (t / 48) * step;
      let err = 0;
      sorted.forEach((i, q) => {
        const d = Math.abs(((((ang(i) - (rot + q * step - Math.PI) + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI);
        err += d * d;
      });
      if (err < bestErr) [bestErr, best] = [err, rot];
    }
    sorted.forEach((i, q) => {
      const a = best + q * step - Math.PI;
      out[i] = [Math.round(cx + Math.cos(a) * r - px(i)), Math.round(cz + Math.sin(a) * r - pz(i))];
    });
  }
  if (m.size > 20) m.clear();
  m.set(key, out);
  return out;
}

/** Basen auf dem Bildschirm: [x, z, verschoben] oder null (nicht gezeigt oder weit außerhalb) */
export function placeBases(bases: readonly BasePin[], s: Scene, v: View, w: number, h: number): ([number, number, boolean] | null)[] {
  const off = baseOffsets(bases, s, v.k);
  return bases.map((b, i) => {
    const d = off[i];
    if (!d) return null;
    const x = Math.round((b.x - v.x) * v.k + w / 2) + d[0], z = Math.round((b.z - v.z) * v.k + h / 2) + d[1];
    return x < -60 || z < -60 || x > w + 60 || z > h + 60 ? null : [x, z, d[0] !== 0 || d[1] !== 0];
  });
}

/** Markierung unter der Maus (Bildpunkte), Basen vor Toden */
export function nearestMark(deaths: readonly DeathPin[] | null, bases: readonly BasePin[] | null, s: Scene, v: View, w: number, h: number, px: number, py: number): MarkSel {
  const X = (x: number) => (x - v.x) * v.k + w / 2, Z = (z: number) => (z - v.z) * v.k + h / 2;
  let best: MarkSel = null, d = 14 * 14;
  if (bases) placeBases(bases, s, v, w, h).forEach((at, i) => {
    if (!at) return;
    const e = (at[0] - px) ** 2 + (at[1] - 4 - py) ** 2;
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
    const at = placeBases(bases, s, v, w, h), f = baseScale(layoutK(v.k)), S0 = 16;
    const labels: [number, number, number][] = [];
    // erst alle Linien der verschobenen Marker (weiß mit dunklem Rand, auf jedem Grund lesbar), damit keine über einem Marker liegt
    g.lineCap = "round";
    const lead = (b: BasePin, q: [number, number, boolean], on: boolean) => {
      const x0 = X(b.x), z0 = Z(b.z);
      if (q[2]) {
        g.beginPath();
        g.moveTo(x0, z0);
        g.lineTo(q[0], q[1] + 2);
        g.strokeStyle = on ? "rgb(0 0 0 / 0.8)" : "rgb(0 0 0 / 0.55)";
        g.lineWidth = on ? 6 : 3.5;
        g.stroke();
        g.strokeStyle = on ? "#ffd84a" : "#fff";
        g.lineWidth = on ? 3 : 1.5;
        g.stroke();
      }
      if (!q[2] && !on) return;
      // echte Stelle: Punkt in Spielerfarbe mit Ring (ausgewählt groß und gold)
      g.beginPath();
      g.arc(x0, z0, on ? 7 : 3.5, 0, 2 * Math.PI);
      g.fillStyle = on ? "#ffd84a" : "#fff";
      g.fill();
      if (on) {
        g.strokeStyle = "rgb(0 0 0 / 0.8)";
        g.lineWidth = 1.5;
        g.stroke();
      }
      g.beginPath();
      g.arc(x0, z0, on ? 4 : 2.2, 0, 2 * Math.PI);
      g.fillStyle = baseColor(b);
      g.fill();
    };
    let chosen = -1;
    bases.forEach((b, i) => {
      const q = at[i];
      if (!q) return;
      if (sel?.kind === "basis" && sel.i === i) chosen = i;
      else lead(b, q, false);
    });
    if (chosen >= 0) lead(bases[chosen], at[chosen]!, true);
    bases.forEach((b, i) => {
      const q = at[i];
      if (!q) return;
      const [x, z] = q;
      if (out(x, z)) return;
      const on = sel?.kind === "basis" && sel.i === i, S = 16;
      // Rahmen in der Farbe des Spielers, darin der Kopf; das Dach in der Farbe seines Präfixes (sonst wie der Rahmen).
      // Weit herausgezoomt kleiner (baseScale), ausgewählt immer in voller Größe
      g.save();
      g.translate(x, z);
      g.scale(on ? 1 : f, on ? 1 : f);
      g.fillStyle = on ? "#fff" : baseColor(b);
      g.beginPath();
      g.moveTo(-S / 2 - 4, -S / 2 + 1);
      g.lineTo(0, -S / 2 - 8);
      g.lineTo(S / 2 + 4, -S / 2 + 1);
      g.closePath();
      g.fill();
      g.fillStyle = on ? "#fff" : baseColor(b);
      g.fillRect(-S / 2 - 2, -S / 2, S + 4, S + 4);
      g.imageSmoothingEnabled = false;
      const im = headImage(players[b.pl], redraw);
      if (im) g.drawImage(im, -S / 2, -S / 2 + 2, S, S);
      g.restore();
    });
    // Namen unter dem Kopf, mittig; Präfix in seiner Farbe (Klammern in ihrer). Erst nach allen Markern, damit kein Marker
    // einen Namen verdeckt; ein Name, der auf einen anderen Namen oder Marker träfe, entfällt (ausgewählt immer zuerst)
    const box = (q: readonly [number, number, boolean]) => [q[0] - (S0 / 2 + 4) * f, q[1] - (S0 / 2 + 8) * f, (S0 + 8) * f, (S0 + 12) * f] as const;
    const order = at.map((_, i) => i).filter((i) => at[i] && (named || (sel?.kind === "basis" && sel.i === i)));
    order.sort((i, j) => Number(sel?.kind === "basis" && sel.i === j) - Number(sel?.kind === "basis" && sel.i === i));
    for (const i of order) {
      const b = bases[i], q = at[i]!, on = sel?.kind === "basis" && sel.i === i;
      if (out(q[0], q[1])) continue;
      const name = players[b.pl].name;
      // dunkles Präfix: helles Schild, Name und Klammern dunkel; sonst dunkles Schild wie bisher
      const light = !!b.pf && darkTag(b.pf.color);
      const ink = light ? "#1b1b1b" : "#fff", br = light ? "#555" : (b.pf?.bracket ?? "#aaa");
      const parts: [string, string, boolean][] = b.pf ? [["[", br, false], [b.pf.text, b.pf.color, !!b.pf.bold], ["] ", br, false], [name, ink, false]] : [[name, ink, false]];
      const font = (bold: boolean) => `${bold ? "bold " : ""}11px ui-monospace, monospace`;
      const widths = parts.map(([t, , bold]) => ((g.font = font(bold)), g.measureText(t).width));
      const tw = widths.reduce((t, w) => t + w, 0) + 8, th = 15;
      const lx = Math.round(q[0] - tw / 2), ly = Math.round(q[1] + ((on ? 1 : f) * S0) / 2 + 5);
      const hit = (x: number, y: number, w: number, h: number) => lx < x + w && x < lx + tw && ly < y + h && y < ly + th;
      if (!on && (labels.some(([x, y, w]) => hit(x, y, w, th)) || at.some((o, j) => o && j !== i && hit(...box(o))))) continue;
      labels.push([lx, ly, tw]);
      g.fillStyle = light ? "rgb(255 255 255 / 0.92)" : "rgb(0 0 0 / 0.72)";
      g.fillRect(lx, ly, tw, th);
      if (light) {
        g.strokeStyle = "rgb(0 0 0 / 0.55)";
        g.lineWidth = 1;
        g.strokeRect(lx + 0.5, ly + 0.5, tw - 1, th - 1);
      }
      let cx = lx + 4;
      parts.forEach(([t, c, bold], k) => {
        g.font = font(bold);
        g.fillStyle = c;
        g.fillText(t, cx, ly + 11);
        cx += widths[k];
      });
    }
    g.font = "11px ui-monospace, monospace";
  }
}

/** Gewicht eines Punkts in Sekunden: Abstand zum nächsten Punkt desselben Wegs (höchstens 2 min), sonst 30 s */
const weight = (p: Points, i: number) => (i + 1 < p.n && p.linked[i + 1] && p.player[i + 1] === p.player[i] ? Math.min(120, p.t[i + 1] - p.t[i]) : 30);
const inScene = (p: Points, s: Scene, i: number) => p.dim[i] === s.dim && p.t[i] >= s.from && p.t[i] < s.until && shown(s, p.player[i]);

/** Auswertung eines Kreises (Klick in die Heatmap): Zeit je Spieler, Tag und Stunde, längste Aufenthalte */
export interface AreaStats {
  sec: number;
  /** [Spieler-Index, Sekunden], meiste zuerst */
  who: [number, number][];
  /** [Tag JJJJ-MM-TT (Berlin), Sekunden] nach Datum */
  days: [string, number][];
  /** Sekunden je Stunde (Berlin) */
  hours: number[];
  /** längste Aufenthalte: [Spieler-Index, erster Punkt, letzter Punkt] */
  visits: [number, number, number][];
  first: number;
  last: number;
}
const VISIT_GAP = 600;
export function areaStats(p: Points, s: Scene, x: number, z: number, r: number, dayOf: (t: number) => string, hourOf: (t: number) => number): AreaStats | null {
  const who = new Map<number, number>(), days = new Map<string, number>(), hours = new Array<number>(24).fill(0), visits: [number, number, number][] = [];
  let sec = 0, first = Infinity, last = 0, open: [number, number, number] | null = null;
  const r2 = r * r;
  for (let i = 0; i < p.n; i++) {
    if (!inScene(p, s, i) || (p.x[i] - x) ** 2 + (p.z[i] - z) ** 2 > r2) continue;
    const w = weight(p, i), pl = p.player[i];
    sec += w;
    who.set(pl, (who.get(pl) ?? 0) + w);
    const d = dayOf(p.t[i]);
    days.set(d, (days.get(d) ?? 0) + w);
    hours[hourOf(p.t[i])] += w;
    first = Math.min(first, p.t[i]);
    last = Math.max(last, p.t[i]);
    if (open && open[0] === pl && p.t[i] - p.t[open[2]] <= VISIT_GAP) open[2] = i;
    else visits.push((open = [pl, i, i]));
  }
  if (!sec) return null;
  visits.sort((a, b) => p.t[b[2]] - p.t[b[1]] - (p.t[a[2]] - p.t[a[1]]));
  return { sec, who: [...who].sort((a, b) => b[1] - a[1]), days: [...days].sort((a, b) => (a[0] < b[0] ? -1 : 1)), hours, visits: visits.slice(0, 8), first, last };
}

/** Meistbesuchte Orte der Ansicht: Felder `cell` × `cell` Blöcke nach Zeit, je mit den Spielern am längsten dort */
export function hotspots(p: Points, s: Scene, cell: number, k: number): { x: number; z: number; sec: number; who: [number, number][] }[] {
  const m = new Map<number, { sec: number; sx: number; sz: number; who: Map<number, number> }>();
  for (let i = 0; i < p.n; i++) {
    if (!inScene(p, s, i)) continue;
    const key = Math.floor(p.x[i] / cell) * 100_003 + Math.floor(p.z[i] / cell);
    const e = m.get(key) ?? m.set(key, { sec: 0, sx: 0, sz: 0, who: new Map() }).get(key)!;
    const w = weight(p, i);
    e.sec += w;
    e.sx += p.x[i] * w;
    e.sz += p.z[i] * w;
    e.who.set(p.player[i], (e.who.get(p.player[i]) ?? 0) + w);
  }
  return [...m.values()]
    .sort((a, b) => b.sec - a.sec)
    .slice(0, k)
    .map((e) => ({ x: Math.round(e.sx / e.sec), z: Math.round(e.sz / e.sec), sec: e.sec, who: [...e.who].sort((a, b) => b[1] - a[1]).slice(0, 5) }));
}
