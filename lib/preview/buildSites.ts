import "server-only";
import { gunzipSync } from "node:zlib";
import { getDb } from "../core/db";
import { dayKey } from "../core/days";
import { createSwrCache } from "../core/swrCache";
import { extraStatSql } from "../players/playerStats";
import { publicWorld } from "../world/worldMap";

/**
 * Baustellen-Karte (/vorschau/<key>/baustellen): Wo wird gebaut und abgebaut? Der Zuwachs von „Blöcke platziert“ und
 * „Blöcke abgebaut“ je Messung (etwa alle 5 Minuten) wird auf die Positionen verteilt, an denen der Spieler in dieser
 * Zeit stand (Weltkarten-Punkte aus den Minimap-Koordinaten, ±60 s). Ohne Punkte – nicht live oder keine Koordinaten
 * im Bild – bleibt der Zuwachs ohne Ort (Anteil in `cover`). Raster CELL Blöcke, je Berliner Tag und Spieler.
 */
export const CELL = 32;
/** Messungen weiter auseinander: Zuwachs nicht zuordenbar (Lücke im Tracker) */
const MAX_GAP_S = 15 * 60;
const SLACK_S = 60;

export interface BuildSites {
  days: string[];
  players: string[];
  /** je Eintrag 8 Zahlen: Tag-Index, Dimension, Zelle x, Zelle z, Spieler-Index, platziert, abgebaut, mittlere Höhe beim Abbau */
  cells: number[];
  /** [insgesamt, davon mit Ort] */
  cover: { placed: [number, number]; broken: [number, number] };
}

const swr = createSwrCache("preview/buildSites2", { maxEntries: 1, idleMs: 2 * 3600_000 });

interface Track {
  t: number[];
  i: number[];
}

export async function getBuildSites(): Promise<BuildSites | null> {
  const w = await publicWorld();
  if (!w) return null;
  return swr(`${w.index.until}:${w.index.n}`, 60 * 60_000, () => compute(w));
}

async function compute(w: NonNullable<Awaited<ReturnType<typeof publicWorld>>>): Promise<BuildSites> {
  const n = w.index.n;
  const ab = new Uint8Array(gunzipSync(w.gz)).buffer;
  const t = new Uint32Array(ab, 0, n), x = new Int32Array(ab, 4 * n, n), z = new Int32Array(ab, 8 * n, n), y = new Int16Array(ab, 12 * n, n);
  const pl = new Uint8Array(ab, 16 * n, n), dim = new Uint8Array(ab, 17 * n, n);
  const ids = w.index.players.map((p) => p.id);
  const tracks = new Map<string, Track>();
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => pl[a] - pl[b] || t[a] - t[b]);
  for (const i of order) {
    const id = ids[pl[i]];
    const tr = tracks.get(id) ?? tracks.set(id, { t: [], i: [] }).get(id)!;
    tr.t.push(t[i]);
    tr.i.push(i);
  }
  const db = await getDb();
  // Zuwachs je Messung, getrennt je Zähler (die Zähler stehen nicht in jeder Zeile)
  const delta = (col: string) =>
    db.query<{ player: string; a: number; b: number; d: number }>(
      `SELECT player, a, b, d FROM (
         SELECT player, extract(epoch FROM lag(at) OVER w)::int AS a, extract(epoch FROM at)::int AS b, ${col} - lag(${col}) OVER w AS d
           FROM player_history WHERE ${col} IS NOT NULL WINDOW w AS (PARTITION BY player ORDER BY at)
       ) s WHERE d > 0 AND b - a <= $1`,
      [MAX_GAP_S],
    );
  const [placed, broken] = await Promise.all([delta(extraStatSql("blocksPlaced")), delta("blocks_broken")]);

  const days: string[] = [];
  const dayIdx = new Map<string, number>();
  const players: string[] = [];
  const playerIdx = new Map<string, number>();
  // [platziert, abgebaut, Höhe × abgebaut]
  const acc = new Map<string, [number, number, number]>();
  const cover = { placed: [0, 0] as [number, number], broken: [0, 0] as [number, number] };
  const lower = (a: number[], v: number) => {
    let lo = 0, hi = a.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (a[m] < v) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  const add = (rows: { player: string; a: number; b: number; d: number }[], k: 0 | 1, c: [number, number]) => {
    for (const r of rows) {
      c[0] += r.d;
      const tr = tracks.get(r.player);
      if (!tr) continue;
      const lo = lower(tr.t, r.a - SLACK_S), hi = lower(tr.t, r.b + SLACK_S + 1);
      if (hi <= lo) continue;
      c[1] += r.d;
      const share = r.d / (hi - lo);
      let pi = playerIdx.get(r.player);
      if (pi === undefined) playerIdx.set(r.player, (pi = players.push(r.player) - 1));
      for (let j = lo; j < hi; j++) {
        const i = tr.i[j];
        const day = dayKey(t[i] * 1000);
        let di = dayIdx.get(day);
        if (di === undefined) dayIdx.set(day, (di = days.push(day) - 1));
        const key = `${di},${dim[i]},${Math.floor(x[i] / CELL)},${Math.floor(z[i] / CELL)},${pi}`;
        const v = acc.get(key) ?? acc.set(key, [0, 0, 0]).get(key)!;
        v[k] += share;
        if (k === 1) v[2] += share * y[i];
      }
    }
  };
  add(placed.rows, 0, cover.placed);
  add(broken.rows, 1, cover.broken);
  // Tage sortieren und Indizes umschreiben
  const sorted = [...days].sort();
  const remap = days.map((d) => sorted.indexOf(d));
  const cells: number[] = [];
  for (const [key, [p, b, yb]] of acc) {
    const [di, dm, cx, cz, pi] = key.split(",").map(Number);
    const rp = Math.round(p), rb = Math.round(b);
    if (rp || rb) cells.push(remap[di], dm, cx, cz, pi, rp, rb, b > 0 ? Math.round(yb / b) : 0);
  }
  return { days: sorted, players, cells, cover };
}
