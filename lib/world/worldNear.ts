import "server-only";
import { gunzipSync } from "node:zlib";
import { processShared } from "@/lib/core/processShared";
import { publicWorld } from "./worldMap";
import { MEET_BLOCKS } from "./worldTravel";

/**
 * Wer stand zu einem Zeitpunkt in der Nähe eines Orts (Weltkarten-Punkte aus den Minimap-Koordinaten). Gleiche Regel
 * wie die Treffen in lib/world/worldTravel.ts: dieselbe Dimension, höchstens MEET_BLOCKS auseinander, höchstens
 * NEAR_SECONDS zeitlich versetzt. Punkte gibt es nur, solange ein Spieler live war.
 */
const NEAR_SECONDS = 60;
/** Eigene Position: letzter Punkt höchstens so lange davor bzw. danach (Koordinaten etwa jede Minute gelesen) */
const OWN_SECONDS = 150;

interface Track {
  t: Uint32Array;
  x: Int32Array;
  z: Int32Array;
  dim: Uint8Array;
}
export interface WorldPos {
  x: number;
  z: number;
  dim: number;
}

const M = processShared("world/worldNear", () => ({
  cached: null as { key: Buffer; tracks: Map<string, Track> } | null,
}));

async function tracks(): Promise<Map<string, Track> | null> {
  const w = await publicWorld();
  if (!w) return null;
  if (M.cached?.key === w.gz) return M.cached.tracks;
  const n = w.index.n;
  const ab = new Uint8Array(gunzipSync(w.gz)).buffer;
  // Spalten wie in lib/world/worldMap.ts: u32 t · i32 x · i32 z · i16 y · u16 VOD · u8 Spieler · u8 Dimension
  const t = new Uint32Array(ab, 0, n), x = new Int32Array(ab, 4 * n, n), z = new Int32Array(ab, 8 * n, n);
  const pl = new Uint8Array(ab, 16 * n, n), dim = new Uint8Array(ab, 17 * n, n);
  const idx = new Map<number, number[]>();
  for (let i = 0; i < n; i++) (idx.get(pl[i]) ?? idx.set(pl[i], []).get(pl[i])!).push(i);
  const out = new Map<string, Track>();
  for (const [p, l] of idx) {
    l.sort((a, b) => t[a] - t[b]);
    out.set(w.index.players[p].id, { t: Uint32Array.from(l, (i) => t[i]), x: Int32Array.from(l, (i) => x[i]), z: Int32Array.from(l, (i) => z[i]), dim: Uint8Array.from(l, (i) => dim[i]) });
  }
  M.cached = { key: w.gz, tracks: out };
  return out;
}

/** Index des Punkts, der `sec` am nächsten liegt (höchstens `tol` Sekunden entfernt), sonst -1 */
function nearest(tr: Track, sec: number, tol: number): number {
  let lo = 0, hi = tr.t.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (tr.t[m] < sec) lo = m + 1;
    else hi = m;
  }
  let best = -1, bestD = tol + 1;
  for (const i of [lo - 1, lo]) {
    if (i < 0 || i >= tr.t.length) continue;
    const d = Math.abs(tr.t[i] - sec);
    if (d < bestD) [best, bestD] = [i, d];
  }
  return best;
}

/** Position eines Spielers zu einem Zeitpunkt (ms), falls seine Koordinaten im Stream zu sehen waren */
export async function positionAt(player: string, atMs: number): Promise<WorldPos | null> {
  const tr = (await tracks())?.get(player);
  const i = tr ? nearest(tr, atMs / 1000, OWN_SECONDS) : -1;
  return tr && i >= 0 ? { x: tr.x[i], z: tr.z[i], dim: tr.dim[i] } : null;
}

/** Spieler (ohne `except`), die zum Zeitpunkt (ms) nahe am Ort standen, die nächsten zuerst */
export async function playersNear(pos: WorldPos, atMs: number, except: string): Promise<string[]> {
  const all = await tracks();
  if (!all) return [];
  const hits: [string, number][] = [];
  for (const [p, tr] of all) {
    if (p === except) continue;
    const i = nearest(tr, atMs / 1000, NEAR_SECONDS);
    if (i < 0 || tr.dim[i] !== pos.dim) continue;
    const d = Math.hypot(tr.x[i] - pos.x, tr.z[i] - pos.z);
    if (d <= MEET_BLOCKS) hits.push([p, d]);
  }
  return hits.sort((a, b) => a[1] - b[1]).map(([p]) => p);
}

/** Punkte aller Spieler zwischen zwei Zeitpunkten (Sekunden): je Spieler [t, x, z, Dimension], nach Zeit */
export async function pointsBetween(fromSec: number, toSec: number): Promise<Map<string, [number, number, number, number][]>> {
  const all = await tracks();
  const out = new Map<string, [number, number, number, number][]>();
  if (!all) return out;
  for (const [p, tr] of all) {
    let i = nearest(tr, fromSec, Infinity);
    while (i > 0 && tr.t[i] >= fromSec) i--;
    const pts: [number, number, number, number][] = [];
    for (; i >= 0 && i < tr.t.length && tr.t[i] < toSec; i++) if (tr.t[i] >= fromSec) pts.push([tr.t[i], tr.x[i], tr.z[i], tr.dim[i]]);
    if (pts.length) out.set(p, pts);
  }
  return out;
}
