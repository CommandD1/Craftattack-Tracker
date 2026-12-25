import "server-only";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";

/**
 * Abo-Auswertung (/vorschau/<key>/abos), nur Summen:
 * - Abo-Meldungen im Chat der Spieler (`twitch_subs`, seit Staffelbeginn): neue Abos, Verlängerungen mit Monaten
 *   insgesamt (`msg-param-cumulative-months`), Geschenke, Stufe/Prime
 * - Abo-Dauer der Chatter (`twitch_chat_sub_months`, aus badge-info jeder Live-Nachricht, erst seit 25.12.2026):
 *   auch wer nie eine Verlängerung teilt
 */

export const BUCKETS = [
  { label: "1", lo: 1, hi: 1 },
  { label: "2–3", lo: 2, hi: 3 },
  { label: "4–6", lo: 4, hi: 6 },
  { label: "7–12", lo: 7, hi: 12 },
  { label: "13–24", lo: 13, hi: 24 },
  { label: "25–36", lo: 25, hi: 36 },
  { label: "37–60", lo: 37, hi: 60 },
  { label: "61+", lo: 61, hi: 100000 },
] as const;

export interface SubChannel {
  id: string;
  /** neue Abos, Verlängerungen, verschenkte Einzel-Abos */
  neu: number;
  re: number;
  gift: number;
  prime: number;
  tier23: number;
  /** Monate bei Verlängerungen */
  avg: number | null;
  median: number | null;
  y1: number;
  y2: number;
  max: number | null;
  onServer: number;
}

export interface ChatChannel {
  id: string;
  chatters: number;
  avg: number;
  median: number;
  y1: number;
  founder: number;
}

export interface SubDay {
  day: string;
  neu: number;
  re: number;
  gift: number;
  avg: number | null;
}

export interface SubLengths {
  channels: SubChannel[];
  /** Verlängerungen und neue Abos je Monats-Klasse: [gesamt, auf dem Server] */
  hist: [number, number][];
  days: SubDay[];
  chat: { channels: ChatChannel[]; hist: number[]; since: number | null; total: number };
}

const swr = createSwrCache("preview/subLengths", { maxEntries: 1, idleMs: 2 * 3600_000 });

const bucketSql = (col: string) =>
  `CASE ${BUCKETS.map((b, i) => `WHEN ${col} BETWEEN ${b.lo} AND ${b.hi} THEN ${i}`).join(" ")} END`;

export function getSubLengths(): Promise<SubLengths> {
  return swr("v1", 30 * 60_000, async () => {
    const db = await getDb();
    const [ch, hist, days, cch, chist] = await Promise.all([
      db.query<Record<string, string | null>>(`
        SELECT channel_id AS id,
          count(*) FILTER (WHERE kind = 'sub') AS neu,
          count(*) FILTER (WHERE kind = 'resub') AS re,
          count(*) FILTER (WHERE kind = 'subgift') AS gift,
          count(*) FILTER (WHERE kind IN ('sub', 'resub') AND plan = 'Prime') AS prime,
          count(*) FILTER (WHERE plan IN ('2000', '3000')) AS tier23,
          avg(months) FILTER (WHERE kind = 'resub') AS avg,
          percentile_disc(0.5) WITHIN GROUP (ORDER BY months) FILTER (WHERE kind = 'resub') AS median,
          count(*) FILTER (WHERE kind = 'resub' AND months >= 12) AS y1,
          count(*) FILTER (WHERE kind = 'resub' AND months >= 24) AS y2,
          max(months) FILTER (WHERE kind = 'resub') AS max,
          count(*) FILTER (WHERE kind IN ('sub', 'resub', 'subgift') AND on_server) AS on_server
        FROM twitch_subs GROUP BY 1`),
      db.query<{ b: number; n: string; s: string }>(`
        SELECT ${bucketSql("months")} AS b, count(*) AS n, count(*) FILTER (WHERE on_server) AS s
        FROM twitch_subs WHERE kind IN ('sub', 'resub') AND months > 0 GROUP BY 1`),
      db.query<{ day: string; neu: string; re: string; gift: string; avg: string | null }>(`
        SELECT to_char(at AT TIME ZONE 'Europe/Berlin', 'YYYY-MM-DD') AS day,
          count(*) FILTER (WHERE kind = 'sub') AS neu, count(*) FILTER (WHERE kind = 'resub') AS re,
          count(*) FILTER (WHERE kind = 'subgift') AS gift, avg(months) FILTER (WHERE kind = 'resub') AS avg
        FROM twitch_subs GROUP BY 1 ORDER BY 1`),
      db.query<Record<string, string | null>>(`
        SELECT channel_id AS id, count(*) AS chatters, avg(months) AS avg,
          percentile_disc(0.5) WITHIN GROUP (ORDER BY months) AS median,
          count(*) FILTER (WHERE months >= 12) AS y1, count(*) FILTER (WHERE founder) AS founder,
          extract(epoch FROM min(first_at)) * 1000 AS since
        FROM twitch_chat_sub_months GROUP BY 1`),
      db.query<{ b: number; n: string }>(`SELECT ${bucketSql("months")} AS b, count(*) AS n FROM twitch_chat_sub_months GROUP BY 1`),
    ]);
    const n = (v: string | null | undefined) => (v == null ? 0 : Number(v));
    const nn = (v: string | null | undefined) => (v == null ? null : Number(v));
    const h: [number, number][] = BUCKETS.map(() => [0, 0]);
    for (const r of hist.rows) if (r.b != null) h[r.b] = [Number(r.n), Number(r.s)];
    const ch2 = BUCKETS.map(() => 0);
    for (const r of chist.rows) if (r.b != null) ch2[r.b] = Number(r.n);
    const since = cch.rows.reduce<number | null>((m, r) => (r.since == null ? m : Math.min(m ?? Infinity, Number(r.since))), null);
    return {
      channels: ch.rows.map((r) => ({
        id: r.id!, neu: n(r.neu), re: n(r.re), gift: n(r.gift), prime: n(r.prime), tier23: n(r.tier23),
        avg: nn(r.avg), median: nn(r.median), y1: n(r.y1), y2: n(r.y2), max: nn(r.max), onServer: n(r.on_server),
      })),
      hist: h,
      days: days.rows.map((r) => ({ day: r.day, neu: Number(r.neu), re: Number(r.re), gift: Number(r.gift), avg: nn(r.avg) })),
      chat: {
        channels: cch.rows.map((r) => ({ id: r.id!, chatters: n(r.chatters), avg: n(r.avg), median: n(r.median), y1: n(r.y1), founder: n(r.founder) })),
        hist: ch2,
        since,
        total: cch.rows.reduce((s, r) => s + n(r.chatters), 0),
      },
    };
  });
}
