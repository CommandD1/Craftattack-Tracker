import "server-only";
import { connection } from "next/server";
import { getDb } from "../core/db";
import { keep, keptKey, loadKept, snapshot } from "../core/snapshots";
import type { TotalsPoint, TrackerEvent } from "../core/types";
import { cached } from "../core/statsCache";
import { ensureLoaded } from "../core/store";
import { type EventRow, type HistoryRow, bucketMinutes, rowToEvent, rowToPoint } from "../core/storeRows";
import { processShared } from "@/lib/core/processShared";

/** Summen und Rekorde der Statistik-Seite */

/** Kompletter Server-Verlauf (Online, Live, Zuschauer, Spielzeit, Tode), auf ~1500 Punkte gebündelt (Maximum pro Bündel). */
export async function getHistoryAll(): Promise<{ points: TotalsPoint[]; bucketMinutes: number }> {
  return cached("historyAll", 60_000, async () => {
    await ensureLoaded();
    const db = await getDb();
    const first = (await db.query<{ at: Date }>(`SELECT min(at) AS at FROM history`)).rows[0]?.at ?? null;
    const minutes = bucketMinutes(first, 1500, 1);
    const rows = (
      await db.query<HistoryRow>(
        `SELECT to_timestamp(floor(extract(epoch FROM at) / ($1 * 60)) * ($1 * 60)) AS at,
                max(online_count) AS online_count, max(player_count) AS player_count,
                max(live_count) AS live_count, max(viewers) AS viewers,
                max(playtime_seconds) AS playtime_seconds, max(deaths) AS deaths
           FROM history GROUP BY 1 ORDER BY 1`,
        [minutes],
      )
    ).rows;
    return { points: rows.map(rowToPoint), bucketMinutes: minutes };
  });
}

interface TotalsSeriesPoint {
  at: string;
  diamonds: number;
  blocksBroken: number;
  mobsKilled: number;
  distance: number;
  damageDealt: number;
  totemsUsed: number;
  foodEaten: number;
}

/** Summe aller Spieler je Zähler über die Zeit (letzter Wert je Spieler wird fortgeschrieben). */
/** Summen-Kurven aller Spieler: liest den gesamten Spieler-Verlauf, deshalb im Tracker vorberechnet (lib/core/snapshotJobs.ts) */
export const BOARD_TOTALS_SNAPSHOT = "board-totals";
export const BOARD_TOTALS_MS = 10 * 60_000;

export async function getBoardTotalsOverTime(): Promise<{ points: TotalsSeriesPoint[]; bucketMinutes: number }> {
  await connection();
  return cached("boardTotals", 60_000, async () => (await snapshot(BOARD_TOTALS_SNAPSHOT, computeBoardTotals, BOARD_TOTALS_MS)).value);
}

type TotalsRow = { player: string; bucket: Date; diamonds: number | null; blocks_broken: number | null; mobs_killed: number | null; distance: number | string | null; damage_dealt: number | string | null; totems_used: number | null; food_eaten: number | null };
const M = processShared("stats/totals", () => ({
  totalsBase: null as { minutes: number; day: number; cut: Date; rows: TotalsRow[] } | null,
}));

/** Letzter Stand je Spieler und Abschnitt für Verlaufspunkte in [from, to) (null = offen; Grenzen auf Abschnitte ausgerichtet) */
async function totalsRows(minutes: number, from: Date | null, to: Date | null): Promise<TotalsRow[]> {
  const db = await getDb();
  return (
    await db.query<TotalsRow>(
      `SELECT DISTINCT ON (player, bucket) player, bucket, diamonds, blocks_broken, mobs_killed, distance, damage_dealt, totems_used, food_eaten
         FROM (SELECT player, at, diamonds, blocks_broken, mobs_killed, distance, damage_dealt, totems_used, food_eaten,
                      to_timestamp(floor(extract(epoch FROM at) / ($1 * 60)) * ($1 * 60)) AS bucket
                 FROM player_history
                WHERE (diamonds IS NOT NULL OR blocks_broken IS NOT NULL OR mobs_killed IS NOT NULL OR distance IS NOT NULL
                   OR damage_dealt IS NOT NULL OR totems_used IS NOT NULL OR food_eaten IS NOT NULL)
                  AND ($2::timestamptz IS NULL OR at >= $2) AND ($3::timestamptz IS NULL OR at < $3)) x
        ORDER BY player, bucket, at DESC`,
      [minutes, from, to],
    )
  ).rows;
}

/** Ohne Request-Kontext (auch im Tracker nutzbar) */
export async function computeBoardTotals(): Promise<{ points: TotalsSeriesPoint[]; bucketMinutes: number }> {
  {
    await ensureLoaded();
    const db = await getDb();
    const first = (await db.query<{ at: Date }>(`SELECT min(at) AS at FROM player_history`)).rows[0]?.at ?? null;
    const minutes = bucketMinutes(first, 800, 5);
    // Abgeschlossene Abschnitte (älter als zwei Tage) einmal je Tag lesen, sonst nur die letzten zwei Tage (vorher ~11 s
    // für den ganzen Verlauf alle 10 Minuten). Ändert sich die Abschnittslänge, alles neu
    const step = minutes * 60_000;
    const day = Math.floor(Date.now() / 86_400_000);
    const cut = new Date(Math.floor((day * 86_400_000 - 86_400_000) / step) * step);
    if (M.totalsBase?.minutes !== minutes || M.totalsBase.day !== day) {
      // Abgelegt mit Abschnitten als ms (JSON kennt kein Date)
      type Kept = { minutes: number; day: number; rows: (Omit<TotalsRow, "bucket"> & { bucket: number })[] };
      const key = keptKey("summen", [totalsRows]);
      const kept = await loadKept<Kept>(key);
      if (kept && kept.minutes === minutes && kept.day === day) M.totalsBase = { minutes, day, cut, rows: kept.rows.map((r) => ({ ...r, bucket: new Date(r.bucket) })) };
      else {
        M.totalsBase = { minutes, day, cut, rows: await totalsRows(minutes, null, cut) };
        await keep(key, { minutes, day, rows: M.totalsBase.rows.map((r) => ({ ...r, bucket: r.bucket.getTime() })) } satisfies Kept);
      }
    }
    const rows = [...M.totalsBase.rows, ...(await totalsRows(minutes, cut, null))];
    // Nach Bündel sortieren und je Spieler den letzten Stand fortschreiben
    rows.sort((a, b) => a.bucket.getTime() - b.bucket.getTime());
    const last = new Map<string, TotalsSeriesPoint>();
    const points: TotalsSeriesPoint[] = [];
    let i = 0;
    while (i < rows.length) {
      const t = rows[i].bucket.getTime();
      for (; i < rows.length && rows[i].bucket.getTime() === t; i++) {
        const r = rows[i];
        const prev = last.get(r.player);
        last.set(r.player, {
          at: "",
          diamonds: r.diamonds ?? prev?.diamonds ?? 0,
          blocksBroken: r.blocks_broken ?? prev?.blocksBroken ?? 0,
          mobsKilled: r.mobs_killed ?? prev?.mobsKilled ?? 0,
          distance: r.distance === null ? (prev?.distance ?? 0) : Number(r.distance),
          damageDealt: r.damage_dealt === null ? (prev?.damageDealt ?? 0) : Number(r.damage_dealt),
          totemsUsed: r.totems_used ?? prev?.totemsUsed ?? 0,
          foodEaten: r.food_eaten ?? prev?.foodEaten ?? 0,
        });
      }
      const sum: TotalsSeriesPoint = { at: new Date(t).toISOString(), diamonds: 0, blocksBroken: 0, mobsKilled: 0, distance: 0, damageDealt: 0, totemsUsed: 0, foodEaten: 0 };
      for (const v of last.values()) {
        sum.diamonds += v.diamonds;
        sum.blocksBroken += v.blocksBroken;
        sum.mobsKilled += v.mobsKilled;
        sum.distance += v.distance;
        sum.damageDealt += v.damageDealt;
        sum.totemsUsed += v.totemsUsed;
        sum.foodEaten += v.foodEaten;
      }
      points.push(sum);
    }
    return { points, bucketMinutes: minutes };
  }
}

interface DayCount {
  day: string; // YYYY-MM-DD (Europe/Berlin)
  value: number;
}

/** Summe eines Zähler-Ereignistyps pro Tag (z. B. Tode), inkl. Tage ohne Wert = 0. */
export async function getDailyEventSum(type: TrackerEvent["type"]): Promise<DayCount[]> {
  return cached(`daily:${type}`, 60_000, async () => {
    await ensureLoaded();
    const db = await getDb();
    const rows = (
      await db.query<{ day: string; value: number | string }>(
        `SELECT to_char(at AT TIME ZONE 'Europe/Berlin', 'YYYY-MM-DD') AS day, coalesce(sum(delta), 0) AS value
           FROM events WHERE type = $1 GROUP BY 1 ORDER BY 1`,
        [type],
      )
    ).rows;
    return rows.map((r) => ({ day: r.day, value: Number(r.value) }));
  });
}

/** Die größten Einzel-Ereignisse eines Typs (z. B. größte Diabank-Einzahlung auf einmal). */
/** Größte Ereignisse einer Art (nach `delta`); mit `player` nur die dieses Spielers */
export async function getBiggestEvents(type: TrackerEvent["type"], limit = 1, player?: string): Promise<TrackerEvent[]> {
  return cached(`biggest:${type}:${limit}:${player ?? ""}`, 60_000, async () => {
    await ensureLoaded();
    const db = await getDb();
    const rows = (
      player
        ? await db.query<EventRow>(`SELECT * FROM events WHERE type = $1 AND player = $3 ORDER BY delta DESC NULLS LAST LIMIT $2`, [type, limit, player])
        : await db.query<EventRow>(`SELECT * FROM events WHERE type = $1 AND player IS NOT NULL ORDER BY delta DESC NULLS LAST LIMIT $2`, [type, limit])
    ).rows;
    return rows.map(rowToEvent);
  });
}
