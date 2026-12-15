import "server-only";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";
import { getCostreamSpans, intersect, merge, type Iv } from "../twitch/costreamPairs";

/**
 * „Gemeinsam gestreamt“ aus Clips geschätzt (Vorschau). Jeder Clip kennt die Stream-Together-Runde zur Zeit seiner
 * Szene (twitch_clips.costream_session/_guests, lib/twitch/costream.ts). Szene = VOD-Start + vod_offset, ohne VOD die
 * Erstellzeit minus Cliplänge. Je Runde und Paar: vom ersten bis zum letzten Clip, auf dem beide zu sehen sind, ±PAD,
 * beschnitten auf die Zeit, in der beide live waren (VODs). Wo die Live-Erfassung (seit 13.11.) das Paar schon hat,
 * zählt nur sie; die Schätzung füllt die Lücken.
 */

export type EstSpan = { a: string; b: string; from: number; to: number; clips: number; kind: "live" | "clip" };
export type CostreamEstimate = {
  spans: EstSpan[];
  sessions: number;
  clips: number;
  liveFrom: number;
};

const PAD_MS = 2 * 60_000;
const swr = createSwrCache("preview/costreamEstimate", { maxEntries: 1 });

export function getCostreamEstimate(): Promise<CostreamEstimate> {
  return swr("all", 15 * 60_000, async () => {
    const db = await getDb();
    const [clips, vods, ids, live] = await Promise.all([
      db.query<{ player: string; session: string; guests: string[]; t: number }>(
        `SELECT c.player, c.costream_session AS session, c.costream_guests AS guests,
                (CASE WHEN c.vod_offset IS NOT NULL AND coalesce(v.created_at, vp.created_at) IS NOT NULL
                      THEN extract(epoch FROM coalesce(v.created_at, vp.created_at)) + c.vod_offset
                      ELSE extract(epoch FROM c.created_at) - coalesce(c.duration, 30) END)::float8 * 1000 AS t
           FROM twitch_clips c
           LEFT JOIN twitch_vods v ON v.id = c.vod_id
           LEFT JOIN twitch_vods_pre vp ON vp.id = c.vod_id
          WHERE c.created_at >= '2026-10-01' AND c.costream_session IS NOT NULL AND cardinality(c.costream_guests) > 0`,
      ),
      db.query<{ player: string; s: number; e: number }>(
        `SELECT player, extract(epoch FROM created_at)::float8 * 1000 AS s, (extract(epoch FROM created_at) + duration_s)::float8 * 1000 AS e
           FROM (SELECT player, created_at, duration_s FROM twitch_vods UNION ALL SELECT player, created_at, duration_s FROM twitch_vods_pre) x
          WHERE created_at >= '2026-09-25'`,
      ),
      db.query<{ id: string; login: string }>(`SELECT id, lower(twitch_login) AS login FROM players WHERE twitch_login IS NOT NULL`),
      getCostreamSpans(),
    ]);
    const byLogin = new Map(ids.rows.map((r) => [r.login, r.id]));
    const liveOf = new Map<string, Iv[]>();
    for (const v of vods.rows) (liveOf.get(v.player) ?? liveOf.set(v.player, []).get(v.player)!).push([v.s, v.e]);
    for (const [k, l] of liveOf) liveOf.set(k, merge(l));

    // Runde → Paar → Szenen-Zeitpunkte
    const pairTimes = new Map<string, number[]>();
    const sessions = new Set<string>();
    for (const c of clips.rows) {
      const who = [...new Set([c.player, ...c.guests.map((g) => byLogin.get(g.toLowerCase())).filter((x): x is string => !!x)])].sort();
      if (who.length < 2) continue;
      sessions.add(c.session);
      for (let i = 0; i < who.length; i++)
        for (let j = i + 1; j < who.length; j++) {
          const k = `${c.session}\n${who[i]}\n${who[j]}`;
          (pairTimes.get(k) ?? pairTimes.set(k, []).get(k)!).push(c.t);
        }
    }

    // Live erfasste Abschnitte je Paar (haben Vorrang)
    const liveByPair = new Map<string, Iv[]>();
    for (const s of live) (liveByPair.get(`${s.a}\n${s.b}`) ?? liveByPair.set(`${s.a}\n${s.b}`, []).get(`${s.a}\n${s.b}`)!).push([s.from, s.to]);
    for (const [k, l] of liveByPair) liveByPair.set(k, merge(l));

    const spans: EstSpan[] = live.map((s) => ({ a: s.a, b: s.b, from: s.from, to: s.to, clips: 0, kind: "live" }));
    const est = new Map<string, { iv: Iv[]; clips: number }>();
    for (const [k, ts] of pairTimes) {
      const [, a, b] = k.split("\n");
      ts.sort((x, y) => x - y);
      const e = est.get(`${a}\n${b}`) ?? est.set(`${a}\n${b}`, { iv: [], clips: 0 }).get(`${a}\n${b}`)!;
      e.iv.push([ts[0] - PAD_MS, ts[ts.length - 1] + PAD_MS]);
      e.clips += ts.length;
    }
    for (const [pk, { iv, clips: n }] of est) {
      const [a, b] = pk.split("\n");
      let both = intersect(intersect(merge(iv), liveOf.get(a) ?? []), liveOf.get(b) ?? []);
      both = subtract(both, liveByPair.get(pk) ?? []);
      const total = both.reduce((s, [x, y]) => s + y - x, 0) || 1;
      for (const [x, y] of both) if (y - x >= 60_000) spans.push({ a, b, from: x, to: y, clips: Math.max(1, Math.round((n * (y - x)) / total)), kind: "clip" });
    }
    spans.sort((x, y) => x.from - y.from);
    const liveFrom = live.length ? Math.min(...live.map((s) => s.from)) : Date.now();
    return { spans, sessions: sessions.size, clips: clips.rows.length, liveFrom };
  });
}

/** x ohne y (beide sortiert, zusammengelegt) */
function subtract(x: Iv[], y: Iv[]): Iv[] {
  const out: Iv[] = [];
  for (const [a0, b0] of x) {
    let a = a0;
    for (const [c, d] of y) {
      if (d <= a || c >= b0) continue;
      if (c > a) out.push([a, c]);
      a = Math.max(a, d);
      if (a >= b0) break;
    }
    if (a < b0) out.push([a, b0]);
  }
  return out;
}
