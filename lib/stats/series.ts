import "server-only";
import { onServerSql } from "../players/onServer";
import { getDb } from "../core/db";
import { getEarningsSeries, getSubsSeries } from "../twitch/earnings";
import { EXTRA_KEY_OF_METRIC, EXTRA_METRICS, extraStatSql, type ExtraMetric } from "../players/playerStats";
import type { TrackerEvent } from "../core/types";
import { ensureLoaded, g } from "../core/store";
import { type EventRow, bucketMinutes, iso, rowToEvent } from "../core/storeRows";
import type { TopSnapshot } from "../players/playerHistory";
import { createSwrCache } from "../core/swrCache";

/** Zeitreihen für den eigenen Graphen und wer hinter einer Veränderung steckt */

/* ---------- Eigener Graph: beliebige Zeitreihen ---------- */

const BASE_SERIES_METRICS = [
  "onlineCount",
  "liveCount",
  "viewers",
  "playtimeSeconds",
  "deaths",
  "diamonds",
  "blocksBroken",
  "mobsKilled",
  "distance",
  "damageDealt",
  "totemsUsed",
  "foodEaten",
  "followers",
  "twitchSubs",
  "twitchBits",
  "twitchEarnings",
  "online",
  "afkSeconds",
  "afkMobsSeconds",
  "afkBlocksSeconds",
  "trackedSeconds",
  "streamSeconds",
] as const;
export type SeriesMetric = (typeof BASE_SERIES_METRICS)[number] | ExtraMetric;
export const SERIES_METRICS: readonly SeriesMetric[] = [...BASE_SERIES_METRICS, ...EXTRA_METRICS];

interface SeriesLine {
  id: string;
  name: string;
  points: { at: string; v: number }[];
}

interface SeriesQuery {
  metric: SeriesMetric;
  /** Leer = Server bzw. alle Spieler zusammen */
  players: string[];
  from: number | null;
  to: number | null;
  /** null = automatisch */
  bucketMinutes: number | null;
  /** "wert": Stand zum Zeitpunkt, "zuwachs": Differenz zum vorherigen Bündel */
  mode: "wert" | "zuwachs";
}

const HISTORY_COL: Partial<Record<SeriesMetric, string>> = {
  onlineCount: "online_count",
  liveCount: "live_count",
  viewers: "viewers",
  playtimeSeconds: "playtime_seconds",
  deaths: "deaths",
  online: "online_count",
};
const PLAYER_COL: Partial<Record<SeriesMetric, string>> = {
  viewers: "viewers",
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
  online: "(CASE WHEN online THEN 1 ELSE 0 END)",
  // Zusatzwerte: Keys stammen aus der festen Liste in lib/players/playerStats.ts, nie aus der Anfrage
  ...Object.fromEntries(EXTRA_METRICS.map((m) => [m, extraStatSql(EXTRA_KEY_OF_METRIC[m])])),
};

function toDelta(points: { at: string; v: number }[]) {
  const out: { at: string; v: number }[] = [];
  for (let i = 1; i < points.length; i++) out.push({ at: points[i].at, v: Math.max(0, points[i].v - points[i - 1].v) });
  return out;
}

/** Zeitreihe(n) für den Graph-Baukasten auf der Statistik-Seite. */
/**
 * Abfragen „bis jetzt“ (ohne `to` oder höchstens 2 Minuten alt) eine Minute zwischenspeichern: /twitch und /statistik
 * fragten bei jedem Rendern die ganze Laufzeit neu ab (Abos mit Server-Prüfung: einige hundert Millisekunden).
 */
const seriesSwr = createSwrCache("stats/series", { maxEntries: 40, idleMs: 30 * 60_000 });
export async function getSeries(q: SeriesQuery): Promise<{ series: SeriesLine[]; bucketMinutes: number }> {
  const live = q.to == null || Math.abs(Date.now() - new Date(q.to).getTime()) < 120_000;
  if (!live) return getSeriesNow(q);
  return seriesSwr(`series:${JSON.stringify({ ...q, to: null })}`, 60_000, () => getSeriesNow({ ...q, to: null }));
}

async function getSeriesNow(q: SeriesQuery): Promise<{ series: SeriesLine[]; bucketMinutes: number }> {
  await ensureLoaded();
  const db = await getDb();
  const players = g().state?.players ?? {};
  const twitch = q.metric === "twitchSubs" || q.metric === "twitchBits" || q.metric === "twitchEarnings";
  const perPlayer = q.players.length > 0 && (PLAYER_COL[q.metric] !== undefined || twitch);
  const table = q.metric === "twitchBits" ? "twitch_cheers" : twitch ? "events" : perPlayer || HISTORY_COL[q.metric] === undefined ? "player_history" : "history";

  const firstRow = (await db.query<{ at: Date | null }>(
    q.metric === "twitchBits"
      ? `SELECT at FROM twitch_cheers WHERE twitch_cheers.on_server AND ${onServerSql("twitch_cheers.channel_id", "twitch_cheers.at")} ORDER BY at LIMIT 1`
      : twitch
        ? `SELECT at FROM events WHERE type IN ('subscription', 'subscription_gift') AND meta->>'serverOnline' = 'true' AND ${onServerSql("events.player", "events.at")} ORDER BY at LIMIT 1`
        : `SELECT min(at) AS at FROM ${table}`,
  )).rows[0];
  const firstAt = firstRow?.at ? new Date(firstRow.at) : null;
  const from = new Date(q.from ?? firstAt?.getTime() ?? Date.now());
  const to = new Date(q.to ?? Date.now());
  const minutes = q.bucketMinutes ?? bucketMinutes(from, 600, table === "history" ? 1 : 5);
  const bucket = `to_timestamp(floor(extract(epoch FROM at) / ($1 * 60)) * ($1 * 60))`;
  const finish = (series: SeriesLine[]) => ({
    series: q.mode === "zuwachs" ? series.map((s) => ({ ...s, points: toDelta(s.points) })) : series,
    bucketMinutes: minutes,
  });

  if (q.metric === "twitchEarnings") {
    const lines = await getEarningsSeries(q.players, from.getTime(), to.getTime(), minutes);
    return finish(lines.map((l) => ({ id: l.id, name: l.id === "alle" ? "Alle Spieler" : (players[l.id]?.name ?? l.id), points: l.points })));
  }

  if (q.metric === "twitchBits") {
    // Bits auf dem Server, summiert über die Zeit (je Kanal bzw. alle zusammen)
    const ids = perPlayer ? q.players : null;
    const rows = (
      await db.query<{ player: string; at: Date; v: number | string }>(
        `WITH buckets AS (
           SELECT ${ids ? "channel_id" : "'alle'"} AS player, ${bucket} AS at, SUM(bits) AS delta
             FROM twitch_cheers
            WHERE twitch_cheers.on_server AND ${onServerSql("twitch_cheers.channel_id", "twitch_cheers.at")} AND at <= $3 ${ids ? "AND channel_id = ANY($5)" : ""}
            GROUP BY 1, 2
         ), cumulative AS (
           SELECT player, at, SUM(delta) OVER (PARTITION BY player ORDER BY at) AS v FROM buckets
         )
         SELECT player, at, v FROM cumulative
          WHERE at >= $2 OR (
            $4 = 'zuwachs' AND at = (SELECT max(previous.at) FROM cumulative previous WHERE previous.player = cumulative.player AND previous.at < $2)
          )
          ORDER BY player, at`,
        [minutes, from, to, q.mode, ...(ids ? [ids] : [])],
      )
    ).rows;
    const lines = new Map<string, SeriesLine>();
    for (const id of ids ?? ["alle"]) lines.set(id, { id, name: id === "alle" ? "Alle Spieler" : (players[id]?.name ?? id), points: [] });
    for (const row of rows) lines.get(row.player)?.points.push({ at: iso(row.at)!, v: Number(row.v) });
    return finish([...lines.values()]);
  }

  if (q.metric === "twitchSubs") {
    // Wie die Einnahmen gezählt (lib/twitch/earnings.ts), damit Abos und Einnahmen zusammenpassen
    const lines = await getSubsSeries(perPlayer ? q.players : [], from.getTime(), to.getTime(), minutes);
    return finish(lines.map((l) => ({ id: l.id, name: l.id === "alle" ? "Alle Spieler" : (players[l.id]?.name ?? l.id), points: l.points })));
  }
  // Server-Verlauf (eine Linie)
  if (table === "history") {
    const col = HISTORY_COL[q.metric]!;
    const rows = (
      await db.query<{ at: Date; v: number | string }>(
        `SELECT ${bucket} AS at, max(${col}) AS v FROM history WHERE at >= $2 AND at <= $3 GROUP BY 1 ORDER BY 1`,
        [minutes, from, to],
      )
    ).rows;
    return finish([{ id: "server", name: "Server", points: rows.map((r) => ({ at: iso(r.at)!, v: Number(r.v) })) }]);
  }

  const col = PLAYER_COL[q.metric]!;

  // Einzelne Spieler (eine Linie je Spieler)
  if (perPlayer) {
    const ph = q.players.map((_, i) => `$${i + 4}`).join(", ");
    const rows = (
      await db.query<{ player: string; at: Date; v: number | string | null }>(
        `SELECT player, ${bucket} AS at, max(${col}) AS v FROM player_history
          WHERE at >= $2 AND at <= $3 AND player IN (${ph}) GROUP BY 1, 2 ORDER BY 1, 2`,
        [minutes, from, to, ...q.players],
      )
    ).rows;
    const byPlayer = new Map<string, SeriesLine>();
    for (const id of q.players) byPlayer.set(id, { id, name: players[id]?.name ?? id, points: [] });
    if (q.metric === "viewers") {
      // Zuschauer: nicht live = 0. Offline und nicht live speichert der Tracker keine Zeilen (nur den Wechsel);
      // jedes Bündel, in dem der Tracker lief (Server-Verlauf hat einen Punkt), bekommt daher 0, wenn der Spieler
      // dort keinen Wert hat. Echte Lücken (Tracker aus) bleiben leer.
      const buckets = (
        await db.query<{ at: Date }>(`SELECT DISTINCT ${bucket} AS at FROM history WHERE at >= $2 AND at <= $3 ORDER BY 1`, [minutes, from, to])
      ).rows.map((r) => iso(r.at)!);
      const values = new Map<string, Map<string, number>>();
      for (const r of rows) {
        if (r.v === null) continue;
        (values.get(r.player) ?? values.set(r.player, new Map()).get(r.player)!).set(iso(r.at)!, Number(r.v));
      }
      for (const [id, line] of byPlayer) line.points = buckets.map((at) => ({ at, v: values.get(id)?.get(at) ?? 0 }));
      return finish([...byPlayer.values()]);
    }
    for (const r of rows) {
      if (r.v === null) continue;
      byPlayer.get(r.player)?.points.push({ at: iso(r.at)!, v: Number(r.v) });
    }
    // Zähler ändern sich offline nicht: Wer zu Beginn des Zeitraums nicht online war, hat dort trotzdem einen Stand
    // (den letzten davor). Ohne diesen Startpunkt begänne seine Linie erst mitten im Graphen.
    if (q.metric !== "online") {
      const before = (
        await db.query<{ player: string; v: number | string }>(
          `SELECT p.id AS player, h.v FROM unnest($1::text[]) AS p(id)
             CROSS JOIN LATERAL (
               SELECT ${col} AS v FROM player_history
                WHERE player = p.id AND at < $2 AND ${col} IS NOT NULL
                ORDER BY at DESC LIMIT 1
             ) h`,
          [q.players, from],
        )
      ).rows;
      for (const b of before) {
        const line = byPlayer.get(b.player);
        if (!line) continue;
        if (!line.points.length || Date.parse(line.points[0].at) > from.getTime()) line.points.unshift({ at: from.toISOString(), v: Number(b.v) });
      }
    }
    return finish([...byPlayer.values()]);
  }

  // Alle Spieler zusammen: letzter Stand je Spieler wird fortgeschrieben und summiert
  const rows = (
    await db.query<{ player: string; at: Date; v: number | string | null }>(
      `SELECT player, ${bucket} AS at, max(${col}) AS v FROM player_history
        WHERE at >= $2 AND at <= $3 AND ${col} IS NOT NULL GROUP BY 1, 2 ORDER BY 2, 1`,
      [minutes, from, to],
    )
  ).rows;
  const last = new Map<string, number>();
  const points: { at: string; v: number }[] = [];
  let i = 0;
  while (i < rows.length) {
    const t = rows[i].at.getTime();
    for (; i < rows.length && rows[i].at.getTime() === t; i++) last.set(rows[i].player, Number(rows[i].v));
    let sum = 0;
    for (const v of last.values()) sum += v;
    points.push({ at: new Date(t).toISOString(), v: sum });
  }
  return finish([{ id: "alle", name: "Alle Spieler", points }]);
}

/**
 * Verlauf eines einzelnen Blocks/Mobs/Tiers aus den Top-Listen (`player_top_history`) für den Graphen.
 * Ohne gewählte Spieler: die fünf, die es aktuell am häufigsten in den eigenen Top 10 haben.
 * Fällt das Item aus den Top 10 eines Spielers, fehlt dort der Wert (Lücke statt Null).
 */
export async function getItemSeries(q: {
  category: string;
  key: string;
  players: string[];
  from: number | null;
  to: number | null;
  bucketMinutes: number | null;
  mode: "wert" | "zuwachs";
}): Promise<{ series: SeriesLine[]; bucketMinutes: number }> {
  await ensureLoaded();
  const db = await getDb();
  const players = g().state?.players ?? {};
  const ids = q.players.length
    ? q.players
    : Object.values(players)
        .map((p) => ({ id: p.id, count: p.detail?.tops[q.category]?.find((e) => e.key === q.key)?.count ?? 0 }))
        .filter((p) => p.count > 0)
        .sort((a, b) => b.count - a.count)
        .slice(0, 5)
        .map((p) => p.id);
  if (ids.length === 0) return { series: [], bucketMinutes: q.bucketMinutes ?? 60 };
  const first = (await db.query<{ at: Date | null }>(`SELECT min(at) AS at FROM player_top_history`)).rows[0]?.at ?? null;
  const from = new Date(q.from ?? first?.getTime() ?? Date.now());
  const to = new Date(q.to ?? Date.now());
  const minutes = q.bucketMinutes ?? bucketMinutes(from, 600, 5);
  const rows = (
    await db.query<{ player: string; at: Date; tops: TopSnapshot; anchor: boolean }>(
      `SELECT t.player, t.at, t.tops, t.anchor FROM player_top_history t
        WHERE t.player = ANY($1::text[]) AND t.at <= $3
          AND t.at >= COALESCE((SELECT max(at) FROM player_top_history WHERE player = t.player AND anchor AND at <= $2), $2)
        ORDER BY t.player, t.at`,
      [ids, from, to],
    )
  ).rows;
  const bucketMs = minutes * 60_000;
  const byPlayer = new Map<string, { at: string; v: number }[]>();
  let state: TopSnapshot | null = null;
  let current = "";
  for (const r of rows) {
    if (r.player !== current) {
      current = r.player;
      state = null;
    }
    if (r.anchor || !state) state = r.tops;
    else {
      const merged: TopSnapshot = { ...state };
      for (const [list, items] of Object.entries(r.tops)) merged[list] = { ...(merged[list] ?? {}), ...items };
      state = merged;
    }
    const t = new Date(r.at).getTime();
    const v = state[q.category]?.[q.key];
    if (t < from.getTime() || typeof v !== "number") continue;
    // Je Bündel der letzte Stand
    const at = new Date(Math.floor(t / bucketMs) * bucketMs).toISOString();
    const points = byPlayer.get(r.player) ?? byPlayer.set(r.player, []).get(r.player)!;
    if (points.length && points[points.length - 1].at === at) points[points.length - 1].v = v;
    else points.push({ at, v });
  }
  const series = ids.map((id) => {
    const points = byPlayer.get(id) ?? [];
    return { id, name: players[id]?.name ?? id, points: q.mode === "zuwachs" ? toDelta(points) : points };
  });
  return { series, bucketMinutes: minutes };
}

/* ---------- Graph: Wer steckt hinter einer Veränderung? ---------- */

export interface ExplainResult {
  from: string;
  to: string;
  /** Beiträge je Spieler zur Veränderung im Zeitraum (größte zuerst) */
  contributions: { id: string; name: string; uuid: string; delta: number }[];
  /** Passende Ereignisse im Zeitraum (wichtigste zuerst) */
  events: TrackerEvent[];
}

/** Welche Ereignisse eine Veränderung einer Kennzahl erklären */
const EXPLAIN_EVENTS: Partial<Record<string, string[]>> = {
  onlineCount: ["join", "first_join", "leave"],
  online: ["join", "first_join", "leave"],
  liveCount: ["stream_start", "stream_end", "raid"],
  viewers: ["stream_start", "stream_end", "raid"],
  playtimeSeconds: ["join", "first_join", "leave", "milestone"],
  deaths: ["death"],
  diamonds: ["diamonds", "milestone"],
  blocksBroken: ["blocksBroken", "milestone", "afk_blocks_start"],
  mobsKilled: ["mobsKilled", "milestone", "afk_mobs_start"],
  distance: ["distance", "milestone"],
  damageDealt: ["damageDealt", "milestone"],
  totemsUsed: ["totemsUsed", "death"],
  foodEaten: ["foodEaten"],
  followers: ["follower_burst", "raid", "stream_start"],
  twitchSubs: ["subscription", "subscription_gift"],
  twitchBits: ["cheer"],
  twitchEarnings: ["subscription", "subscription_gift", "cheer"],
  afkSeconds: ["afk_start", "afk_end"],
  afkMobsSeconds: ["afk_mobs_start", "afk_mobs_end"],
  afkBlocksSeconds: ["afk_blocks_start", "afk_blocks_end"],
  // Zusatzwerte: Ereignistyp heißt wie der Wert (lib/tracker/extraEvents.ts)
  ...Object.fromEntries(EXTRA_METRICS.map((m) => [m, [EXTRA_KEY_OF_METRIC[m], "milestone"]])),
};

/**
 * Erklärt die Veränderung einer Kennzahl zwischen `from` und `to`: wer wie viel dazu beigetragen hat und was in der
 * Zeit passiert ist. Bei Zählern Zuwachs je Spieler (Stand bei `to` minus Stand bei `from`), bei Zuschauern die
 * Änderung je Stream, bei Online/Live die Joins und Leaves bzw. Stream-Starts, bei Abos und Bits die Summe.
 */
export async function explainChange(q: { metric: string; from: number; to: number; players: string[] }): Promise<ExplainResult> {
  await ensureLoaded();
  const db = await getDb();
  const players = g().state?.players ?? {};
  const from = new Date(q.from);
  const to = new Date(q.to);
  const only = q.players.length ? q.players : null;
  // Platz in einer Liste: erklärt wird über den Wert dahinter
  const metric = q.metric.startsWith("rank:") ? (q.metric.slice(5) in PLAYER_COL ? q.metric.slice(5) : (EXTRA_METRICS.find((m) => EXTRA_KEY_OF_METRIC[m] === q.metric.slice(5)) ?? q.metric)) : q.metric;
  let contrib: { id: string; delta: number }[] = [];
  const col = PLAYER_COL[metric as SeriesMetric];
  if (metric === "viewers") {
    contrib = (
      await db.query<{ id: string; va: number | null; vb: number | null }>(
        `SELECT p.id, a.v AS va, b.v AS vb FROM players p
           LEFT JOIN LATERAL (SELECT CASE WHEN online THEN coalesce(viewers, 0) ELSE 0 END AS v FROM player_history WHERE player = p.id AND at <= $1 AND at > $1 - interval '3 minutes' ORDER BY at DESC LIMIT 1) a ON true
           LEFT JOIN LATERAL (SELECT CASE WHEN online THEN coalesce(viewers, 0) ELSE 0 END AS v FROM player_history WHERE player = p.id AND at <= $2 AND at > $2 - interval '3 minutes' ORDER BY at DESC LIMIT 1) b ON true
          WHERE ($3::text[] IS NULL OR p.id = ANY($3))`,
        [from, to, only],
      )
    ).rows.map((r) => ({ id: r.id, delta: Number(r.vb ?? 0) - Number(r.va ?? 0) }));
  } else if (metric === "onlineCount" || metric === "online" || metric === "liveCount") {
    const [plus, minus] = metric === "liveCount" ? ["stream_start", "stream_end"] : ["join", "leave"];
    contrib = (
      await db.query<{ id: string; d: string }>(
        `SELECT player AS id, sum(CASE WHEN type = $4 OR type = 'first_join' THEN 1 ELSE -1 END) AS d FROM events
          WHERE at > $1 AND at <= $2 AND type IN ($4, $5, 'first_join') AND player IS NOT NULL AND ($3::text[] IS NULL OR player = ANY($3))
          GROUP BY 1`,
        [from, to, only, plus, minus],
      )
    ).rows.map((r) => ({ id: r.id, delta: Number(r.d) }));
  } else if (metric === "twitchSubs" || metric === "twitchEarnings") {
    contrib = (
      await db.query<{ id: string; d: string }>(
        `SELECT player AS id, sum(delta) AS d FROM events
          WHERE at > $1 AND at <= $2 AND type IN ('subscription', 'subscription_gift') AND meta->>'serverOnline' = 'true' AND ${onServerSql("events.player", "events.at")}
            AND player IS NOT NULL AND ($3::text[] IS NULL OR player = ANY($3))
          GROUP BY 1`,
        [from, to, only],
      )
    ).rows.map((r) => ({ id: r.id, delta: Number(r.d) }));
  } else if (metric === "twitchBits") {
    contrib = (
      await db.query<{ id: string; d: string }>(
        `SELECT channel_id AS id, sum(bits) AS d FROM twitch_cheers WHERE at > $1 AND at <= $2 AND twitch_cheers.on_server AND ${onServerSql("twitch_cheers.channel_id", "twitch_cheers.at")} AND ($3::text[] IS NULL OR channel_id = ANY($3)) GROUP BY 1`,
        [from, to, only],
      )
    ).rows.map((r) => ({ id: r.id, delta: Number(r.d) }));
  } else if (col) {
    // Zähler: Stand je Spieler am Ende minus Stand am Anfang (jeweils letzter bekannter Wert, über den Index)
    contrib = (
      await db.query<{ id: string; va: number | string | null; vb: number | string | null }>(
        `SELECT p.id, a.v AS va, b.v AS vb FROM players p
           LEFT JOIN LATERAL (SELECT ${col} AS v FROM player_history WHERE player = p.id AND at <= $1 AND ${col} IS NOT NULL ORDER BY at DESC LIMIT 1) a ON true
           LEFT JOIN LATERAL (SELECT ${col} AS v FROM player_history WHERE player = p.id AND at <= $2 AND at > $1 AND ${col} IS NOT NULL ORDER BY at DESC LIMIT 1) b ON true
          WHERE b.v IS NOT NULL AND a.v IS NOT NULL AND ($3::text[] IS NULL OR p.id = ANY($3))`,
        [from, to, only],
      )
    ).rows.map((r) => ({ id: r.id, delta: Number(r.vb) - Number(r.va) }));
  }
  const contributions = contrib
    .filter((c) => c.delta !== 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 10)
    .map((c) => ({ ...c, name: players[c.id]?.name ?? c.id, uuid: players[c.id]?.uuid ?? "" }));
  const types = EXPLAIN_EVENTS[metric] ?? [];
  const events = types.length
    ? (
        await db.query<EventRow>(
          `SELECT * FROM events
            WHERE at > $1 AND at <= $2 AND type = ANY($3) AND coalesce(meta->>'catchUp', '') <> 'true'
              AND ($4::text[] IS NULL OR player = ANY($4) OR meta->>'raidTargetPlayerId' = ANY($4))
              AND (type <> 'subscription' OR meta->>'serverOnline' = 'true' AND ${onServerSql("events.player", "events.at")})
              AND (type <> 'milestone' OR meta->>'board' = $5 OR meta->>'board' = ANY($6))
            ORDER BY abs(coalesce(delta, value, 0)) DESC, at DESC
            LIMIT 12`,
          [from, to, types, only, metric, [EXTRA_KEY_OF_METRIC[metric as ExtraMetric] ?? ""]],
        )
      ).rows.map(rowToEvent)
    : [];
  return { from: from.toISOString(), to: to.toISOString(), contributions, events };
}
