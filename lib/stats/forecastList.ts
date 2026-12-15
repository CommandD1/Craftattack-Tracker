import "server-only";
import { getDb } from "../core/db";
import { dayKey, dayStart, shiftDay } from "../core/days";
import { SEASON_START_MS } from "../core/season";
import { createSwrCache } from "../core/swrCache";
import { extraStatSql } from "../players/playerStats";
import { FORECAST_DAYS, getForecast } from "./forecast";
import { prepare, simulate, type PlayerDays, type PlayerForecast } from "./forecastModel";
import type { TopCategory } from "./leaderboards";

/**
 * Prognose für einzelne Listen der Bestenlisten, die nicht im stündlichen Snapshot stehen: ein Item aus den Top 10
 * (`liste=top&item=…`) und „Vielfalt“ (Gesamtwert minus eigene Top 10). Gerechnet wird erst, wenn jemand die Liste
 * öffnet, mit denselben Einstellungen wie die große Prognose; danach eine Stunde zwischengespeichert.
 * Verlauf aus `player_top_history` (seit 21.10.), Spielzeit je Tag aus `player_history`.
 */

export type ListForecast = { day0: string; players: Record<string, PlayerForecast> };

const swr = createSwrCache("stats/forecastList", { maxEntries: 12, idleMs: 60 * 60_000 });
const TTL = 60 * 60_000;
/** Weniger Läufe als die große Prognose: es geht nur um die nächste Bewegung */
const RUNS = 200;
const pause = () => new Promise<void>((r) => setImmediate(r));

function dayIndex(): { first: string; days: number; index: Map<string, number> } {
  const first = dayKey(SEASON_START_MS);
  const today = dayKey(Date.now());
  const index = new Map<string, number>();
  let days = 0;
  for (let d = first; d <= today; d = shiftDay(d, 1)) index.set(d, days++);
  return { first, days, index };
}

type Daily = Map<string, Map<string, number>>; // Spieler → Tag → Wert
const put = (m: Daily, player: string, day: string, v: number) => (m.get(player) ?? m.set(player, new Map()).get(player)!).set(day, v);

/** Spielzeit je Spieler und Berlin-Tag (höchster Stand), für alle Listen gemeinsam */
function playtimeDaily(): Promise<Daily> {
  return swr("playtime", TTL, async () => {
    const db = await getDb();
    const { rows } = await db.query<{ player: string; day: string; v: number }>(
      `SELECT player, to_char((at AT TIME ZONE 'Europe/Berlin')::date, 'YYYY-MM-DD') AS day, max(playtime_seconds)::float8 AS v
         FROM player_history WHERE at >= $1 AND playtime_seconds IS NOT NULL GROUP BY 1, 2`,
      [new Date(dayStart(dayKey(SEASON_START_MS)))],
    );
    const out: Daily = new Map();
    for (const r of rows) put(out, r.player, r.day, Number(r.v));
    return out;
  });
}

/** Ein Item je Tag: höchster Stand, solange es in den Top 10 des Spielers stand */
async function itemDaily(category: TopCategory, item: string): Promise<Daily> {
  const db = await getDb();
  const { rows } = await db.query<{ player: string; day: string; v: number }>(
    `SELECT player, to_char((at AT TIME ZONE 'Europe/Berlin')::date, 'YYYY-MM-DD') AS day, max((tops->$1->>$2)::float8) AS v
       FROM player_top_history WHERE tops->$1 ? $2 GROUP BY 1, 2`,
    [category, item],
  );
  const out: Daily = new Map();
  for (const r of rows) put(out, r.player, r.day, Number(r.v));
  return out;
}

/** Vielfalt je Tag: höchster Gesamtstand des Tages minus Summe der Top 10 im letzten vollständigen Stand des Tages */
async function restDaily(category: TopCategory): Promise<Daily> {
  const db = await getDb();
  const col = category === "blocksBroken" ? "blocks_broken" : category === "mobsKilled" ? "mobs_killed" : extraStatSql(category);
  const [tops, totals] = await Promise.all([
    db.query<{ player: string; day: string; t: Record<string, number> | null }>(
      `SELECT DISTINCT ON (player, day) player, day, t FROM (
         SELECT player, to_char((at AT TIME ZONE 'Europe/Berlin')::date, 'YYYY-MM-DD') AS day, at, tops->$1 AS t
           FROM player_top_history WHERE anchor) x
        ORDER BY player, day, at DESC`,
      [category],
    ),
    db.query<{ player: string; day: string; v: number }>(
      `SELECT player, to_char((at AT TIME ZONE 'Europe/Berlin')::date, 'YYYY-MM-DD') AS day, max(${col})::float8 AS v
         FROM player_history WHERE at >= $1 AND ${col} IS NOT NULL GROUP BY 1, 2`,
      [new Date(dayStart(dayKey(SEASON_START_MS)))],
    ),
  ]);
  const total: Daily = new Map();
  for (const r of totals.rows) put(total, r.player, r.day, Number(r.v));
  const out: Daily = new Map();
  for (const r of tops.rows) {
    const v = total.get(r.player)?.get(r.day);
    const top = Object.values(r.t ?? {});
    if (v === undefined || !top.length) continue;
    put(out, r.player, r.day, Math.max(0, v - top.reduce((s, x) => s + x, 0)));
  }
  return out;
}

/**
 * Prognose einer Liste. `current` = Stand jetzt je Spieler (nur wer in der Liste steht); `id` = Zwischenspeicher-Schlüssel.
 * null, wenn die große Prognose (für die Einstellungen) fehlt.
 */
export function getListForecast(id: string, current: Map<string, number>, load: () => Promise<Daily>): Promise<ListForecast | null> {
  return swr(`list:${id}`, TTL, async () => {
    const [snap, pt, series] = await Promise.all([getForecast().catch(() => null), playtimeDaily(), load()]);
    const fc = snap?.value;
    if (!fc) return null;
    const { first, days, index } = dayIndex();
    const ids = [...new Set([...current.keys(), ...pt.keys()])];
    const list: PlayerDays[] = ids.map((pid) => {
      const values = [Array<number | null>(days).fill(null), Array<number | null>(days).fill(null)];
      for (const [d, v] of pt.get(pid) ?? []) {
        const i = index.get(d);
        if (i !== undefined) values[0][i] = v;
      }
      for (const [d, v] of series.get(pid) ?? []) {
        const i = index.get(d);
        if (i !== undefined) values[1][i] = v;
      }
      return { id: pid, values };
    });
    const prepared = list.map((p) => prepare(p, days - 1));
    // Spielzeit nur als Taktgeber, nicht in der Liste
    const start = list.map((p) => Float64Array.from([NaN, current.get(p.id) ?? NaN]));
    const now = Date.now();
    const endOfDay = dayStart(shiftDay(dayKey(now), 1));
    const weekday = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7;
    const { results } = await simulate(
      {
        players: prepared,
        start,
        end: days - 1,
        day0Weekday: weekday,
        firstShare: Math.min(1, Math.max(0, (endOfDay - now) / 86_400_000)),
        horizon: FORECAST_DAYS,
        runs: RUNS,
        par: fc.params,
        seed: Math.floor(now / 3_600_000),
      },
      pause,
    );
    const players: Record<string, PlayerForecast> = {};
    list.forEach((p, i) => {
      const f = results[1][i];
      if (f) players[p.id] = f;
    });
    return { day0: dayKey(now), players };
  });
}

export const itemForecast = (category: TopCategory, item: string, current: Map<string, number>) =>
  getListForecast(`item:${category}:${item}`, current, () => itemDaily(category, item));
export const restForecast = (category: TopCategory, current: Map<string, number>) => getListForecast(`rest:${category}`, current, () => restDaily(category));
