import "server-only";
import { berlinDay } from "../core/berlin";
import { getDb } from "../core/db";
import { FEED_MIN_DELTA, FEED_SPAN_S, feedDelta, isShownEvent } from "./events";
import type { TrackerEvent } from "../core/types";
import { processShared } from "@/lib/core/processShared";

/**
 * Feed-Schwellen relativ zum jeweiligen Tag: Am Anfang der Staffel sind 2.000 Blöcke am Stück kaum möglich, später
 * Alltag. Je Ereignistyp und Tag (deutsche Zeit) zählen deshalb die auffälligsten DAY_SHARE der Zuwächse dieses Tages,
 * höchstens aber die feste Schwelle aus FEED_MIN_DELTA. So hat jeder Tag seine Höhepunkte, ohne dass der Feed
 * überläuft. Verglichen wird der auf 5 Minuten umgerechnete Zuwachs (feedDelta). Nachträgliche Sammel-Sprünge (meta.catchUp, siehe lib/tracker/eventQuality.ts) zählen nicht mit.
 */
const DAY_SHARE = 0.03;
const CACHE_MS = 30 * 60_000;

const M = processShared("events/feedThresholds", () => ({
  cache: null as { at: number; map: Map<string, number> } | null,
  loading: null as Promise<Map<string, number>> | null,
}));

const dayOf = (iso: string) => berlinDay(Date.parse(iso));

async function load(): Promise<Map<string, number>> {
  const db = await getDb();
  const types = Object.keys(FEED_MIN_DELTA);
  const rows = (
    await db.query<{ type: string; d: string; p: number }>(
      `SELECT type, to_char(at AT TIME ZONE 'Europe/Berlin', 'YYYY-MM-DD') AS d,
              percentile_cont($2) WITHIN GROUP (ORDER BY CASE WHEN type = 'subscription' THEN value
                ELSE delta / least(1, greatest(0.2, coalesce((meta->>'span')::numeric, $3) / $3)) END) AS p
         FROM events
        WHERE type = ANY($1) AND coalesce(meta->>'catchUp', '') <> 'true'
          AND (type <> 'subscription' OR meta->>'serverOnline' = 'true')
        GROUP BY 1, 2`,
      [types, 1 - DAY_SHARE, FEED_SPAN_S],
    )
  ).rows;
  return new Map(rows.map((r) => [`${r.type}|${r.d}`, Number(r.p)]));
}

/** Filter für Feeds: Sammel-Sprünge raus, Zähler ab der Tages-Schwelle */
export async function getFeedFilter(): Promise<(e: TrackerEvent) => boolean> {
  if (!M.cache || Date.now() - M.cache.at > CACHE_MS) {
    M.loading ??= load()
      .then((map) => {
        M.cache = { at: Date.now(), map };
        return map;
      })
      .finally(() => {
        M.loading = null;
      });
    // Erstes Laden abwarten, danach im Hintergrund erneuern
    if (!M.cache) await M.loading;
  }
  const map = M.cache!.map;
  return (e) => {
    if (e.meta?.catchUp === true) return false;
    const fixed = FEED_MIN_DELTA[e.type];
    if (fixed === undefined) return isShownEvent(e);
    const day = map.get(`${e.type}|${dayOf(e.at)}`);
    const min = day === undefined ? fixed : Math.min(fixed, Math.max(1, day));
    return feedDelta(e) >= min;
  };
}

/** Feed-Schwelle für eine Art an einem Tag (gleiche Regel wie getFeedFilter); undefined = keine Schwelle */
export async function getFeedMin(): Promise<(type: TrackerEvent["type"], iso: string) => number | undefined> {
  await getFeedFilter(); // lädt bzw. erneuert den Zwischenspeicher
  const map = M.cache!.map;
  return (type, iso) => {
    const fixed = FEED_MIN_DELTA[type];
    if (fixed === undefined) return undefined;
    const day = map.get(`${type}|${dayOf(iso)}`);
    return day === undefined ? fixed : Math.min(fixed, Math.max(1, day));
  };
}
