import "server-only";
import { getDb } from "../core/db";
import { dayKey, dayStart, shiftDay } from "../core/days";
import { SEASON_START_MS } from "../core/season";
import { snapshot } from "../core/snapshots";
import { getState } from "../core/store";
import { extraStatSql, type ExtraStatKey } from "../players/playerStats";
import { backtest, FORECAST_EXTRA, FORECAST_KEYS, FORECAST_MAIN, prepare, score, simulate, type Accuracy, type Params, type PlayerDays, type PlayerForecast, DEFAULT_PARAMS } from "./forecastModel";

/**
 * Ranglisten-Prognose (/prognose, Spielerprofil): Daten aus player_history, Rechnung in lib/stats/forecastModel.ts.
 * Der Tracker rechnet stündlich vor (Snapshot), die Einstellungen wählt einmal am Tag ein Rückblick-Test.
 */

export const FORECAST_SNAPSHOT = "forecast";
export const FORECAST_MS = 60 * 60_000;
const PARAMS_SNAPSHOT = "forecast-params";
const PARAMS_MS = 24 * 60 * 60_000;
/** So weit in die Zukunft (Tage) und so viele Durchläufe */
export const FORECAST_DAYS = 60;
const RUNS = 400;
const TUNE_RUNS = 100;
const TUNE_CUTS = [7, 14, 21, 28];
/** Kandidaten rund um das, was sich im Test am 14.12.2026 bewährt hat (Halbwertszeit 3 Tage, Trend) */
const TUNE_GRID: Params[] = [2, 3, 5].flatMap((half) => [0.5, 1, 1.5].map((trend) => ({ half, weekday: 1, trend })));

const COLS = [
  ...["playtime_seconds", "diamonds", "deaths", "blocks_broken", "mobs_killed", "distance", "damage_dealt", "totems_used", "food_eaten"],
  ...FORECAST_EXTRA.map((k) => extraStatSql(k)),
];

export interface Forecast {
  /** Berlin-Tag von Tag 0 (heute bei der Rechnung) */
  day0: string;
  horizon: number;
  runs: number;
  params: Params;
  /** Wochentrend der Spielzeit aller Spieler (1 = gleich) */
  trend: number;
  accuracy: Accuracy | null;
  /** Spieler → Wert → Prognose */
  players: Record<string, Partial<Record<(typeof FORECAST_KEYS)[number], PlayerForecast>>>;
}

const pause = () => new Promise<void>((r) => setImmediate(r));

/** Tagesstände aller Spieler seit Staffelbeginn (Berlin-Tage); Tag `days - 1` ist heute */
async function loadDays(): Promise<{ players: PlayerDays[]; days: number; first: string }> {
  const db = await getDb();
  const first = dayKey(SEASON_START_MS);
  const today = dayKey(Date.now());
  let days = 0;
  for (let d = first; d <= today; d = shiftDay(d, 1)) days++;
  const r = await db.query<Record<string, string | number | null> & { player: string; day: string }>(
    `SELECT player, to_char((at AT TIME ZONE 'Europe/Berlin')::date, 'YYYY-MM-DD') AS day, ${COLS.map((c, i) => `max(${c})::float8 AS c${i}`).join(", ")}
       FROM player_history WHERE at >= $1 GROUP BY 1, 2`,
    [new Date(dayStart(first))],
  );
  const by = new Map<string, PlayerDays>();
  const index = new Map<string, number>();
  for (let d = first, i = 0; i < days; d = shiftDay(d, 1), i++) index.set(d, i);
  for (const row of r.rows) {
    const i = index.get(row.day);
    if (i === undefined) continue;
    let p = by.get(row.player);
    if (!p) by.set(row.player, (p = { id: row.player, values: FORECAST_KEYS.map(() => Array<number | null>(days).fill(null)) }));
    COLS.forEach((_, k) => {
      const v = row[`c${k}`];
      if (v !== null && v !== undefined) p!.values[k][i] = Number(v);
    });
  }
  return { players: [...by.values()], days, first };
}

/** Wochentag (0 = Montag) eines Berlin-Tags */
const weekday = (day: string) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;

/** Einstellungen per Rückblick-Test (bis gestern; heute ist noch nicht vorbei) */
async function tune(): Promise<{ params: Params; accuracy: Accuracy | null }> {
  const { players, days, first } = await loadDays();
  const prepared = players.map((p) => prepare(p, days - 1));
  let best: { params: Params; accuracy: Accuracy; s: number } | null = null;
  for (const par of TUNE_GRID) {
    const a = await backtest(prepared, days - 1, weekday(first), par, TUNE_CUTS, TUNE_RUNS, pause);
    const s = score(a);
    if (!best || s < best.s) best = { params: par, accuracy: a, s };
    await pause();
  }
  return best ? { params: best.params, accuracy: best.accuracy } : { params: DEFAULT_PARAMS, accuracy: null };
}

async function compute(): Promise<Forecast> {
  const { value: tuned } = await snapshot(PARAMS_SNAPSHOT, tune, PARAMS_MS);
  const { players, days, first } = await loadDays();
  const state = await getState();
  // Alle Spieler mit Stand in den Listen, auch ohne Verlauf (die bleiben stehen)
  const ids = new Set([...players.map((p) => p.id), ...Object.keys(state.players)]);
  const byId = new Map(players.map((p) => [p.id, p]));
  const list = [...ids].map((id) => byId.get(id) ?? { id, values: FORECAST_KEYS.map(() => Array<number | null>(days).fill(null)) });
  // Training bis gestern; heute läuft noch und wird als Rest des Tages simuliert
  const prepared = list.map((p) => prepare(p, days - 1));
  const start = list.map((p, i) =>
    Float64Array.from(FORECAST_KEYS, (key, k) => {
      const sp = state.players[p.id];
      if (k >= FORECAST_MAIN.length) {
        // Zusatzwert: wie /bestenlisten nur mit Stand über 0 in der Liste
        const v = sp?.detail?.stats[key as ExtraStatKey];
        return typeof v === "number" && v > 0 ? v : NaN;
      }
      const live = sp?.stats[key as (typeof FORECAST_MAIN)[number]];
      if (typeof live === "number") return live;
      const lv = prepared[i].level[k][days - 2];
      const today = p.values[k][days - 1];
      return today ?? lv;
    }),
  );
  const now = Date.now();
  const endOfDay = dayStart(shiftDay(dayKey(now), 1));
  const firstShare = Math.min(1, Math.max(0, (endOfDay - now) / 86_400_000));
  const { results, trend } = await simulate(
    { players: prepared, start, end: days - 1, day0Weekday: weekday(first), firstShare, horizon: FORECAST_DAYS, runs: RUNS, par: tuned.params, seed: Math.floor(now / 3_600_000) },
    pause,
  );
  const out: Forecast["players"] = {};
  list.forEach((p, i) => {
    const row: Forecast["players"][string] = {};
    FORECAST_KEYS.forEach((key, k) => {
      const f = results[k][i];
      if (f) row[key] = f;
    });
    if (Object.keys(row).length) out[p.id] = row;
  });
  return { day0: dayKey(now), horizon: FORECAST_DAYS, runs: RUNS, params: tuned.params, trend, accuracy: tuned.accuracy, players: out };
}

export function getForecast() {
  return snapshot(FORECAST_SNAPSHOT, compute, FORECAST_MS);
}
