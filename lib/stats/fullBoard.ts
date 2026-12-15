import "server-only";
import { getDb } from "../core/db";
import { cached } from "../core/statsCache";
import { createSwrCache } from "../core/swrCache";
import type { BoardKey } from "../core/types";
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

const swr = createSwrCache("stats/fullBoard", { maxEntries: 16 });

/**
 * Zeitpunkt je Spieler, zu dem der Wert zuletzt im Verlauf stand. Teuer (je Spieler rückwärts durch den Verlauf, bei
 * den Zusatzwerten sind ~70 % der Zeilen leer: ~1,5 s je Liste) und nur für „Stand vor …“ nötig, daher 10 Minuten alt
 * sein dürfen und im Hintergrund erneuert
 */
function lastAt(col: string): Promise<Map<string, { at: string; value: number }>> {
  return swr(col, 10 * 60_000, async () => {
    const db = await getDb();
    const rows = (
      await db.query<{ player: string; at: Date; value: number | string }>(
        // Je Spieler der letzte Wert über den Index (player, at), statt den ganzen Verlauf zu sortieren
        `SELECT p.id AS player, h.at, h.value
           FROM players p
           CROSS JOIN LATERAL (
             SELECT at, ${col} AS value FROM player_history
              WHERE player = p.id AND ${col} IS NOT NULL
              ORDER BY at DESC LIMIT 1
           ) h`,
      )
    ).rows;
    return new Map(rows.map((r) => [r.player, { at: iso(r.at)!, value: Number(r.value) }]));
  });
}

/**
 * Letzter bekannter Wert pro Spieler für ein Board, absteigend sortiert. Werte aus dem Tracker-Stand im Speicher (dieselben
 * wie der letzte Verlaufspunkt, geprüft 9.12.2026); Follower stehen nur im Verlauf.
 */
export async function getFullBoard(key: string): Promise<FullBoardEntry[]> {
  return cached(`fullBoard:${key}`, 60000, async () => {
    const col = COLUMN[key];
    if (!col) return [];
    await ensureLoaded();
    const [seen, players] = [await lastAt(col), g().state?.players ?? {}];
    const fromState = key !== "followers";
    const ids = fromState ? Object.keys(players).filter((id) => typeof players[id].stats?.[key as BoardKey] === "number") : [...seen.keys()];
    return ids
      .map((id) => {
        const p = players[id];
        const h = seen.get(id);
        return {
          id,
          name: p?.name ?? id,
          uuid: p?.uuid ?? "",
          value: fromState ? Number(p.stats[key as BoardKey]) : (h?.value ?? 0),
          // Neuer als der Verlauf von vor höchstens 10 Minuten: dann ist der Wert gerade erst gekommen
          at: h && (!fromState || h.value === Number(p.stats[key as BoardKey])) ? h.at : new Date().toISOString(),
          online: p?.online ?? false,
        };
      })
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, "de"));
  });
}
