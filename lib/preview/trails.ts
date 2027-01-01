import "server-only";
import { gunzipSync } from "node:zlib";
import { publicWorld, worldNow, worldVersion, type World } from "../world/worldMap";
import { loadStored, refreshStored } from "../core/snapshots";
import { createSwrCache } from "../core/swrCache";
import { linePoints } from "./trailsShared";

/**
 * Trampelpfade und Elytra-Flüge (/vorschau/<key>/trampelpfade) aus den Weltkarten-Punkten (Koordinaten etwa jede Minute).
 *
 * Flüge: Ketten von Schritten schneller als FLY_CHAIN Blöcke/s, mindestens einer schneller als FLY_MIN und zusammen
 * mindestens FLY_LEN Blöcke. Spawn-Elytra = Start an der Spawn-Insel (Einweg-Elytra, mit Raketen boostbar, weg bei
 * Bodenberührung). Eigene Elytra erst nach der End-Öffnung (END_OPEN), dann zählt nur, wer dabei über FLY_Y war (Boot
 * auf Eis bleibt am Boden). Sprünge schneller als TELEPORT oder plötzlich am Spawn (Tod, /spawn) sind keine Flüge.
 *
 * Wege: Schritte unterwegs (schneller als MIN_SPEED, also nicht in der Base; in der Oberwelt höchstens FLY_CHAIN –
 * schneller ist dort fast immer Elytra, im Nether auch Boot auf Eis) in kleinen Stücken auf ein
 * Raster von G Blöcken gelegt; je Zelle zählt, wie viele verschiedene Spieler dort oder im Umfeld (±R Zellen) waren.
 * Zellen ab minPlayers bilden Flächen; kleine Löcher werden gefüllt, kleine Stücke fallen weg. Die Flächen werden auf
 * ihre Mittellinie verdünnt (Zhang-Suen), kurze Seitenäste gekappt und als Linien ausgegeben – nahe, gleich laufende
 * Wege werden so ein Strang, Wege, die sonst niemand nimmt, verschwinden.
 *
 * Der Tracker rechnet nach jedem Kartenexport einmal (lib/core/snapshotJobs.ts), die Website liest nur das Ergebnis.
 */
const G = 8;
const R = 2;
const MAX_DT = 180;
const MIN_SPEED = 2;
const TELEPORT = 45;
const FLY_CHAIN = 9;
const FLY_MIN = 14;
const FLY_LEN = 300;
const FLY_Y = 90;
/** Spawn-Insel (Mitte der Punkte über y 230 am Spawn) */
const SPAWN: [number, number] = [102, 9];
/** End-Öffnung 24.10.2026 18:00 UTC */
const END_OPEN = Date.UTC(2026, 9, 24, 18) / 1000;
const DIM = {
  0: { minPlayers: 5, minCells: 8 },
  1: { minPlayers: 4, minCells: 6 },
} as const;
const HOLE = 12;
const SPUR = 8;

/** Linien (Abschnitte zwischen Enden und Kreuzungen): je Linie [Spieler (Median), x, z, dx, dz, …] in halben Zellen (G/2 Blöcke), ab dem zweiten Punkt als Abstand zum vorigen */
export interface TrailLayer {
  lines: number[][];
  maxPlayers: number;
  minPlayers: number;
  /** Ausschnitt in Blöcken: x0, z0, x1, z1 (1.–99. Perzentil der Punkte) */
  box: [number, number, number, number];
}
export interface Flight {
  player: string;
  /** Start (Sekunden seit 1970) */
  t: number;
  spawn: boolean;
  /** Blöcke, flach x, z */
  pts: number[];
  len: number;
}
export interface Trails {
  g: number;
  ow: TrailLayer | null;
  nether: TrailLayer | null;
  flights: Flight[];
}

const STORED = "trails";
/** Hochzählen, wenn sich die Rechnung ändert */
const CALC = 1;
const swr = createSwrCache("preview/trails", { maxEntries: 1, idleMs: 3 * 60 * 60_000 });

export function getTrails(): Promise<Trails | null> {
  // Noch nichts abgelegt (erster Start): einmal selbst rechnen
  return swr("all", 10 * 60_000, async () => (await loadStored<Trails>(STORED)) ?? compute(await loadPts()));
}

/** Im Tracker: neu rechnen, wenn es einen neuen Kartenexport gibt */
export async function refreshTrails(): Promise<void> {
  await refreshStored(STORED, `${CALC}:${await worldVersion()}`, async () => compute(readPts(await worldNow())));
}

interface Pts {
  t: Uint32Array;
  x: Int32Array;
  z: Int32Array;
  y: Int16Array;
  dim: Uint8Array;
  /** Punkte je Spieler, zeitlich sortiert */
  by: [string, number[]][];
}

interface Loaded {
  p: Pts;
  flights: Flight[];
  flown: Set<number>;
}
const ptsSwr = createSwrCache("preview/trails-pts", { maxEntries: 1, idleMs: 3 * 60 * 60_000 });

/** Punkte der Weltkarte je Spieler mit Höhe, dazu die Flüge (für Wege und Abschnitte) */
function loadPts(): Promise<Loaded | null> {
  return ptsSwr("pts", 60 * 60_000, async () => readPts(await publicWorld()));
}

function readPts(w: World | null): Loaded | null {
  if (!w) return null;
  const n = w.index.n;
  const ab = new Uint8Array(gunzipSync(w.gz)).buffer;
  // Spalten wie in lib/world/worldMap.ts: u32 t · i32 x · i32 z · i16 y · u16 VOD · u8 Spieler · u8 Dimension
  const p: Pts = { t: new Uint32Array(ab, 0, n), x: new Int32Array(ab, 4 * n, n), z: new Int32Array(ab, 8 * n, n), y: new Int16Array(ab, 12 * n, n), dim: new Uint8Array(ab, 17 * n, n), by: [] };
  const pl = new Uint8Array(ab, 16 * n, n);
  const idx = new Map<number, number[]>();
  for (let i = 0; i < n; i++) (idx.get(pl[i]) ?? idx.set(pl[i], []).get(pl[i])!).push(i);
  for (const [k, l] of idx) p.by.push([w.index.players[k].id, l.sort((a, b) => p.t[a] - p.t[b])]);
  return { p, ...findFlights(p) };
}

async function compute(d: Loaded | null): Promise<Trails | null> {
  if (!d) return null;
  const ow = layer(d.p, 0, d.flown);
  // Luft holen, damit andere Arbeit dazwischen drankommt
  await new Promise((r) => setImmediate(r));
  return { g: G, ow, nether: layer(d.p, 1, d.flown), flights: d.flights };
}

/** Länge des Schritts a → b, wenn er als Weg zählt (unterwegs, kein Flug, kein Sprung), sonst -1 */
function walkStep(p: Pts, a: number, b: number, dimension: number, flown: Set<number>): number {
  const { t, x, z, dim } = p;
  if (dim[a] !== dimension || dim[b] !== dimension || flown.has(b)) return -1;
  const dt = t[b] - t[a];
  if (dt <= 0 || dt > MAX_DT) return -1;
  const d = Math.hypot(x[b] - x[a], z[b] - z[a]);
  return d < MIN_SPEED * dt || d > (dimension ? TELEPORT : FLY_CHAIN) * dt ? -1 : d;
}

export interface SectionDetail {
  /** Länge in Blöcken */
  len: number;
  players: number;
  passes: number;
  /** mittleres Tempo (Median, Blöcke/s) */
  speed: number | null;
  /** [Spieler, Durchgänge], meiste zuerst */
  who: [string, number][];
  /** [Tag JJJJ-MM-TT (Berlin), Durchgänge] */
  days: [string, number][];
  /** Durchgänge mit Aufnahme: [Spieler, von ms, bis ms], neueste zuerst */
  visits: [string, number, number][];
}
const VISITS = 12;
const dayOf = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });

/**
 * Wer einen Abschnitt (Linie `line` der Ebene) entlangging: Schritte, die mindestens 48 Blöcke (bei kurzen Abschnitten
 * die halbe Länge) im Umfeld (±R Zellen) der Linie liegen; aufeinanderfolgende Schritte sind ein Durchgang.
 */
export async function getSectionDetail(dimension: 0 | 1, line: number): Promise<SectionDetail | null> {
  const [d, tr] = await Promise.all([loadPts(), getTrails()]);
  const L = dimension ? tr?.nether : tr?.ow;
  const l = L?.lines[line];
  if (!d || !l) return null;
  // Zellen der Linie (zwischen den Punkten aufgefüllt) samt Umfeld
  const cells = new Set<number>();
  let len = 0;
  const pts = linePoints(l);
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[Math.min(i + 1, pts.length - 1)];
    const seg = Math.hypot(bx - ax, bz - az);
    len += seg * G;
    const m = Math.max(1, Math.ceil(seg * 2));
    for (let j = 0; j <= m; j++) {
      const cx = Math.floor(ax + ((bx - ax) * j) / m), cz = Math.floor(az + ((bz - az) * j) / m);
      for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) cells.add(key(cx + a, cz + b));
    }
  }
  const along = Math.min(48, len * 0.5);
  const { t, x, z } = d.p;
  const who = new Map<string, number>(), days = new Map<string, number>(), speeds: number[] = [];
  const visits: [string, number, number][] = [];
  for (const [player, pl] of d.p.by) {
    let open: [string, number, number] | null = null;
    for (let k = 1; k < pl.length; k++) {
      const a = pl[k - 1], b = pl[k];
      const dist = walkStep(d.p, a, b, dimension, d.flown);
      if (dist <= 0) continue;
      let hit = 0;
      const m = Math.ceil(dist / (G / 2));
      for (let j = 0; j <= m; j++) if (cells.has(key(Math.floor((x[a] + ((x[b] - x[a]) * j) / m) / G), Math.floor((z[a] + ((z[b] - z[a]) * j) / m) / G)))) hit++;
      if (hit * (G / 2) < along) continue;
      speeds.push(dist / (t[b] - t[a]));
      if (open && t[a] * 1000 - open[2] <= MAX_DT * 1000) open[2] = t[b] * 1000;
      else {
        if (open) visits.push(open);
        open = [player, t[a] * 1000, t[b] * 1000];
      }
    }
    if (open) visits.push(open);
  }
  for (const [p, a] of visits) {
    who.set(p, (who.get(p) ?? 0) + 1);
    const day = dayOf.format(a);
    days.set(day, (days.get(day) ?? 0) + 1);
  }
  speeds.sort((a, b) => a - b);
  return {
    len: Math.round(len),
    players: who.size,
    passes: visits.length,
    speed: speeds.length ? Math.round(speeds[speeds.length >> 1] * 10) / 10 : null,
    who: [...who].sort((a, b) => b[1] - a[1]),
    days: [...days].sort((a, b) => a[0].localeCompare(b[0])),
    visits: visits.sort((a, b) => b[1] - a[1]).slice(0, VISITS),
  };
}

const fromSpawn = (x: number, z: number) => Math.hypot(x - SPAWN[0], z - SPAWN[1]);

/** Flüge und die Indizes ihrer Punkte nach dem Start (Schritt k-1 → k gehört zum Flug, wenn k drin ist) */
function findFlights(p: Pts): { flights: Flight[]; flown: Set<number> } {
  const { t, x, z, y, dim } = p;
  const flights: Flight[] = [];
  const flown = new Set<number>();
  for (const [player, l] of p.by) {
    let cur: { pts: number[]; len: number; ymax: number; vmax: number } | null = null;
    const close = () => {
      if (!cur) return;
      const c = cur;
      cur = null;
      if (c.vmax < FLY_MIN || c.len < FLY_LEN) return;
      const s = c.pts[0];
      const d = fromSpawn(x[s], z[s]);
      const spawn = d < 200 || (d < 350 && y[s] >= 150);
      if (!spawn && (t[s] < END_OPEN || c.ymax < FLY_Y)) return;
      for (const i of c.pts.slice(1)) flown.add(i);
      flights.push({ player, t: t[s], spawn, pts: c.pts.flatMap((i) => [x[i], z[i]]), len: Math.round(c.len) });
    };
    for (let k = 1; k < l.length; k++) {
      const a = l[k - 1], b = l[k], dt = t[b] - t[a];
      if (dt <= 0 || dt > MAX_DT || dim[a] || dim[b]) {
        close();
        continue;
      }
      const d = Math.hypot(x[b] - x[a], z[b] - z[a]), v = d / dt;
      // Sprung: zu schnell oder plötzlich am Spawn (Tod, /spawn)
      if (v > TELEPORT || (fromSpawn(x[b], z[b]) < 250 && d > 500 && fromSpawn(x[a], z[a]) > d * 0.6)) {
        close();
        continue;
      }
      if (v < FLY_CHAIN) {
        close();
        continue;
      }
      if (!cur) cur = { pts: [a], len: 0, ymax: y[a], vmax: 0 };
      cur.pts.push(b);
      cur.len += d;
      cur.ymax = Math.max(cur.ymax, y[b]);
      cur.vmax = Math.max(cur.vmax, v);
    }
    close();
  }
  return { flights: flights.sort((a, b) => a.t - b.t), flown };
}

const OFF = 1 << 14;
const key = (cx: number, cz: number) => (cx + OFF) * 32768 + (cz + OFF);
const WORDS = 4;
const pop = (v: number) => {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0xf0f0f0f) * 0x1010101) >>> 24;
};

function layer(p: Pts, dimension: 0 | 1, flown: Set<number>): TrailLayer | null {
  const { x, z } = p;
  const { minPlayers, minCells } = DIM[dimension];
  // Spieler je Zelle als Bitmaske
  const ci = new Map<number, number>();
  const cx: number[] = [], cz: number[] = [];
  let mask = new Uint32Array(1 << 16);
  const cell = (a: number, b: number) => {
    const k = key(a, b);
    let v = ci.get(k);
    if (v === undefined) {
      v = cx.length;
      ci.set(k, v);
      cx.push(a);
      cz.push(b);
      if ((v + 1) * WORDS > mask.length) {
        const m = new Uint32Array(mask.length * 2);
        m.set(mask);
        mask = m;
      }
    }
    return v;
  };
  p.by.slice(0, WORDS * 32).forEach(([, l], pi) => {
    const w = pi >> 5, bit = 1 << (pi & 31);
    for (let k = 1; k < l.length; k++) {
      const a = l[k - 1], b = l[k];
      const d = walkStep(p, a, b, dimension, flown);
      if (d < 0) continue;
      const dx = x[b] - x[a], dz = z[b] - z[a];
      const m = Math.max(1, Math.ceil(d / (G / 2)));
      for (let j = 0; j <= m; j++) mask[cell(Math.floor((x[a] + (dx * j) / m) / G), Math.floor((z[a] + (dz * j) / m) / G)) * WORDS + w] |= bit;
    }
  });
  const n = cx.length;
  if (!n) return null;
  // Spieler im Umfeld
  const sm = new Uint16Array(n);
  const acc = new Uint32Array(WORDS);
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let c = 0; c < n; c++) {
    acc.fill(0);
    for (let i = -R; i <= R; i++)
      for (let j = -R; j <= R; j++) {
        const o = ci.get(key(cx[c] + i, cz[c] + j));
        if (o !== undefined) for (let q = 0; q < WORDS; q++) acc[q] |= mask[o * WORDS + q];
      }
    let s = 0;
    for (let q = 0; q < WORDS; q++) s += pop(acc[q]);
    sm[c] = s;
    if (s >= minPlayers) {
      x0 = Math.min(x0, cx[c]);
      x1 = Math.max(x1, cx[c]);
      z0 = Math.min(z0, cz[c]);
      z1 = Math.max(z1, cz[c]);
    }
  }
  if (x0 === Infinity) return null;
  // Raster mit Rand
  x0--;
  z0--;
  const GW = x1 - x0 + 2, GH = z1 - z0 + 2, size = GW * GH;
  const g = new Uint8Array(size);
  const gp = new Uint16Array(size);
  for (let c = 0; c < n; c++)
    if (sm[c] >= minPlayers) {
      const i = (cz[c] - z0) * GW + cx[c] - x0;
      g[i] = 1;
      gp[i] = sm[c];
    }
  const inGrid = (i: number, o: number) => o >= 0 && o < size && Math.abs((o % GW) - (i % GW)) <= 1;
  const around = (i: number) => [i - GW, i - GW + 1, i + 1, i + GW + 1, i + GW, i + GW - 1, i - 1, i - GW - 1];
  const flood = (start: number, on: number, seen: Uint8Array, diag: boolean) => {
    const mem = [start], st = [start];
    seen[start] = 1;
    while (st.length) {
      const c = st.pop()!;
      for (const o of diag ? around(c) : [c - GW, c + 1, c + GW, c - 1])
        if (inGrid(c, o) && g[o] === on && !seen[o]) {
          seen[o] = 1;
          st.push(o);
          mem.push(o);
        }
    }
    return mem;
  };
  // kleine Stücke weg
  const seen = new Uint8Array(size);
  for (let i = 0; i < size; i++)
    if (g[i] && !seen[i]) {
      const mem = flood(i, 1, seen, true);
      if (mem.length < minCells) for (const o of mem) g[o] = 0;
    }
  // kleine Löcher füllen (Hintergrund, der den Rand nicht erreicht)
  seen.fill(0);
  for (let i = 0; i < size; i++) {
    const X = i % GW, Z = (i / GW) | 0;
    if (!g[i] && !seen[i] && (X === 0 || Z === 0 || X === GW - 1 || Z === GH - 1)) flood(i, 0, seen, false);
  }
  for (let i = 0; i < size; i++)
    if (!g[i] && !seen[i]) {
      const mem = flood(i, 0, seen, false);
      if (mem.length <= HOLE)
        for (const o of mem) {
          g[o] = 1;
          gp[o] = minPlayers;
        }
    }
  // Mittellinie (Zhang-Suen)
  const nb = (i: number) => around(i).map((o) => (inGrid(i, o) ? g[o] : 0));
  for (let changed = true; changed; ) {
    changed = false;
    for (const step of [0, 1]) {
      const del: number[] = [];
      for (let i = 0; i < size; i++) {
        if (!g[i]) continue;
        const q = nb(i);
        const B = q.reduce((s, v) => s + v, 0);
        if (B < 2 || B > 6) continue;
        let A = 0;
        for (let k = 0; k < 8; k++) if (!q[k] && q[(k + 1) % 8]) A++;
        if (A !== 1) continue;
        if (step === 0 ? q[0] * q[2] * q[4] || q[2] * q[4] * q[6] : q[0] * q[2] * q[6] || q[0] * q[4] * q[6]) continue;
        del.push(i);
      }
      for (const i of del) g[i] = 0;
      if (del.length) changed = true;
    }
  }
  // Linien zwischen Enden und Kreuzungen; kurze Seitenäste kappen
  const nbs = (i: number) => around(i).filter((o) => inGrid(i, o) && g[o]);
  const deg = (i: number) => nbs(i).length;
  let lines: number[][] = [];
  for (let pass = 0; pass < 3; pass++) {
    lines = [];
    const used = new Set<number>();
    const ek = (a: number, b: number) => (a < b ? a * size + b : b * size + a);
    const walk = (s: number, nx: number) => {
      const l = [s, nx];
      used.add(ek(s, nx));
      let prev = s, cur = nx;
      while (deg(cur) === 2) {
        const nn = nbs(cur).find((o) => o !== prev && !used.has(ek(cur, o)));
        if (nn === undefined) break;
        used.add(ek(cur, nn));
        l.push(nn);
        prev = cur;
        cur = nn;
      }
      return l;
    };
    for (const ends of [true, false])
      for (let i = 0; i < size; i++) if (g[i] && (!ends || deg(i) !== 2)) for (const o of nbs(i)) if (!used.has(ek(i, o))) lines.push(walk(i, o));
    if (pass === 2) break;
    let cut = 0;
    for (const l of lines) {
      const a = deg(l[0]), b = deg(l[l.length - 1]);
      if (l.length < SPUR && ((a === 1 && b > 2) || (b === 1 && a > 2))) {
        for (const i of l) if (deg(i) <= 2) g[i] = 0;
        cut++;
      }
    }
    if (!cut) break;
  }
  lines = lines.filter((l) => l.length >= 3 || (deg(l[0]) > 2 && deg(l[l.length - 1]) > 2));
  if (!lines.length) return null;
  // geglättet (gleitendes Mittel über 5 Punkte, Enden fest), Zellmitte = +0,5, vereinfacht, in halben Zellen
  let maxPlayers = 0;
  const xs: number[] = [], zs: number[] = [];
  const out = lines.map((l) => {
    const P = l.map((i) => [(i % GW) + x0 + 0.5, ((i / GW) | 0) + z0 + 0.5]);
    const sm2 = P.map((q, k) => {
      if (k === 0 || k === P.length - 1) return q;
      let sx = 0, sz = 0, c = 0;
      for (let j = Math.max(0, k - 2); j <= Math.min(P.length - 1, k + 2); j++, c++) {
        sx += P[j][0];
        sz += P[j][1];
      }
      return [sx / c, sz / c];
    });
    const pts = simplify(sm2, 0.35).map(([a, b]) => [Math.round(a * 2), Math.round(b * 2)]);
    const ps = l.map((i) => gp[i]).sort((a, b) => a - b);
    const players = ps[ps.length >> 1];
    maxPlayers = Math.max(maxPlayers, players);
    const enc = [players, pts[0][0], pts[0][1]];
    for (let k = 1; k < pts.length; k++) enc.push(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    for (const [a, b] of pts) {
      xs.push(a / 2);
      zs.push(b / 2);
    }
    return enc;
  });
  xs.sort((a, b) => a - b);
  zs.sort((a, b) => a - b);
  const qt = (a: number[], f: number) => Math.round(a[Math.floor(f * (a.length - 1))] * G);
  return { lines: out, maxPlayers, minPlayers, box: [qt(xs, 0.01), qt(zs, 0.01), qt(xs, 0.99), qt(zs, 0.99)] };
}

/** Linie vereinfachen (Douglas-Peucker, Abweichung in Zellen) */
function simplify(p: number[][], eps: number): number[][] {
  if (p.length < 3) return p;
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const st: [number, number][] = [[0, p.length - 1]];
  while (st.length) {
    const [a, b] = st.pop()!;
    const [ax, az] = p[a], [bx, bz] = p[b], L = Math.hypot(bx - ax, bz - az) || 1;
    let best = -1, bd = eps;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (az - p[i][1]) - (ax - p[i][0]) * (bz - az)) / L;
      if (d > bd) [best, bd] = [i, d];
    }
    if (best >= 0) {
      keep[best] = 1;
      st.push([a, best], [best, b]);
    }
  }
  return p.filter((_, i) => keep[i]);
}
