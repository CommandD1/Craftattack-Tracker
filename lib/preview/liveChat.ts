import "server-only";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";
import { modeOn } from "../twitch/chatSignals";

/**
 * Live-Chat-Signale (/vorschau/<key>/live-chat), nur Summen, gesammelt seit 25.12.2026 (lib/twitch/chatSignals.ts).
 * Drei Lagen je Nachricht: „Server“ (live und auf dem Server), „Stream“ (live, nicht auf dem Server), „Offline“
 * (Kanal nicht live).
 */

export const WHERE = ["server", "stream", "offline"] as const;
export type Where = (typeof WHERE)[number];

export interface Counts {
  msgs: number;
  sub: number;
  mod: number;
  vip: number;
  first: number;
  firstSub: number;
  returning: number;
  highlights: number;
  powerups: number;
  fo: number;
  foSub: number;
  so: number;
}

export interface LiveChatChannel {
  id: string;
  by: Record<Where, Counts>;
  streaks: { n: number; avg: number; max: number; server: number };
  /** Anteil der Zeit seit Beginn der Aufzeichnung, in der der Modus an war (0–1) */
  modes: { fo: number; so: number; emote: number; slow: number; r9k: number; foMin: number | null };
}

export interface LiveChat {
  since: number | null;
  channels: LiveChatChannel[];
  /** je Tag (Berlin): erste Nachrichten nach Lage */
  days: { day: string; first: Record<Where, number>; msgs: number }[];
  /** je Stunde (Berlin): [Nachrichten, erste Nachrichten] nach Lage */
  hours: Record<Where, [number, number]>[];
  streakHist: { label: string; n: number }[];
  paid: { currency: string; n: number; sum: number; server: number }[];
}

export const STREAK_BUCKETS = [
  { label: "bis 4", lo: 1, hi: 4 },
  { label: "5–9", lo: 5, hi: 9 },
  { label: "10–19", lo: 10, hi: 19 },
  { label: "20–49", lo: 20, hi: 49 },
  { label: "50–99", lo: 50, hi: 99 },
  { label: "100+", lo: 100, hi: 1_000_000 },
] as const;

const MODE_KEYS = ["fo", "so", "emote", "slow", "r9k"] as const;
type ModeKey = (typeof MODE_KEYS)[number];

const swr = createSwrCache("preview/liveChat", { maxEntries: 1, idleMs: 2 * 3600_000 });

const whereSql = `CASE WHEN NOT live THEN 'offline' WHEN on_server THEN 'server' ELSE 'stream' END`;
const empty = (): Counts => ({ msgs: 0, sub: 0, mod: 0, vip: 0, first: 0, firstSub: 0, returning: 0, highlights: 0, powerups: 0, fo: 0, foSub: 0, so: 0 });

export function getLiveChat(): Promise<LiveChat> {
  return swr("all", 15 * 60_000, async () => {
    const db = await getDb();
    const now = Date.now();
    const [ch, days, hours, streaks, sh, paid, modes] = await Promise.all([
      db.query<Record<string, string>>(`
        SELECT channel_id AS id, ${whereSql} AS w, sum(msgs) AS msgs, sum(sub_msgs) AS sub, sum(mod_msgs) AS mod, sum(vip_msgs) AS vip,
          sum(first_msg) AS first, sum(first_sub) AS first_sub, sum(returning) AS returning, sum(highlights) AS highlights,
          sum(powerups) AS powerups, sum(fo_msgs) AS fo, sum(fo_sub_msgs) AS fo_sub, sum(so_msgs) AS so,
          extract(epoch FROM min(hour)) * 1000 AS since
        FROM twitch_chat_hourly GROUP BY 1, 2`),
      db.query<{ day: string; w: Where; first: string; msgs: string }>(`
        SELECT to_char(hour AT TIME ZONE 'Europe/Berlin', 'YYYY-MM-DD') AS day, ${whereSql} AS w, sum(first_msg) AS first, sum(msgs) AS msgs
        FROM twitch_chat_hourly GROUP BY 1, 2 ORDER BY 1`),
      db.query<{ h: number; w: Where; msgs: string; first: string }>(`
        SELECT extract(hour FROM hour AT TIME ZONE 'Europe/Berlin')::int AS h, ${whereSql} AS w, sum(msgs) AS msgs, sum(first_msg) AS first
        FROM twitch_chat_hourly GROUP BY 1, 2`),
      db.query<{ id: string; n: string; avg: string; max: string; server: string }>(`
        SELECT channel_id AS id, count(*) AS n, avg(streak) AS avg, max(streak) AS max, count(*) FILTER (WHERE on_server AND live) AS server
        FROM twitch_watch_streaks GROUP BY 1`),
      db.query<{ b: number; n: string }>(`
        SELECT CASE ${STREAK_BUCKETS.map((b, i) => `WHEN streak BETWEEN ${b.lo} AND ${b.hi} THEN ${i}`).join(" ")} END AS b, count(*) AS n
        FROM twitch_watch_streaks GROUP BY 1`),
      db.query<{ currency: string | null; n: string; sum: string; server: string }>(`
        SELECT currency, count(*) AS n, sum(amount) AS sum, sum(amount) FILTER (WHERE on_server AND live) AS server FROM twitch_chat_paid GROUP BY 1 ORDER BY 3 DESC`),
      db.query<{ id: string; at: Date; mode: string; value: number }>(`SELECT channel_id AS id, at, mode, value FROM twitch_chat_modes ORDER BY channel_id, mode, at`),
    ]);
    const n = (v: string | null | undefined) => (v == null ? 0 : Number(v));
    const map = new Map<string, LiveChatChannel>();
    const get = (id: string) => {
      let c = map.get(id);
      if (!c) {
        c = { id, by: { server: empty(), stream: empty(), offline: empty() }, streaks: { n: 0, avg: 0, max: 0, server: 0 }, modes: { fo: 0, so: 0, emote: 0, slow: 0, r9k: 0, foMin: null } };
        map.set(id, c);
      }
      return c;
    };
    let since: number | null = null;
    for (const r of ch.rows) {
      const c = get(r.id).by[r.w as Where];
      Object.assign(c, {
        msgs: n(r.msgs), sub: n(r.sub), mod: n(r.mod), vip: n(r.vip), first: n(r.first), firstSub: n(r.first_sub), returning: n(r.returning),
        highlights: n(r.highlights), powerups: n(r.powerups), fo: n(r.fo), foSub: n(r.fo_sub), so: n(r.so),
      });
      since = Math.min(since ?? Infinity, n(r.since));
    }
    for (const r of streaks.rows) get(r.id).streaks = { n: n(r.n), avg: n(r.avg), max: n(r.max), server: n(r.server) };
    // Modus-Zeitanteile: von der ersten Meldung des Kanals bis jetzt, jeweils bis zur nächsten Änderung
    const span = new Map<string, number>();
    for (const r of modes.rows) span.set(r.id, Math.min(span.get(r.id) ?? Infinity, r.at.getTime()));
    for (let i = 0; i < modes.rows.length; i++) {
      const r = modes.rows[i], next = modes.rows[i + 1];
      const end = next && next.id === r.id && next.mode === r.mode ? next.at.getTime() : now;
      const total = now - (span.get(r.id) ?? now);
      if (total <= 0 || !modeOn(r.mode, r.value)) continue;
      const m = get(r.id).modes;
      const k = r.mode as ModeKey;
      if (MODE_KEYS.includes(k)) m[k] += (end - r.at.getTime()) / total;
      if (k === "fo" && end === now) m.foMin = r.value;
    }
    const dmap = new Map<string, LiveChat["days"][number]>();
    for (const r of days.rows) {
      const d = dmap.get(r.day) ?? { day: r.day, first: { server: 0, stream: 0, offline: 0 }, msgs: 0 };
      d.first[r.w] = n(r.first);
      d.msgs += n(r.msgs);
      dmap.set(r.day, d);
    }
    const hrs: LiveChat["hours"] = Array.from({ length: 24 }, () => ({ server: [0, 0], stream: [0, 0], offline: [0, 0] }));
    for (const r of hours.rows) hrs[r.h][r.w] = [n(r.msgs), n(r.first)];
    const hist = STREAK_BUCKETS.map((b) => ({ label: b.label, n: 0 }));
    for (const r of sh.rows) if (r.b != null) hist[r.b].n = n(r.n);
    return {
      since: Number.isFinite(since) ? since : null,
      channels: [...map.values()],
      days: [...dmap.values()],
      hours: hrs,
      streakHist: hist,
      paid: paid.rows.map((r) => ({ currency: r.currency ?? "?", n: n(r.n), sum: n(r.sum), server: n(r.server) })),
    };
  });
}
