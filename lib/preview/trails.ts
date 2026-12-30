import "server-only";
import { getWorldTravel } from "../world/worldTravel";
import { pointsBetween } from "../world/worldNear";
import { createSwrCache } from "../core/swrCache";

/**
 * Trampelpfade (/vorschau/<key>/trampelpfade): wo viele verschiedene Spieler entlanggehen.
 *
 * Jeder Schritt zwischen zwei Koordinaten-Bildern (höchstens MAX_DT auseinander, schneller als MIN_SPEED, also unterwegs
 * und nicht in der Base) wird in kleinen Stücken auf ein Raster von G Blöcken gelegt; je Zelle zählt, welche Spieler
 * dort waren. Gezählt wird über das Umfeld (±R Zellen), so verschmelzen nahe, gleich laufende Wege zu einem Strang.
 * Übrig bleiben Zellen mit mindestens MIN_PLAYERS Spielern, die die stärkste Stelle quer zum Weg sind (RIDGE), und nur
 * zusammenhängende Stücke ab MIN_CELLS Zellen – einzelne Wege, die sonst niemand nimmt, fallen weg.
 * Punkte etwa jede Minute: zwischen zwei Bildern ist der Weg eine Gerade.
 */
const G = 8;
const R = 1;
const MAX_DT = 180;
/** Blöcke je Sekunde */
const MIN_SPEED = 2;
/** längerer Schritt: Lesefehler oder Teleport */
const MAX_STEP = 2400;
const RIDGE = 0.85;
const DIM = {
  0: { minPlayers: 10, minCells: 12 },
  1: { minPlayers: 4, minCells: 6 },
} as const;

/** Zellen als Läufe je Zeile: z, x-Anfang, Länge, Spieler (Mittel über den Lauf) – flach */
export interface TrailLayer {
  runs: number[];
  maxPlayers: number;
  minPlayers: number;
  cells: number;
  /** Ausschnitt in Blöcken: x0, z0, x1, z1 (1.–99. Perzentil der Zellen) */
  box: [number, number, number, number];
}
export interface Trails {
  g: number;
  ow: TrailLayer | null;
  nether: TrailLayer | null;
}

const swr = createSwrCache("preview/trails", { maxEntries: 1, idleMs: 3 * 60 * 60_000 });

export function getTrails(): Promise<Trails | null> {
  return swr("all", 60 * 60_000, compute);
}

async function compute(): Promise<Trails | null> {
  const travel = await getWorldTravel();
  if (!travel) return null;
  const pts = await pointsBetween(travel.from, travel.until + 1);
  return { g: G, ow: layer(pts, 0), nether: layer(pts, 1) };
}

const OFF = 1 << 14;
const key = (cx: number, cz: number) => (cx + OFF) * 32768 + (cz + OFF);
const WORDS = 4;
const pop = (v: number) => {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0xf0f0f0f) * 0x1010101) >>> 24;
};

function layer(pts: Map<string, [number, number, number, number][]>, dim: 0 | 1): TrailLayer | null {
  const { minPlayers, minCells } = DIM[dim];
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
  let pi = -1;
  for (const list of pts.values()) {
    if (++pi >= WORDS * 32) break;
    const w = pi >> 5, bit = 1 << (pi & 31);
    for (let k = 1; k < list.length; k++) {
      const [ta, xa, za, da] = list[k - 1], [tb, xb, zb, db] = list[k];
      if (da !== dim || db !== dim) continue;
      const dt = tb - ta;
      if (dt <= 0 || dt > MAX_DT) continue;
      const dx = xb - xa, dz = zb - za, d = Math.hypot(dx, dz);
      if (d < MIN_SPEED * dt || d > MAX_STEP) continue;
      const m = Math.ceil(d / (G / 2));
      for (let j = 0; j <= m; j++) mask[cell(Math.floor((xa + (dx * j) / m) / G), Math.floor((za + (dz * j) / m) / G)) * WORDS + w] |= bit;
    }
  }
  const n = cx.length;
  if (!n) return null;
  // Spieler im Umfeld
  const sm = new Uint16Array(n);
  const acc = new Uint32Array(WORDS);
  for (let c = 0; c < n; c++) {
    acc.fill(0);
    for (let i = -R; i <= R; i++)
      for (let j = -R; j <= R; j++) {
        const o = ci.get(key(cx[c] + i, cz[c] + j));
        if (o !== undefined) for (let q = 0; q < WORDS; q++) acc[q] |= mask[o * WORDS + q];
      }
    let p = 0;
    for (let q = 0; q < WORDS; q++) p += pop(acc[q]);
    sm[c] = p;
  }
  // stärkste Stelle quer zum Weg
  let keep: number[] = [];
  for (let c = 0; c < n; c++) {
    if (sm[c] < minPlayers) continue;
    let mx = 0;
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++) {
        const o = ci.get(key(cx[c] + i, cz[c] + j));
        if (o !== undefined && sm[o] > mx) mx = sm[o];
      }
    if (sm[c] >= RIDGE * mx) keep.push(c);
  }
  // kleine Stücke weg
  const ki = new Map(keep.map((c, i) => [key(cx[c], cz[c]), i]));
  const comp = new Int32Array(keep.length).fill(-1);
  const size: number[] = [];
  for (let i = 0; i < keep.length; i++) {
    if (comp[i] >= 0) continue;
    const id = size.length, st = [i];
    comp[i] = id;
    let cnt = 0;
    while (st.length) {
      const c = keep[st.pop()!];
      cnt++;
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++) {
          const o = ki.get(key(cx[c] + a, cz[c] + b));
          if (o !== undefined && comp[o] < 0) {
            comp[o] = id;
            st.push(o);
          }
        }
    }
    size.push(cnt);
  }
  keep = keep.filter((_, i) => size[comp[i]] >= minCells);
  if (!keep.length) return null;
  // Läufe je Zeile (gleiche Stärkestufe), damit die Seite klein bleibt
  keep.sort((a, b) => cz[a] - cz[b] || cx[a] - cx[b]);
  const runs: number[] = [];
  let maxPlayers = 0;
  for (let i = 0; i < keep.length; ) {
    const c = keep[i];
    let j = i + 1, sum = sm[c];
    while (j < keep.length && cz[keep[j]] === cz[c] && cx[keep[j]] === cx[c] + (j - i) && Math.abs(sm[keep[j]] - sm[c]) <= 2) sum += sm[keep[j++]];
    const avg = Math.round(sum / (j - i));
    maxPlayers = Math.max(maxPlayers, avg);
    runs.push(cz[c], cx[c], j - i, avg);
    i = j;
  }
  const xs = keep.map((c) => cx[c]).sort((a, b) => a - b), zs = keep.map((c) => cz[c]).sort((a, b) => a - b);
  const q = (a: number[], f: number) => a[Math.floor(f * (a.length - 1))] * G;
  return { runs, maxPlayers, minPlayers, cells: keep.length, box: [q(xs, 0.01), q(zs, 0.01), q(xs, 0.99) + G, q(zs, 0.99) + G] };
}
