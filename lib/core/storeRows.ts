import "server-only";
import { type Db } from "./db";
import type { FeedItem, PlayerState, TotalsPoint, TrackerEvent, TrackerRecords, TrackerState, AfkKind, AfkCheck } from "./types";

/** Zeilen der Datenbank ↔ Objekte des Speichers */

const MAX_BULK_INSERT_ROWS = 500;

export const iso = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : v ? String(v) : null);
export const toDate = (v: string | null | undefined) => (v ? new Date(v) : null);

export async function insertRows(
  db: Db,
  table: string,
  columns: string[],
  rows: unknown[][],
  conflict: string,
  returning?: string,
): Promise<{ id: string }[]> {
  const inserted: { id: string }[] = [];
  for (let offset = 0; offset < rows.length; offset += MAX_BULK_INSERT_ROWS) {
    const batch = rows.slice(offset, offset + MAX_BULK_INSERT_ROWS);
    const values = batch
      .map((_, rowIndex) => {
        const placeholders = columns.map((__, columnIndex) => `$${rowIndex * columns.length + columnIndex + 1}`);
        return `(${placeholders.join(", ")})`;
      })
      .join(", ");
    const result = await db.query<{ id: string }>(
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES ${values} ${conflict}${returning ? ` RETURNING ${returning}` : ""}`,
      batch.flat(),
    );
    inserted.push(...result.rows);
  }
  return inserted;
}

/* ---------- Zeilen ↔ Objekte ---------- */

export interface MetaRow {
  started_at: Date;
  last_poll: Date | null;
  last_ok: Date | null;
  last_error: string | null;
  polls: number;
  server_online: boolean | null;
  latest: TrackerState["latest"];
  latest_feed: FeedItem[] | null;
  event_count: number;
  records: TrackerRecords | null;
  pending_deaths: number | null;
  pending_since: Date | null;
  pending_candidates: string[] | null;
  /** Letzte rückwirkende Nachträge, neueste zuletzt (siehe insertPastEvents) */
  backfills?: Backfill[] | null;
}

/** Ein rückwirkender Nachtrag: wann, ab welchem Ereigniszeitpunkt, welche Typen */
export interface Backfill {
  at: string;
  from: string;
  types: string[];
}

export interface PlayerRow {
  id: string;
  name: string;
  uuid: string;
  online: boolean;
  live: PlayerState["live"];
  stats: PlayerState["stats"];
  ranks: PlayerState["ranks"] | null;
  twitch_login: string | null;
  followers: number | null;
  followers_at: Date | null;
  followers_online_at_sample: boolean;
  followers_on_server: number;
  followers_on_live_stream: number;
  followers_live_at_sample: string | null;
  followers_at_live_start: number | null;
  first_seen: Date;
  last_seen: Date;
  session_start: Date | null;
  tracked_seconds: number;
  sessions: number;
  live_since: Date | null;
  peak_viewers: number;
  live_peak_viewers: number;
  longest_session: number;
  peak_viewers_on_server: number | null;
  stream_on_server_seconds: number | null;
  stream_off_server_seconds: number | null;
  last_move_at: Date | null;
  afk_since: Date | null;
  afk_seconds: number | null;
  afk_farm: AfkKind | null;
  afk_mobs_at: number | null;
  afk_blocks_at: number | null;
  afk_check: AfkCheck | null;
  playtime_tracked: number | null;
  detail: PlayerState["detail"] | null;
}

export interface EventRow {
  id: string;
  at: Date;
  type: TrackerEvent["type"];
  player: string | null;
  player_name: string | null;
  uuid: string | null;
  where: TrackerEvent["where"];
  delta: number | null;
  value: number | null;
  meta: TrackerEvent["meta"] | null;
}

export interface HistoryRow {
  at: Date;
  online_count: number;
  player_count?: number | null;
  live_count: number;
  viewers: number;
  playtime_seconds: number | string;
  deaths: number;
}

export function rowToPlayer(r: PlayerRow): PlayerState {
  return {
    id: r.id,
    name: r.name,
    uuid: r.uuid,
    online: r.online,
    live: r.live,
    stats: r.stats ?? {},
    ranks: r.ranks ?? {},
    detail: r.detail ?? null,
    twitchLogin: r.twitch_login ?? null,
    followers: r.followers ?? null,
    followersAt: iso(r.followers_at),
    followersOnlineAtSample: r.followers_online_at_sample,
    followersOnServer: r.followers_on_server,
    followersOnLiveStream: r.followers_on_live_stream,
    followersLiveAtSample: r.followers_live_at_sample,
    followersAtLiveStart: r.followers_at_live_start ?? null,
    firstSeen: iso(r.first_seen)!,
    lastSeen: iso(r.last_seen)!,
    sessionStart: iso(r.session_start),
    trackedSeconds: r.tracked_seconds,
    playtimeTracked: r.playtime_tracked ?? null,
    sessions: r.sessions,
    liveSince: iso(r.live_since),
    peakViewers: r.peak_viewers,
    livePeakViewers: r.live_peak_viewers,
    peakViewersOnServer: r.peak_viewers_on_server ?? 0,
    streamOnServerSeconds: r.stream_on_server_seconds ?? 0,
    streamOffServerSeconds: r.stream_off_server_seconds ?? 0,
    longestSession: r.longest_session ?? 0,
    lastMoveAt: iso(r.last_move_at),
    afkSince: iso(r.afk_since),
    afkSeconds: r.afk_seconds ?? 0,
    afkFarm: r.afk_farm ?? null,
    afkMobsAt: r.afk_mobs_at ?? null,
    afkBlocksAt: r.afk_blocks_at ?? null,
    afkCheck: r.afk_check ?? null,
  };
}

export function rowToEvent(r: EventRow): TrackerEvent {
  const e: TrackerEvent = { id: r.id, at: iso(r.at)!, type: r.type, where: r.where };
  if (r.player) e.player = r.player;
  if (r.player_name) e.playerName = r.player_name;
  if (r.uuid) e.uuid = r.uuid;
  if (r.delta !== null) e.delta = Number(r.delta);
  if (r.value !== null) e.value = Number(r.value);
  if (r.meta) e.meta = r.meta;
  return e;
}

export function rowToPoint(r: HistoryRow): TotalsPoint {
  return {
    at: iso(r.at)!,
    onlineCount: r.online_count,
    ...(r.player_count === null || r.player_count === undefined ? {} : { playerCount: r.player_count }),
    liveCount: r.live_count,
    viewers: r.viewers,
    playtimeSeconds: Number(r.playtime_seconds),
    deaths: r.deaths,
  };
}

/** Bündelgröße so wählen, dass es höchstens ~`target` Punkte gibt (mindestens `minMinutes`). */
export function bucketMinutes(firstAt: Date | null, target: number, minMinutes: number) {
  if (!firstAt) return minMinutes;
  const spanMin = (Date.now() - firstAt.getTime()) / 60_000;
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440];
  return steps.find((s) => s >= minMinutes && spanMin / s <= target) ?? 1440;
}
