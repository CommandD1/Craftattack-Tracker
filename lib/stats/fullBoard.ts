import "server-only";
import { getDb } from "../core/db";
import { cached } from "../core/statsCache";
import { ensureLoaded, g } from "../core/store";
import { iso } from "../core/storeRows";

/* ---------- Komplette Bestenlisten (alle bekannten Spieler) ---------- */

export interface FullBoardEntry {
  id: string;
  name: string;
  uuid: string;
  value: number;
  /** Zeitpunkt, zu dem der Wert zuletzt in der API zu sehen war */
  at: string;
  online: boolean;
}

const COLUMN: Record<string, string> = {
  playtimeSeconds: "playtime_seconds",
  deaths: "deaths",
  diamonds: "diamonds",
  blocksBroken: "blocks_broken",
  mobsKilled: "mobs_killed",
  distance: "distance",
  damageDealt: "damage_dealt",
  totemsUsed: "totems_used",
  foodEaten: "food_eaten",
  followers: "followers_on_server",
};

/** Letzter bekannter Wert pro Spieler für ein Board, absteigend sortiert. */
export async function getFullBoard(key: string): Promise<FullBoardEntry[]> {
  return cached(`fullBoard:${key}`, 60000, async () => {
    const col = COLUMN[key];
    if (!col) return [];
    await ensureLoaded();
    const db = await getDb();
    const rows = (
      await db.query<{ player: string; at: Date; value: number | string }>(
        // Je Spieler der letzte Wert über den Index (player, at), statt den ganzen Verlauf zu sortieren (~30× schneller)
        `SELECT p.id AS player, h.at, h.value
           FROM players p
           CROSS JOIN LATERAL (
             SELECT at, ${col} AS value FROM player_history
              WHERE player = p.id AND ${col} IS NOT NULL
              ORDER BY at DESC LIMIT 1
           ) h`,
      )
    ).rows;
    const players = g().state?.players ?? {};
    return rows
      .map((r) => {
        const p = players[r.player];
        return {
          id: r.player,
          name: p?.name ?? r.player,
          uuid: p?.uuid ?? "",
          value: Number(r.value),
          at: iso(r.at)!,
          online: p?.online ?? false,
        };
      })
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, "de"));
  });
}
