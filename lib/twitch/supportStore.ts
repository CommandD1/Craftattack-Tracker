import "server-only";
import { onServerSql } from "../players/onServer";
import { getDb } from "../core/db";
import { getPlayerSubs, getSubsTotals } from "./earnings";
import { iso, toDate } from "../core/storeRows";
import type { FullBoardEntry } from "../stats/fullBoard";
import { ensureLoaded, g } from "../core/store";
import { createSwrCache } from "../core/swrCache";

/** Rekorde ändern sich selten, die Abfrage prüft aber jedes Abo gegen den Verlauf (~0,6 s) */
const recordSwr = createSwrCache("twitch/subRecord", { maxEntries: 2 });

/** Abos und Bits in der Datenbank */

interface TwitchSubscriptionPoint {
  at: string;
  value: number;
}

/* ---------- Cheers (Bits) ---------- */

export interface TwitchCheer {
  id: string;
  at: string;
  /** Spieler, in dessen Kanal gecheert wurde */
  channelId: string;
  fromLogin: string;
  fromName: string;
  bits: number;
  /** Streamer war beim Cheer auf dem Server */
  onServer: boolean;
}

/** Speichert einen Cheer; `false`, wenn es ihn schon gab (gleiche Twitch-Nachrichten-ID). */
export async function saveTwitchCheer(c: TwitchCheer): Promise<boolean> {
  const db = await getDb();
  const r = await db.query(
    `INSERT INTO twitch_cheers (id, at, channel_id, from_login, from_name, bits, on_server)
     VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING RETURNING id`,
    [c.id, toDate(c.at), c.channelId, c.fromLogin, c.fromName, c.bits, c.onServer],
  );
  return r.rows.length > 0;
}

export interface TwitchSub {
  id: string;
  at: string;
  channelId: string;
  /** Twitch `msg-id`, z. B. sub, resub, subgift, submysterygift */
  kind: string;
  /** 1000, 2000, 3000 oder Prime */
  plan: string | null;
  months: number | null;
  /** Anzahl bei Community-Geschenken */
  giftCount: number | null;
  /** Verbindet ein Community-Geschenk mit seinen Einzelmeldungen */
  giftGroup: string | null;
  fromLogin: string | null;
  onServer: boolean;
}

/** Speichert eine Abo-Meldung einzeln (für die interne Einnahmen-Schätzung). */
export async function saveTwitchSub(s: TwitchSub): Promise<void> {
  const db = await getDb();
  await db.query(
    `INSERT INTO twitch_subs (id, at, channel_id, kind, plan, months, gift_count, gift_group, from_login, on_server)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (id) DO NOTHING`,
    [s.id, toDate(s.at), s.channelId, s.kind, s.plan, s.months, s.giftCount, s.giftGroup, s.fromLogin, s.onServer],
  );
}

export interface TwitchCheerProfile {
  /** Bits, während der Streamer auf dem Server war */
  onServer: number;
  /** Alle erfassten Bits */
  total: number;
  count: number;
  /** Größter einzelner Cheer auf dem Server */
  biggest: { bits: number; fromName: string; at: string } | null;
  /** Bits auf dem Server über die Zeit (aufsummiert, stündlich) */
  history: { at: string; value: number }[];
  /** Bits im laufenden Stream (ab `streamStartedAt`) */
  currentStream: number;
}

export async function getTwitchCheerProfile(id: string, streamStartedAt: string | null): Promise<TwitchCheerProfile> {
  const db = await getDb();
  const [sum, top] = await Promise.all([
    db.query<{ on_server: string | null; total: string | null; count: number; current: string | null }>(
      `SELECT sum(bits) FILTER (WHERE twitch_cheers.on_server AND ${onServerSql("twitch_cheers.channel_id", "twitch_cheers.at")}) AS on_server, sum(bits) AS total, count(*)::int AS count,
              sum(bits) FILTER (WHERE $2::timestamptz IS NOT NULL AND at >= $2) AS current
         FROM twitch_cheers WHERE channel_id = $1`,
      [id, toDate(streamStartedAt)],
    ),
    db.query<{ bits: number; from_name: string; at: Date }>(
      `SELECT bits, from_name, at FROM twitch_cheers WHERE channel_id = $1 AND twitch_cheers.on_server AND ${onServerSql("twitch_cheers.channel_id", "twitch_cheers.at")} ORDER BY bits DESC, at LIMIT 1`,
      [id],
    ),
  ]);
  const s = sum.rows[0];
  const t = top.rows[0];
  // Verlauf: Bits auf dem Server, aufsummiert je Stunde
  const hist = (
    await db.query<{ at: Date; v: string }>(
      `SELECT at, SUM(b) OVER (ORDER BY at) AS v FROM (
         SELECT date_trunc('hour', at) AS at, SUM(bits) AS b FROM twitch_cheers WHERE channel_id = $1 AND twitch_cheers.on_server AND ${onServerSql("twitch_cheers.channel_id", "twitch_cheers.at")} GROUP BY 1
       ) h ORDER BY at`,
      [id],
    )
  ).rows;
  return {
    onServer: Number(s?.on_server ?? 0),
    total: Number(s?.total ?? 0),
    count: s?.count ?? 0,
    biggest: t ? { bits: t.bits, fromName: t.from_name, at: iso(t.at)! } : null,
    currentStream: Number(s?.current ?? 0),
    history: hist.map((r) => ({ at: iso(r.at)!, value: Number(r.v) })),
  };
}

interface TwitchSubscriptionProfile {
  total: number;
  currentStream: number;
  history: TwitchSubscriptionPoint[];
}

/**
 * Twitch-Abos auf dem Server: Summe, laufender Stream und Verlauf. Gezählt wie die Einnahmen (lib/twitch/earnings.ts):
 * genaue Einträge einzeln, alte Zählung mit gemessenem Faktor (sie zählte Geschenk-Sammelmeldungen doppelt).
 */
export async function getTwitchSubscriptionProfile(player: string, streamStartedAt: string | null): Promise<TwitchSubscriptionProfile> {
  const since = streamStartedAt ? Date.parse(streamStartedAt) : null;
  return getPlayerSubs(player, Number.isFinite(since) ? since : null);
}

export async function getTwitchSubscriptionBoard(): Promise<FullBoardEntry[]> {
  await ensureLoaded();
  const players = g().state?.players ?? {};
  return [...(await getSubsTotals())]
    .filter(([id, v]) => players[id] && v.value > 0)
    .map(([id, v]) => ({ id, name: players[id].name, uuid: players[id].uuid, value: v.value, at: new Date(v.at).toISOString(), online: players[id].online }))
    .sort((x, y) => y.value - x.value || x.name.localeCompare(y.name, "de"));
}

/** Bestenliste der Bits auf dem Server (gleiche Regel wie Abos und Einnahmen, lib/players/onServer.ts) */
export async function getTwitchCheerBoard(): Promise<FullBoardEntry[]> {
  await ensureLoaded();
  const db = await getDb();
  const rows = await db.query<{ id: string; value: number | string; at: Date }>(
    `SELECT channel_id AS id, SUM(bits) AS value, MAX(at) AS at FROM twitch_cheers
      WHERE twitch_cheers.on_server AND ${onServerSql("twitch_cheers.channel_id", "twitch_cheers.at")}
      GROUP BY channel_id HAVING SUM(bits) > 0 ORDER BY SUM(bits) DESC`,
  );
  const players = g().state?.players ?? {};
  return rows.rows
    .filter((r) => players[r.id])
    .map((r) => ({ id: r.id, name: players[r.id].name, uuid: players[r.id].uuid, value: Number(r.value), at: iso(r.at)!, online: players[r.id].online }));
}

interface TwitchSubscriptionMinuteRecord {
  id: string;
  name: string;
  uuid: string;
  value: number;
  at: string;
}

export async function getTwitchSubscriptionMinuteRecord(): Promise<TwitchSubscriptionMinuteRecord | null> {
  return recordSwr("minute", 10 * 60_000, loadMinuteRecord);
}
async function loadMinuteRecord(): Promise<TwitchSubscriptionMinuteRecord | null> {
  await ensureLoaded();
  const db = await getDb();
  const row = (
    await db.query<{ player: string; name: string; uuid: string; value: number | string; at: Date }>(
      `SELECT player, MAX(player_name) AS name, MAX(uuid) AS uuid, SUM(delta) AS value, MAX(at) AS at
         FROM events
        WHERE type IN ('subscription', 'subscription_gift') AND player IS NOT NULL
          AND meta->>'serverOnline' = 'true' AND ${onServerSql("events.player", "events.at")} AND meta->>'bucket' = 'minute'
        GROUP BY player, meta->>'channel', meta->>'streamStartedAt', date_trunc('minute', at)
        ORDER BY SUM(delta) DESC, MAX(at) ASC
        LIMIT 1`,
    )
  ).rows[0];
  return row
    ? { id: row.player, name: row.name, uuid: row.uuid, value: Number(row.value), at: iso(row.at)! }
    : null;
}
