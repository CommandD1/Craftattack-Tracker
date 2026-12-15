import "server-only";
import { connection } from "next/server";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";

/**
 * Auswertung der Twitch-Clips auf dem Server (twitch_clips.on_server, geholt von lib/twitch/twitchHistory.ts) für /twitch/clips:
 * wer clippt, welche Momente die Zuschauer am meisten clippen, und Momente, die auf mehreren Streams gleichzeitig
 * geclippt wurden (dasselbe Ereignis aus mehreren Blickwinkeln).
 *
 * Clip-Moment: Clips desselben Streamers, je höchstens MOMENT_GAP_S nach dem vorigen. Gezählt werden verschiedene
 * Clipper (ohne Bots), nicht Clips – sonst zählt ein einzelner Fleißiger wie viele Zuschauer.
 * Gemeinsamer Moment: Clip-Momente mit mindestens SHARED_MIN_CLIPPERS Clippern bei mindestens SHARED_MIN_STREAMS
 * Streamern, je höchstens SHARED_GAP_S auseinander und insgesamt höchstens SHARED_SPAN_S lang.
 */

const MOMENT_GAP_S = 90;
const SHARED_GAP_S = 120;
const SHARED_SPAN_S = 600;
const SHARED_MIN_CLIPPERS = 3;
const SHARED_MIN_STREAMS = 3;
const BOT_NAMES = new Set(["fossabot", "nightbot", "streamelements", "moobot", "wizebot", "streamlabs", "sery_bot"]);
export const isBot = (n: string) => BOT_NAMES.has(n) || /bot$/.test(n);

export interface ClipRef {
  id: string;
  title: string;
  url: string;
  thumb: string | null;
  views: number;
  creator: string | null;
}
export interface ClipMoment {
  player: string;
  at: string;
  clippers: number;
  clips: number;
  views: number;
  top: ClipRef;
}
export interface SharedMoment {
  at: string;
  /** je Streamer der stärkste Moment, meiste Clipper zuerst */
  parts: ClipMoment[];
  clippers: number;
}
export interface ClipStreamer {
  id: string;
  clips: number;
  clippers: number;
  views: number;
  /** Clips der fleißigsten fünf Clipper (ohne Bots) / alle Clips */
  top5Share: number;
  bots: number;
  /** Momente mit mindestens 5 Clippern */
  bigMoments: number;
}
export interface Clipper {
  name: string;
  clips: number;
  views: number;
  /** Streamer mit Anzahl, meiste zuerst */
  streamers: [string, number][];
  best: ClipRef & { player: string };
}
export interface ClipStats {
  clips: number;
  clippers: number;
  views: number;
  botClips: number;
  moments: number;
  bigMoments: number;
  topMoments: ClipMoment[];
  shared: SharedMoment[];
  streamers: ClipStreamer[];
  byClips: Clipper[];
  byViews: Clipper[];
  allround: Clipper[];
}

type Row = { id: string; player: string; t: number; title: string; v: number; c: string | null; url: string; thumb: boolean };

const ref = (r: Row): ClipRef => ({
  id: r.id,
  title: r.title,
  url: r.url,
  // über den eigenen Server (app/api/clip-thumb), der Browser verbindet sich nicht mit Twitch
  thumb: r.thumb ? `/api/clip-thumb/${encodeURIComponent(r.id)}` : null,
  views: r.v,
  creator: r.c,
});

function compute(rows: Row[], player: string | null): ClipStats {
  // Momente je Streamer (rows sind nach Streamer und Zeit sortiert)
  type M = { player: string; start: number; end: number; rows: Row[]; who: number; views: number };
  const ms: M[] = [];
  let cur: M | null = null;
  for (const r of rows) {
    if (cur && cur.player === r.player && r.t - cur.end <= MOMENT_GAP_S) {
      cur.rows.push(r);
      cur.end = r.t;
    } else {
      cur = { player: r.player, start: r.t, end: r.t, rows: [r], who: 0, views: 0 };
      ms.push(cur);
    }
  }
  for (const m of ms) {
    m.who = new Set(m.rows.map((r) => r.c?.toLowerCase()).filter((c): c is string => !!c && !isBot(c))).size;
    m.views = m.rows.reduce((s, r) => s + r.v, 0);
  }
  const toMoment = (m: M): ClipMoment => ({
    player: m.player,
    at: new Date(m.start * 1000).toISOString(),
    clippers: m.who,
    clips: m.rows.length,
    views: m.views,
    top: ref(m.rows.reduce((a, b) => (b.v > a.v ? b : a))),
  });

  // Gemeinsame Momente über alle Streamer
  const big = ms.filter((m) => m.who >= SHARED_MIN_CLIPPERS).sort((a, b) => a.start - b.start);
  const groups: M[][] = [];
  let g: M[] | null = null;
  let gStart = 0;
  let gEnd = 0;
  for (const m of big) {
    if (g && m.start - gEnd <= SHARED_GAP_S && m.start - gStart <= SHARED_SPAN_S) {
      g.push(m);
      gEnd = Math.max(gEnd, m.end);
    } else {
      g = [m];
      gStart = m.start;
      gEnd = m.end;
      groups.push(g);
    }
  }
  const shared = groups
    .map((gr) => {
      const best = new Map<string, M>();
      for (const m of gr) if (!best.has(m.player) || best.get(m.player)!.who < m.who) best.set(m.player, m);
      const parts = [...best.values()].sort((a, b) => b.who - a.who).map(toMoment);
      return { at: new Date(gr[0].start * 1000).toISOString(), parts, clippers: parts.reduce((s, p) => s + p.clippers, 0) };
    })
    .filter((s) => s.parts.length >= SHARED_MIN_STREAMS && (!player || s.parts.some((p) => p.player === player)))
    .sort((a, b) => b.parts.length - a.parts.length || b.clippers - a.clippers)
    .slice(0, 12);

  const mine = player ? rows.filter((r) => r.player === player) : rows;
  const mineMs = player ? ms.filter((m) => m.player === player) : ms;

  // Clipper
  const cl = new Map<string, { name: string; clips: number; views: number; per: Map<string, number>; best: Row }>();
  let botClips = 0;
  for (const r of mine) {
    if (!r.c) continue;
    const k = r.c.toLowerCase();
    if (isBot(k)) {
      botClips++;
      continue;
    }
    const e = cl.get(k) ?? cl.set(k, { name: r.c, clips: 0, views: 0, per: new Map(), best: r }).get(k)!;
    e.clips++;
    e.views += r.v;
    e.per.set(r.player, (e.per.get(r.player) ?? 0) + 1);
    if (r.v > e.best.v) e.best = r;
  }
  const clippers = [...cl.values()].map((e) => ({ name: e.name, e }));
  const toClipper = ({ name, e }: (typeof clippers)[number]): Clipper => ({
    name,
    clips: e.clips,
    views: e.views,
    streamers: [...e.per].sort((a, b) => b[1] - a[1]),
    best: { ...ref(e.best), player: e.best.player },
  });
  const top = (cmp: (a: (typeof clippers)[number], b: (typeof clippers)[number]) => number, n = 20) => [...clippers].sort(cmp).slice(0, n).map(toClipper);

  // Streamer
  const streamers: ClipStreamer[] = [];
  if (!player) {
    const by = new Map<string, Row[]>();
    for (const r of rows) (by.get(r.player) ?? by.set(r.player, []).get(r.player)!).push(r);
    for (const [id, rs] of by) {
      const per = new Map<string, number>();
      let bots = 0;
      for (const r of rs) {
        if (!r.c) continue;
        const k = r.c.toLowerCase();
        if (isBot(k)) bots++;
        else per.set(k, (per.get(k) ?? 0) + 1);
      }
      const top5 = [...per.values()].sort((a, b) => b - a).slice(0, 5).reduce((s, v) => s + v, 0);
      streamers.push({
        id,
        clips: rs.length,
        clippers: per.size,
        views: rs.reduce((s, r) => s + r.v, 0),
        top5Share: rs.length ? top5 / rs.length : 0,
        bots,
        bigMoments: ms.filter((m) => m.player === id && m.who >= 5).length,
      });
    }
    streamers.sort((a, b) => b.clippers - a.clippers);
  }

  return {
    clips: mine.length,
    clippers: cl.size,
    views: mine.reduce((s, r) => s + r.v, 0),
    botClips,
    moments: mineMs.length,
    bigMoments: mineMs.filter((m) => m.who >= 5).length,
    topMoments: [...mineMs].sort((a, b) => b.who - a.who || b.views - a.views).slice(0, 24).map(toMoment),
    shared,
    streamers,
    byClips: top((a, b) => b.e.clips - a.e.clips),
    byViews: top((a, b) => b.e.views - a.e.views),
    allround: top((a, b) => b.e.per.size - a.e.per.size || b.e.clips - a.e.clips, 12),
  };
}

const swr = createSwrCache("twitch/clipStats", { maxEntries: 6, idleMs: 20 * 60_000 });

/** Auswertung aller Clips oder eines Streamers (je 15 Minuten neu, nur das Ergebnis bleibt im Speicher) */
export async function getClipStats(player: string | null): Promise<ClipStats> {
  await connection(); // nur bei Anfragen (der Cache liest die Uhr)
  return swr(`clips:${player ?? ""}`, 15 * 60_000, async () => {
    const db = await getDb();
    const { rows } = await db.query<Row>(
      `SELECT id, player, extract(epoch FROM created_at)::float8 AS t, title, view_count AS v, nullif(creator_name, '') AS c, url, thumbnail IS NOT NULL AS thumb
         FROM twitch_clips WHERE on_server ORDER BY player, created_at`,
    );
    return compute(rows, player);
  });
}
