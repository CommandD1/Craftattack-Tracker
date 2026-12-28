import "server-only";
import { getDb } from "../core/db";
import { shiftDay } from "../core/days";
import { processShared } from "../core/processShared";
import { createSwrCache } from "../core/swrCache";
import { BOARD_ORDER } from "../stats/boards";
import type { BoardKey } from "../core/types";

/**
 * Stand der neun Hauptwerte je Spieler am Ende jedes Tages (Berlin), für die Gruppenauswertung (teamBoard.ts).
 * Die ganze Staffel zu lesen dauert einige Sekunden; vergangene Tage ändern sich nicht mehr, deshalb fragt eine
 * Aktualisierung nur die letzten zwei Tage neu ab.
 */
const COLS: Record<BoardKey, string> = {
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
 * Diese Werte gab es bis zur ersten Abfrage aller Spielerseiten am 20.10. nur für die Top 10 jeder Liste; die übrigen
 * (Blöcke, Mobs, Strecke, Tode, Diabank) sind seit dem Start für alle bekannt.
 */
const LATE = new Set<BoardKey>(["playtimeSeconds", "damageDealt", "totemsUsed", "foodEaten"]);
const ALL_KNOWN = "2026-10-20";
/** Zähler, die der Tracker zwischendurch schätzt und später nach unten korrigiert (Spielzeit am 24.10. bei 30 Spielern) */
const CORRECTED = new Set<BoardKey>(["playtimeSeconds", "deaths"]);

export interface DailyTotals {
  /** Kalendertage, lückenlos */
  days: string[];
  /** Je Spieler je Kennzahl (Reihenfolge BOARD_ORDER) der Stand am Tagesende; ohne neue Messung gilt der letzte weiter */
  of: Map<string, Float64Array[]>;
  /** Je Kennzahl der erste Tag (Index), ab dem die Werte aller Spieler bekannt sind */
  from: number[];
}

type Raw = Map<string, Map<string, (number | null)[]>>;
const raw = processShared("community/dailyTotals", () => ({ last: null as string | null, rows: new Map() as Raw }));
const cached = createSwrCache("community/dailyTotals", { maxEntries: 1, idleMs: 24 * 60 * 60_000 });

async function load(): Promise<DailyTotals> {
  const db = await getDb();
  const rows = (
    await db.query<{ player: string; day: string } & Record<string, number | string | null>>(
      `SELECT player, to_char(at AT TIME ZONE 'Europe/Berlin', 'YYYY-MM-DD') AS day, ${BOARD_ORDER.map((k, i) => `max(${COLS[k]}) AS v${i}`).join(", ")}
         FROM player_history ${raw.last ? "WHERE at >= ($1::date)::timestamp AT TIME ZONE 'Europe/Berlin'" : ""} GROUP BY 1, 2`,
      raw.last ? [shiftDay(raw.last, -1)] : [],
    )
  ).rows;
  for (const r of rows) {
    const of = raw.rows.get(r.player) ?? raw.rows.set(r.player, new Map()).get(r.player)!;
    of.set(r.day, BOARD_ORDER.map((_, i) => (r[`v${i}`] == null ? null : Number(r[`v${i}`]))));
  }
  const all = [...new Set([...raw.rows.values()].flatMap((m) => [...m.keys()]))].sort();
  if (!all.length) return { days: [], of: new Map(), from: [] };
  raw.last = all.at(-1)!;
  const days: string[] = [];
  for (let d = all[0]; d <= raw.last; d = shiftDay(d, 1)) days.push(d);
  const of = new Map<string, Float64Array[]>();
  for (const [player, byDay] of raw.rows) {
    const out = BOARD_ORDER.map(() => new Float64Array(days.length));
    days.forEach((day, d) => {
      const v = byDay.get(day);
      out.forEach((line, i) => (line[d] = v?.[i] ?? (d ? line[d - 1] : 0)));
    });
    // Ein Zähler kann nicht sinken: war ein Stand höher als ein späterer, war er zu hoch geschätzt
    BOARD_ORDER.forEach((k, i) => {
      if (CORRECTED.has(k)) for (let d = days.length - 2; d >= 0; d--) out[i][d] = Math.min(out[i][d], out[i][d + 1]);
    });
    of.set(player, out);
  }
  const known = Math.max(0, days.indexOf(ALL_KNOWN));
  return { days, of, from: BOARD_ORDER.map((k) => (LATE.has(k) ? known : 0)) };
}

export const getDailyTotals = (): Promise<DailyTotals> => cached("alle", 15 * 60_000, load);
