import "server-only";
import { trackedSecondsOf } from "../players/playtime";
import { getDb } from "../core/db";
import { ensureLoaded, getState } from "../core/store";
import { getAllSessions } from "../players/sessions";
import { getTopSnapshotsAt } from "../players/playerHistory";
import type { BoardKey } from "../core/types";
import { BOARD_KEYS } from "../core/types";
import { extraStatSql, type ExtraStatKey } from "../players/playerStats";
import type { TopCategory } from "./leaderboards";
import { cached } from "./analyticsCache";

/** Rang je Spieler vor 24 h in jedem Board (aus player_history), für ▲/▼ in den Bestenlisten. */
export async function getBoardRanksBefore(hoursAgo = 24): Promise<Partial<Record<BoardKey, Record<string, number>>>> {
  return cached(`ranksBefore:${hoursAgo}`, 300_000, async () => {
    await ensureLoaded();
    const db = await getDb();
    const cutoff = new Date(Date.now() - hoursAgo * 3600_000);
    type RankRow = {
      player: string;
      playtime_seconds: number | string | null;
      deaths: number | string | null;
      diamonds: number | string | null;
      blocks_broken: number | string | null;
      mobs_killed: number | string | null;
      distance: number | string | null;
      damage_dealt: number | string | null;
      totems_used: number | string | null;
      food_eaten: number | string | null;
    };
    const rows = (
      await db.query<RankRow>(
        `WITH known_players AS (
           -- nicht DISTINCT über den ganzen Verlauf: das las jedes Mal über eine Million Zeilen
           SELECT p.id AS player FROM players p WHERE EXISTS (SELECT 1 FROM player_history h WHERE h.player = p.id AND h.at <= $1)
         )
         SELECT players.player, playtime.playtime_seconds, deaths.deaths, diamonds.diamonds,
                blocks.blocks_broken, mobs.mobs_killed, distance.distance,
                damage.damage_dealt, totems.totems_used, food.food_eaten
           FROM known_players players
           LEFT JOIN LATERAL (
             SELECT playtime_seconds FROM player_history
              WHERE player = players.player AND at <= $1 AND playtime_seconds IS NOT NULL
              ORDER BY at DESC LIMIT 1
           ) playtime ON true
           LEFT JOIN LATERAL (
             SELECT deaths FROM player_history
              WHERE player = players.player AND at <= $1 AND deaths IS NOT NULL
              ORDER BY at DESC LIMIT 1
           ) deaths ON true
           LEFT JOIN LATERAL (
             SELECT diamonds FROM player_history
              WHERE player = players.player AND at <= $1 AND diamonds IS NOT NULL
              ORDER BY at DESC LIMIT 1
           ) diamonds ON true
           LEFT JOIN LATERAL (
             SELECT blocks_broken FROM player_history
              WHERE player = players.player AND at <= $1 AND blocks_broken IS NOT NULL
              ORDER BY at DESC LIMIT 1
           ) blocks ON true
           LEFT JOIN LATERAL (
             SELECT mobs_killed FROM player_history
              WHERE player = players.player AND at <= $1 AND mobs_killed IS NOT NULL
              ORDER BY at DESC LIMIT 1
           ) mobs ON true
           LEFT JOIN LATERAL (
             SELECT distance FROM player_history
              WHERE player = players.player AND at <= $1 AND distance IS NOT NULL
              ORDER BY at DESC LIMIT 1
           ) distance ON true
           LEFT JOIN LATERAL (
             SELECT damage_dealt FROM player_history
              WHERE player = players.player AND at <= $1 AND damage_dealt IS NOT NULL
              ORDER BY at DESC LIMIT 1
           ) damage ON true
           LEFT JOIN LATERAL (
             SELECT totems_used FROM player_history
              WHERE player = players.player AND at <= $1 AND totems_used IS NOT NULL
              ORDER BY at DESC LIMIT 1
           ) totems ON true
           LEFT JOIN LATERAL (
             SELECT food_eaten FROM player_history
              WHERE player = players.player AND at <= $1 AND food_eaten IS NOT NULL
              ORDER BY at DESC LIMIT 1
           ) food ON true`,
        [cutoff],
      )
    ).rows;
    const col: Record<BoardKey, keyof Omit<RankRow, "player">> = {
      playtimeSeconds: "playtime_seconds",
      deaths: "deaths",
      diamonds: "diamonds",
      blocksBroken: "blocks_broken",
      mobsKilled: "mobs_killed",
      distance: "distance",
      damageDealt: "damage_dealt",
      totemsUsed: "totems_used",
      foodEaten: "food_eaten",
    };
    const out: Partial<Record<BoardKey, Record<string, number>>> = {};
    for (const key of BOARD_KEYS) {
      const ranked = rows
        .filter((row) => row[col[key]] !== null)
        .sort((a, b) => Number(b[col[key]]) - Number(a[col[key]]));
      out[key] = Object.fromEntries(ranked.map((row, index) => [row.player, index + 1]));
    }

    return out;
  });
}

/** Letzter Wert je Spieler bis `cutoff` für einen Spaltenausdruck aus `player_history` (feste Ausdrücke, nie aus der Anfrage) */
async function playerValuesAt(column: string, cutoff: Date): Promise<Map<string, number>> {
  const db = await getDb();
  const rows = (
    await db.query<{ player: string; v: number | string }>(
      `WITH known_players AS (SELECT p.id AS player FROM players p WHERE EXISTS (SELECT 1 FROM player_history h WHERE h.player = p.id AND h.at <= $1))
       SELECT players.player, x.v
         FROM known_players players
         JOIN LATERAL (
           SELECT ${column} AS v FROM player_history
            WHERE player = players.player AND at <= $1 AND ${column} IS NOT NULL
            ORDER BY at DESC LIMIT 1
         ) x ON true`,
      [cutoff],
    )
  ).rows;
  return new Map(rows.map((r) => [r.player, Number(r.v)]));
}

/** Rangfolge (1 = bester) aus Werten; nur Werte über 0, wie in den Bestenlisten */
function ranksOf(values: Map<string, number>): Record<string, number> {
  const ranked = [...values].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(ranked.map(([player], i) => [player, i + 1]));
}

/** Rang je Spieler in einer Zusatzwert-Liste vor `hoursAgo` Stunden (Verlauf in `player_history.extra_stats`, alle 5 Min) */
export async function getExtraRanksBefore(key: ExtraStatKey, hoursAgo = 24): Promise<Record<string, number>> {
  return cached(`extraRanksBefore:${key}:${hoursAgo}`, 300_000, async () => {
    await ensureLoaded();
    return ranksOf(await playerValuesAt(extraStatSql(key), new Date(Date.now() - hoursAgo * 3600_000)));
  });
}

/**
 * Rang je Spieler vor `hoursAgo` Stunden in der Liste eines einzelnen Items (`itemKey`) oder, ohne `itemKey`,
 * in der Vielfalt-Liste der Kategorie (Gesamtwert damals minus Summe der damaligen Top 10).
 */
export async function getTopRanksBefore(category: TopCategory, hoursAgo = 24, itemKey?: string): Promise<Record<string, number>> {
  return cached(`topRanksBefore:${category}:${itemKey ?? "*"}:${hoursAgo}`, 300_000, async () => {
    await ensureLoaded();
    const cutoff = new Date(Date.now() - hoursAgo * 3600_000);
    const snapshots = await getTopSnapshotsAt(cutoff);
    const values = new Map<string, number>();
    if (itemKey) {
      for (const [player, tops] of snapshots) {
        const v = tops[category]?.[itemKey];
        if (typeof v === "number") values.set(player, v);
      }
      return ranksOf(values);
    }
    const totalColumn = category === "blocksBroken" ? "blocks_broken" : category === "mobsKilled" ? "mobs_killed" : extraStatSql(category);
    const totals = await playerValuesAt(totalColumn, cutoff);
    for (const [player, tops] of snapshots) {
      const total = totals.get(player);
      const top = Object.values(tops[category] ?? {});
      if (total === undefined || top.length === 0) continue;
      values.set(player, Math.max(0, total - top.reduce((s, v) => s + v, 0)));
    }
    return ranksOf(values);
  });
}

/** Rang je Spieler in der Follower-Bestenliste vor `hoursAgo` Stunden. */
export async function getFollowerRanksBefore(hoursAgo = 24): Promise<Record<string, number>> {
  return cached(`followerRanksBefore:${hoursAgo}`, 300_000, async () => {
    await ensureLoaded();
    const db = await getDb();
    const cutoff = new Date(Date.now() - hoursAgo * 3600_000);
    const rows = (
      await db.query<{ player: string; value: number | string }>(
        `SELECT DISTINCT ON (player) player, followers_on_server AS value
           FROM player_history
          WHERE at <= $1 AND followers_on_server IS NOT NULL
          ORDER BY player, at DESC`,
        [cutoff],
      )
    ).rows;
    rows.sort((a, b) => Number(b.value) - Number(a.value));
    return Object.fromEntries(rows.map((row, index) => [row.player, index + 1]));
  });
}

/**
 * Rang je Spieler vor `hoursAgo` Stunden in der Dauergäste-Liste (Online-Zeit laut Tracker).
 * Rückgerechnet aus den Sessions: aktuelle Tracker-Sekunden minus Online-Zeit innerhalb des Zeitfensters.
 */
export async function getTrackedRanksBefore(hoursAgo = 24): Promise<Record<string, number>> {
  return cached(`trackedRanksBefore:${hoursAgo}`, 300_000, async () => {
    const [state, sessions] = await Promise.all([getState(), getAllSessions()]);
    const now = Date.now();
    const cutoff = now - hoursAgo * 3600_000;
    const recent = new Map<string, number>();
    for (const s of sessions) {
      const start = Date.parse(s.start);
      const end = s.end ? Date.parse(s.end) : now;
      const overlap = Math.min(end, now) - Math.max(start, cutoff);
      if (overlap > 0) recent.set(s.player, (recent.get(s.player) ?? 0) + overlap / 1000);
    }
    const rows: { id: string; value: number }[] = [];
    for (const p of Object.values(state.players)) {
      const nowSecs = trackedSecondsOf(p, now);
      const before = nowSecs - (recent.get(p.id) ?? 0);
      // Nur wer damals schon Online-Zeit hatte (und vor dem Zeitpunkt überhaupt bekannt war), hatte einen Platz
      if (before > 0 && Date.parse(p.firstSeen) <= cutoff) rows.push({ id: p.id, value: before });
    }
    rows.sort((a, b) => b.value - a.value);
    return Object.fromEntries(rows.map((r, i) => [r.id, i + 1]));
  });
}
