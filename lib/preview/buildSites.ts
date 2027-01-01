import "server-only";
import { gunzipSync } from "node:zlib";
import { getDb } from "../core/db";
import { dayKey } from "../core/days";
import { loadStored, refreshStored } from "../core/snapshots";
import { createSwrCache } from "../core/swrCache";
import { extraStatSql } from "../players/playerStats";
import { publicWorld, worldNow, worldVersion, type World } from "../world/worldMap";
import { MINE } from "./buildSitesShared";

/**
 * Baustellen (Ebene der Weltkarte, /weltkarte?ebene=baustellen): Wo wird gebaut und abgebaut? Der Zuwachs von „Blöcke platziert“ und
 * „Blöcke abgebaut“ je Messung (etwa alle 5 Minuten) wird auf die Positionen verteilt, an denen der Spieler in dieser
 * Zeit stand (Weltkarten-Punkte aus den Minimap-Koordinaten, ±60 s). Ohne Punkte – nicht live oder keine Koordinaten
 * im Bild – fällt der Zuwachs weg. Raster CELL Blöcke, je Berliner Tag und Spieler.
 *
 * Der Tracker rechnet nach jedem Kartenexport einmal (lib/core/snapshotJobs.ts), die Website liest nur das Ergebnis.
 */
export const CELL = 32;
/** Messungen weiter auseinander: Zuwachs nicht zuordenbar (Lücke im Tracker) */
const MAX_GAP_S = 15 * 60;
const SLACK_S = 60;

export interface BuildSites {
  days: string[];
  players: string[];
  /** je Eintrag 9 Zahlen: Tag-Index, Dimension, Zelle x, Zelle z, Spieler-Index, platziert, abgebaut, mittlere Höhe beim Abbau, mittlere Höhe beim Bauen */
  cells: number[];
  /** Blockarten (Schlüssel) und deutsche Namen */
  blocks: string[];
  blockNames: Record<string, string>;
  /** je Eintrag 5 Zahlen: Dimension, Gebiet x, Gebiet z (MINE Blöcke), Blockart-Index, abgebaut (aus den Top 10) */
  mineBlocks: number[];
  /** wie mineBlocks, aber platziert (Top 10 „platziert“) */
  placeBlocks: number[];
}

const STORED = "build-sites";
/** Hochzählen, wenn sich die Rechnung ändert */
const CALC = 1;
const swr = createSwrCache("preview/buildSites6", { maxEntries: 1, idleMs: 2 * 3600_000 });

interface Track {
  t: number[];
  i: number[];
}

export async function getBuildSites(): Promise<BuildSites | null> {
  // Noch nichts abgelegt (erster Start): einmal selbst rechnen
  return swr("all", 10 * 60_000, async () => (await loadStored<BuildSites>(STORED)) ?? compute(await publicWorld()));
}

/** Im Tracker: neu rechnen, wenn es einen neuen Kartenexport gibt */
export async function refreshBuildSites(): Promise<void> {
  await refreshStored(STORED, `${CALC}:${await worldVersion()}`, async () => compute(await worldNow()));
}

async function compute(w: World | null): Promise<BuildSites | null> {
  if (!w) return null;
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
  // Zuwachs je Messung, getrennt je Zähler (die Zähler stehen nicht in jeder Zeile). Spieler einzeln: über den Index
  // schnell, statt Millionen Zeilen auf einmal zu sortieren
  const delta = async (player: string, col: string) =>
    (
      await db.query<{ a: number; b: number; d: number }>(
        `SELECT a, b, d FROM (
           SELECT extract(epoch FROM lag(at) OVER w)::int AS a, extract(epoch FROM at)::int AS b, ${col} - lag(${col}) OVER w AS d
             FROM player_history WHERE player = $2 AND ${col} IS NOT NULL WINDOW w AS (ORDER BY at)
         ) s WHERE d > 0 AND b - a <= $1`,
        [MAX_GAP_S, player],
      )
    ).rows;

  const days: string[] = [];
  const dayIdx = new Map<string, number>();
  const players: string[] = [];
  const playerIdx = new Map<string, number>();
  // [platziert, abgebaut, Höhe × abgebaut, Höhe × platziert]
  const acc = new Map<string, [number, number, number, number]>();
  const lower = (a: number[], v: number) => {
    let lo = 0, hi = a.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (a[m] < v) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  const add = (player: string, tr: Track, rows: { a: number; b: number; d: number }[], k: 0 | 1) => {
    for (const r of rows) {
      const lo = lower(tr.t, r.a - SLACK_S), hi = lower(tr.t, r.b + SLACK_S + 1);
      if (hi <= lo) continue;
      const share = r.d / (hi - lo);
      let pi = playerIdx.get(player);
      if (pi === undefined) playerIdx.set(player, (pi = players.push(player) - 1));
      for (let j = lo; j < hi; j++) {
        const i = tr.i[j];
        const day = dayKey(t[i] * 1000);
        let di = dayIdx.get(day);
        if (di === undefined) dayIdx.set(day, (di = days.push(day) - 1));
        const key = `${di},${dim[i]},${Math.floor(x[i] / CELL)},${Math.floor(z[i] / CELL)},${pi}`;
        const v = acc.get(key) ?? acc.set(key, [0, 0, 0, 0]).get(key)!;
        v[k] += share;
        v[k === 1 ? 2 : 3] += share * y[i];
      }
    }
  };
  for (const [player, tr] of tracks) {
    add(player, tr, await delta(player, extraStatSql("blocksPlaced")), 0);
    add(player, tr, await delta(player, "blocks_broken"), 1);
  }
  // Tage sortieren und Indizes umschreiben
  const sorted = [...days].sort();
  const remap = days.map((d) => sorted.indexOf(d));
  const cells: number[] = [];
  for (const [key, [p, b, yb, yp]] of acc) {
    const [di, dm, cx, cz, pi] = key.split(",").map(Number);
    const rp = Math.round(p), rb = Math.round(b);
    if (rp || rb) cells.push(remap[di], dm, cx, cz, pi, rp, rb, b > 0 ? Math.round(yb / b) : 0, p > 0 ? Math.round(yp / p) : 0);
  }
  const blocks: string[] = [];
  const blockIdx = new Map<string, number>();
  const [mineBlocks, placeBlocks, names] = await Promise.all([
    topBlocks(db, "blocksBroken", blocks, blockIdx, tracks, lower, t, x, z, dim),
    topBlocks(db, "blocksPlaced", blocks, blockIdx, tracks, lower, t, x, z, dim),
    db.query<{ k: string; n: string }>(
      `SELECT DISTINCT e->>'key' AS k, e->>'name' AS n FROM players, jsonb_each(detail->'tops') l, jsonb_array_elements(l.value) e WHERE l.key IN ('blocksBroken', 'blocksPlaced')`,
    ),
  ]);
  const blockNames = Object.fromEntries(names.rows.filter((r) => blockIdx.has(r.k)).map((r) => [r.k, r.n]));
  return { days: sorted, players, cells, blocks, blockNames, mineBlocks, placeBlocks };
}

/**
 * Blockarten, die natürlich nur in einer Dimension vorkommen (0 Overworld, 1 Nether, 2 End): ihr Zuwachs geht nur an
 * Positionen in dieser Dimension. Stand der Spieler in der Zeit nur woanders, fällt er weg (z. B. kein Netherquarzerz
 * in der Overworld, wenn jemand kurz nach dem Abbau durchs Portal ging). Blöcke, die oft auch gebaut oder gefarmt
 * werden (Seelensand, Magma, Netherwarze), bleiben ohne Einschränkung.
 */
const NETHER_ONLY = new Set(["nether_quartz_ore", "nether_gold_ore", "ancient_debris", "netherrack", "basalt", "blackstone", "crimson_nylium", "warped_nylium", "crimson_stem", "warped_stem", "nether_wart_block", "warped_wart_block", "soul_soil"]);
const END_ONLY = new Set(["end_stone", "chorus_plant", "chorus_flower"]);
export function dimOnly(b: string): 0 | 1 | 2 | null {
  if (NETHER_ONLY.has(b)) return 1;
  if (END_ONLY.has(b)) return 2;
  if ((b.endsWith("_ore") && !b.startsWith("nether_")) || b === "deepslate" || b === "sculk" || b === "sculk_vein") return 0;
  return null;
}

/** Abstand zweier Abfragen eines Online-Spielers (Top-10-Änderung stammt aus dieser Zeit davor) */
const POLL_S = 400;
/** Darunter nicht ausgeben (Blöcke je Blockart und Gebiet) */
const MIN_BLOCKS = 10;

/**
 * Welche Blockarten wo abgebaut (bzw. platziert) wurden: Die Top 10 „abgebaut“ / „platziert“ jedes Spielers (player_top_history, seit 21.10.) steigen
 * je Blockart; der Zuwachs wird wie oben auf die Positionen kurz davor verteilt. Nur Blockarten in den Top 10 des
 * Spielers; rückt eine neu hinein, zählt nur der Teil über dem bisherigen Letzten der Liste.
 */
async function topBlocks(
  db: Awaited<ReturnType<typeof getDb>>,
  list: "blocksBroken" | "blocksPlaced",
  blocks: string[],
  blockIdx: Map<string, number>,
  tracks: Map<string, Track>,
  lower: (a: number[], v: number) => number,
  t: Uint32Array,
  x: Int32Array,
  z: Int32Array,
  dim: Uint8Array,
) {
  const acc = new Map<string, Map<number, number>>();
  for (const [player, tr] of tracks) {
    const rows = await db.query<{ at: number; bb: Record<string, number> | null; anchor: boolean }>(
      `SELECT extract(epoch FROM at)::int AS at, tops->$1 AS bb, anchor FROM player_top_history
        WHERE player = $2 AND (anchor OR tops ? $1) ORDER BY at`,
      [list, player],
    );
    let prevAt = 0;
    let cur = null as Record<string, number> | null;
    for (const r of rows.rows) {
      const next: Record<string, number> | null = r.anchor ? { ...(r.bb ?? {}) } : cur ? { ...cur, ...(r.bb ?? {}) } : null;
      // nach einer Lücke (Tracker-Neustart, offline) ist unklar, wann der Zuwachs entstand
      if (cur && next && r.bb && r.at - prevAt <= MAX_GAP_S) {
        const vals = Object.values(cur), floor = vals.length >= 10 ? Math.min(...vals) : 0;
        const lo = lower(tr.t, Math.max(prevAt, r.at - POLL_S) - SLACK_S), hi = lower(tr.t, r.at + SLACK_S + 1);
        if (hi > lo)
          for (const [b, n] of Object.entries(r.bb)) {
            const d = n - (cur[b] ?? floor);
            if (d <= 0) continue;
            // platzieren kann man alles überall
            const only = list === "blocksBroken" ? dimOnly(b) : null;
            const pos: number[] = [];
            for (let j = lo; j < hi; j++) if (only === null || dim[tr.i[j]] === only) pos.push(tr.i[j]);
            if (!pos.length) continue;
            let bi = blockIdx.get(b);
            if (bi === undefined) blockIdx.set(b, (bi = blocks.push(b) - 1));
            const share = d / pos.length;
            for (const i of pos) {
              const key = `${dim[i]},${Math.floor(x[i] / MINE)},${Math.floor(z[i] / MINE)}`;
              const m = acc.get(key) ?? acc.set(key, new Map()).get(key)!;
              m.set(bi, (m.get(bi) ?? 0) + share);
            }
          }
      }
      if (next) [cur, prevAt] = [next, r.at];
    }
  }
  const mineBlocks: number[] = [];
  for (const [key, m] of acc) {
    const [dm, mx, mz] = key.split(",").map(Number);
    for (const [bi, v] of m) if (v >= MIN_BLOCKS) mineBlocks.push(dm, mx, mz, bi, Math.round(v));
  }
  return mineBlocks;
}

/** Ein angeklicktes Feld der Ebene „Baustellen“ der Weltkarte (Route /weltkarte/feld) */
export interface CellDetail {
  placed: number;
  broken: number;
  /** mittlere Höhe beim Abbau */
  y: number | null;
  /** mittlere Höhe beim Bauen */
  yPlaced: number | null;
  /** [Spieler, gebaut, abgebaut], meiste zuerst */
  who: [string, number, number][];
  /** [Tag, gebaut, abgebaut] */
  days: [string, number, number][];
  /** Blockarten im umgebenden Gebiet (MINE × MINE Blöcke, aus den Top 10): [Schlüssel, Name, abgebaut] */
  blocks: [string, string, number][];
  /** dasselbe für platzierte Blöcke */
  placedBlocks: [string, string, number][];
  /** Aufenthalte im Feld laut Weltkarte (Stream-Stellen): [Spieler, von ms, bis ms], die längsten zuerst */
  visits: [string, number, number][];
}
/** Neuer Aufenthalt, wenn so lange kein Punkt im Feld lag */
const VISIT_GAP_S = 10 * 60;
const VISITS = 8;

/** Daten eines Feldes (CELL × CELL) von Tag `from` bis einschließlich `upTo` (Index in `days`), optional nur bestimmte Spieler */
export async function getCellDetail(dim: number, cx: number, cz: number, from: number, upTo: number, players: string[] | null): Promise<CellDetail | null> {
  const data = await getBuildSites();
  if (!data) return null;
  const want = players?.length ? new Set(players.map((id) => data.players.indexOf(id)).filter((i) => i >= 0)) : null;
  const who = new Map<number, [number, number]>(), days = new Map<number, [number, number]>();
  let placed = 0, broken = 0, yb = 0, yp = 0;
  const c = data.cells;
  for (let i = 0; i < c.length; i += 9) {
    if (c[i + 1] !== dim || c[i + 2] !== cx || c[i + 3] !== cz || c[i] > upTo || c[i] < from) continue;
    if (want && !want.has(c[i + 4])) continue;
    const [p, b] = [c[i + 5], c[i + 6]];
    placed += p;
    broken += b;
    yb += c[i + 7] * b;
    yp += c[i + 8] * p;
    const w = who.get(c[i + 4]) ?? who.set(c[i + 4], [0, 0]).get(c[i + 4])!;
    w[0] += p;
    w[1] += b;
    const d = days.get(c[i]) ?? days.set(c[i], [0, 0]).get(c[i])!;
    d[0] += p;
    d[1] += b;
  }
  const mx = Math.floor((cx * CELL) / MINE), mz = Math.floor((cz * CELL) / MINE);
  const near = (mb: number[]) => {
    const out: [string, string, number][] = [];
    for (let i = 0; i < mb.length; i += 5)
      if (mb[i] === dim && mb[i + 1] === mx && mb[i + 2] === mz) out.push([data.blocks[mb[i + 3]], data.blockNames[data.blocks[mb[i + 3]]] ?? data.blocks[mb[i + 3]], mb[i + 4]]);
    return out.sort((a, b) => b[2] - a[2]).slice(0, 10);
  };
  // Aufenthalte aus den Weltkarten-Punkten (dieselben Punkte wie oben, ±Zeitraum der Ansicht)
  const visits: [string, number, number][] = [];
  const w = await publicWorld();
  if (w) {
    const n = w.index.n, ab = new Uint8Array(gunzipSync(w.gz)).buffer;
    const t = new Uint32Array(ab, 0, n), x = new Int32Array(ab, 4 * n, n), z = new Int32Array(ab, 8 * n, n);
    const pl = new Uint8Array(ab, 16 * n, n), dm = new Uint8Array(ab, 17 * n, n);
    const lastDay = data.days[upTo];
    const firstDay = data.days[from] ?? "";
    const wantIds = players?.length ? new Set(players) : null;
    const per = new Map<number, number[]>();
    for (let i = 0; i < n; i++) {
      if (dm[i] !== dim || Math.floor(x[i] / CELL) !== cx || Math.floor(z[i] / CELL) !== cz) continue;
      const day = dayKey(t[i] * 1000);
      if (day > lastDay || day < firstDay) continue;
      (per.get(pl[i]) ?? per.set(pl[i], []).get(pl[i])!).push(t[i]);
    }
    for (const [pi, ts] of per) {
      const id = w.index.players[pi]?.id;
      if (!id || (wantIds && !wantIds.has(id))) continue;
      ts.sort((a, b) => a - b);
      let a = ts[0], b = ts[0];
      for (const v of ts.slice(1)) {
        if (v - b > VISIT_GAP_S) {
          visits.push([id, a * 1000, b * 1000]);
          a = v;
        }
        b = v;
      }
      visits.push([id, a * 1000, b * 1000]);
    }
    visits.sort((p, q) => q[2] - q[1] - (p[2] - p[1]));
    visits.splice(VISITS);
  }
  return {
    visits,
    placed,
    broken,
    y: broken > 0 ? Math.round(yb / broken) : null,
    yPlaced: placed > 0 ? Math.round(yp / placed) : null,
    who: [...who].map(([pi, [p, b]]) => [data.players[pi], p, b] as [string, number, number]).sort((a, b) => b[1] + b[2] - a[1] - a[2]),
    days: [...days].sort((a, b) => a[0] - b[0]).map(([d, [p, b]]) => [data.days[d], p, b]),
    blocks: near(data.mineBlocks),
    placedBlocks: near(data.placeBlocks),
  };
}
