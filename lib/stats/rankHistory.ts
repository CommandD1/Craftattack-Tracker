import "server-only";
import { getDb } from "../core/db";
import { ensureLoaded, getState } from "../core/store";
import type { BoardKey } from "../core/types";
import { BOARD_KEYS } from "../core/types";
import { EXTRA_HISTORY_KEYS, type ExtraStatKey } from "../players/playerStats";
import { cached } from "./analyticsCache";

/* ---------- Spielerprofil: Rang-Verlauf ---------- */

export interface RankHistory {
  /** Bündel-Zeitpunkte (ms) */
  buckets: number[];
  bucketMinutes: number;
  /** Spieler → Liste → Rang je Bündel (null = damals noch kein Wert) */
  players: Record<string, Partial<Record<BoardKey, (number | null)[]>>>;
  /** Liste → Anzahl gerankter Spieler je Bündel */
  of: Partial<Record<BoardKey, number[]>>;
  /** Wie `players`, für die Zusatzwerte aus /api/player (nur Spieler mit Wert werden gerankt) */
  extra: Record<string, Partial<Record<ExtraStatKey, (number | null)[]>>>;
}

const RANK_COL: Record<BoardKey, string> = {
  playtimeSeconds: "playtime_seconds",
  diamonds: "diamonds",
  deaths: "deaths",
  blocksBroken: "blocks_broken",
  mobsKilled: "mobs_killed",
  distance: "distance",
  damageDealt: "damage_dealt",
  totemsUsed: "totems_used",
  foodEaten: "food_eaten",
};

/**
 * Rang aller Spieler in den neun Hauptlisten über die Zeit: je Bündel der letzte bekannte Wert pro Spieler,
 * fortgeschrieben, daraus die Platzierung. Gerankt wird nur, wer in der Liste einen Wert hat.
 * Ein Durchlauf für alle Spieler, 10 Minuten gecacht.
 */
export async function getRankHistory(): Promise<RankHistory> {
  return cached("rankHistory", 600_000, async () => {
    await ensureLoaded();
    const db = await getDb();
    const cols = BOARD_KEYS.map((k) => RANK_COL[k]);
    const anyValue = cols.map((c) => `${c} IS NOT NULL`).join(" OR ");
    // Ältester Messpunkt: je Spieler ein Index-Zugriff statt eines Durchlaufs über die ganze Tabelle
    const first = (
      await db.query<{ at: Date | null }>(
        `SELECT min(h.at) AS at FROM players p CROSS JOIN LATERAL (SELECT at FROM player_history WHERE player = p.id ORDER BY at LIMIT 1) h`,
      )
    ).rows[0]?.at ?? null;
    if (!first) return { buckets: [], bucketMinutes: 60, players: {}, of: {}, extra: {} };
    const spanMin = (Date.now() - new Date(first).getTime()) / 60_000;
    const steps = [30, 60, 120, 180, 360, 720, 1440];
    const minutes = steps.find((s) => spanMin / s <= 120) ?? 1440;
    // Je Spieler und Bündel der letzte Messpunkt mit Werten: ein Index-Zugriff über (player, at) je Paar statt die
    // ganze Tabelle zu gruppieren. Leere Spalten übernimmt die Fortschreibung unten aus dem vorigen Bündel.
    const bucketsSql = `SELECT generate_series(to_timestamp(floor(extract(epoch FROM $2::timestamptz) / ($1 * 60)) * ($1 * 60)), now(), make_interval(mins => $1::int)) AS bucket`;
    const rows = (
      await db.query<Record<string, unknown> & { player: string; bucket: Date }>(
        `WITH b AS (${bucketsSql})
         SELECT p.id AS player, b.bucket, h.*
           FROM players p CROSS JOIN b
           CROSS JOIN LATERAL (
             SELECT ${cols.join(", ")} FROM player_history
              WHERE player = p.id AND at >= b.bucket AND at < b.bucket + make_interval(mins => $1::int) AND (${anyValue})
              ORDER BY at DESC LIMIT 1
           ) h
          ORDER BY b.bucket`,
        [minutes, first],
      )
    ).rows;
    const buckets: number[] = [];
    const last = new Map<string, Partial<Record<BoardKey, number>>>();
    const players: RankHistory["players"] = {};
    const of: RankHistory["of"] = {};
    let i = 0;
    while (i < rows.length) {
      const t = new Date(rows[i].bucket).getTime();
      for (; i < rows.length && new Date(rows[i].bucket).getTime() === t; i++) {
        const r = rows[i];
        const cur = { ...(last.get(r.player) ?? {}) };
        for (const k of BOARD_KEYS) {
          const v = r[RANK_COL[k]];
          if (v !== null && v !== undefined) cur[k] = Number(v);
        }
        last.set(r.player, cur);
      }
      const bi = buckets.length;
      buckets.push(t);
      for (const k of BOARD_KEYS) {
        const order = [...last.entries()].filter(([, v]) => v[k] !== undefined).sort((a, b) => b[1][k]! - a[1][k]!);
        (of[k] ??= []).push(order.length);
        // Gleichstand teilt sich den Platz (wie die API): Platz = 1 + Anzahl echt besserer Spieler
        let place = 0;
        order.forEach(([pid, v], idx) => {
          if (idx === 0 || v[k] !== order[idx - 1][1][k]) place = idx + 1;
          const series = ((players[pid] ??= {})[k] ??= []);
          while (series.length < bi) series.push(null);
          series.push(place);
        });
      }
    }

    // Zusatzwerte: gleiche Bündel, Werte aus dem kompakten integer[] (nur jede ~5. Zeile hat es)
    const extraRows = (
      await db.query<{ player: string; bucket: Date; extra_stats: (number | null)[] }>(
        `WITH b AS (${bucketsSql})
         SELECT p.id AS player, b.bucket, h.extra_stats
           FROM players p CROSS JOIN b
           CROSS JOIN LATERAL (
             SELECT extra_stats FROM player_history
              WHERE player = p.id AND at >= b.bucket AND at < b.bucket + make_interval(mins => $1::int) AND extra_stats IS NOT NULL
              ORDER BY at DESC LIMIT 1
           ) h`,
        [minutes, first],
      )
    ).rows;
    const extraByBucket = new Map<number, typeof extraRows>();
    for (const r of extraRows) {
      const t = new Date(r.bucket).getTime();
      (extraByBucket.get(t) ?? extraByBucket.set(t, []).get(t)!).push(r);
    }
    const extra: RankHistory["extra"] = {};
    const lastExtra = new Map<string, (number | null)[]>();
    buckets.forEach((t, bi) => {
      for (const r of extraByBucket.get(t) ?? []) lastExtra.set(r.player, r.extra_stats);
      if (lastExtra.size === 0) return;
      EXTRA_HISTORY_KEYS.forEach((key, ki) => {
        const order = [...lastExtra.entries()]
          .filter(([, values]) => values[ki] !== null && values[ki] !== undefined)
          .sort((a, b) => Number(b[1][ki]) - Number(a[1][ki]));
        let place = 0;
        order.forEach(([pid, values], idx) => {
          if (idx === 0 || Number(values[ki]) !== Number(order[idx - 1][1][ki])) place = idx + 1;
          const series = ((extra[pid] ??= {})[key] ??= []);
          while (series.length < bi) series.push(null);
          series.push(place);
        });
      });
    });
    return { buckets, bucketMinutes: minutes, players, of, extra };
  });
}

/**
 * Platz je Spieler über die Zeit für den Graphen (aus dem Rang-Verlauf, Bündel wie im Profil).
 * Ohne gewählte Spieler: die fünf, die zuletzt am besten platziert waren.
 */
export async function getRankSeries(q: { key: BoardKey | ExtraStatKey; players: string[]; from: number | null; to: number | null }): Promise<{
  series: { id: string; name: string; points: { at: string; v: number }[] }[];
  bucketMinutes: number;
}> {
  const [h, state] = await Promise.all([getRankHistory(), getState()]);
  const isBoard = (BOARD_KEYS as readonly string[]).includes(q.key);
  const seriesOf = (pid: string): (number | null)[] | undefined =>
    isBoard ? h.players[pid]?.[q.key as BoardKey] : h.extra[pid]?.[q.key as ExtraStatKey];
  const lastOf = (pid: string) => [...(seriesOf(pid) ?? [])].reverse().find((v): v is number => v !== null) ?? Infinity;
  const all = [...new Set([...Object.keys(h.players), ...Object.keys(h.extra)])];
  const ids = q.players.length ? q.players : all.filter((pid) => lastOf(pid) < Infinity).sort((a, b) => lastOf(a) - lastOf(b)).slice(0, 5);
  const from = q.from ?? 0;
  const to = q.to ?? Date.now();
  const series = ids.map((id) => {
    const values = seriesOf(id) ?? [];
    const points = h.buckets.flatMap((t, i) => {
      const v = values[i];
      return v !== null && v !== undefined && t >= from && t <= to ? [{ at: new Date(t).toISOString(), v }] : [];
    });
    return { id, name: state.players[id]?.name ?? id, points };
  });
  return { series, bucketMinutes: h.bucketMinutes };
}
