import "server-only";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";
import { getCostreamSpans, intersect, merge, type Iv } from "../twitch/costreamPairs";

/**
 * „Gemeinsam gestreamt“ aus Clips geschätzt (Vorschau). Jeder Clip kennt die Stream-Together-Runde zur Zeit seiner
 * Szene (twitch_clips.costream_session/_guests, lib/twitch/costream.ts). Szene = VOD-Start + vod_offset, ohne VOD die
 * Erstellzeit minus Cliplänge. Je Runde und Paar: Folgen von Clips, auf denen beide zu sehen sind, ±PAD. Getrennt wird
 * bei mehr als GAP ohne gemeinsamen Clip oder wenn ein Clip derselben Runde einen der beiden nicht zeigt. Beschnitten
 * auf die Zeit, in der beide live waren (VODs). Wo die Live-Erfassung (seit 13.11.) das Paar schon hat,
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
const GAP_MS = 60 * 60_000;
const SEASON = "2026-10-10";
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
          WHERE c.created_at >= '${SEASON}' AND c.costream_session IS NOT NULL AND cardinality(c.costream_guests) > 0`,
      ),
      db.query<{ player: string; s: number; e: number }>(
        `SELECT player, extract(epoch FROM created_at)::float8 * 1000 AS s, (extract(epoch FROM created_at) + duration_s)::float8 * 1000 AS e
           FROM (SELECT player, created_at, duration_s FROM twitch_vods UNION ALL SELECT player, created_at, duration_s FROM twitch_vods_pre) x
          WHERE created_at >= '${SEASON}'::date - 3`,
      ),
      db.query<{ id: string; login: string }>(`SELECT id, lower(twitch_login) AS login FROM players WHERE twitch_login IS NOT NULL`),
      getCostreamSpans(),
    ]);
    const byLogin = new Map(ids.rows.map((r) => [r.login, r.id]));
    const liveOf = new Map<string, Iv[]>();
    for (const v of vods.rows) (liveOf.get(v.player) ?? liveOf.set(v.player, []).get(v.player)!).push([v.s, v.e]);
    for (const [k, l] of liveOf) liveOf.set(k, merge(l));

    // Runde → Clips (Zeitpunkt, Beteiligte)
    const bySession = new Map<string, { t: number; who: Set<string> }[]>();
    for (const c of clips.rows) {
      const who = new Set([c.player, ...c.guests.map((g) => byLogin.get(g.toLowerCase())).filter((x): x is string => !!x)]);
      if (who.size < 2) continue;
      (bySession.get(c.session) ?? bySession.set(c.session, []).get(c.session)!).push({ t: c.t, who });
    }
    const sessions = new Set(bySession.keys());
    // Paar → Abschnitte (Folgen gemeinsamer Clips)
    const segs = new Map<string, { iv: Iv[]; clips: number }>();
    for (const list of bySession.values()) {
      list.sort((x, y) => x.t - y.t);
      const ids = [...new Set(list.flatMap((c) => [...c.who]))].sort();
      for (let i = 0; i < ids.length; i++)
        for (let j = i + 1; j < ids.length; j++) {
          const [a, b] = [ids[i], ids[j]];
          const pk = `${a}\n${b}`;
          let cur: [number, number] | null = null;
          let n = 0;
          const flush = () => {
            if (!cur) return;
            const e = segs.get(pk) ?? segs.set(pk, { iv: [], clips: 0 }).get(pk)!;
            e.iv.push([cur[0] - PAD_MS, cur[1] + PAD_MS]);
            e.clips += n;
            cur = null;
            n = 0;
          };
          for (const c of list) {
            const both = c.who.has(a) && c.who.has(b);
            if (!both) {
              // Clip derselben Runde ohne einen der beiden: nur trennen, wenn einer der beiden darauf ist (sonst unbekannt)
              if (c.who.has(a) || c.who.has(b)) flush();
              continue;
            }
            if (cur && c.t - cur[1] > GAP_MS) flush();
            if (cur) cur[1] = c.t;
            else cur = [c.t, c.t];
            n++;
          }
          flush();
        }
    }

    // Live erfasste Abschnitte je Paar (haben Vorrang)
    const liveByPair = new Map<string, Iv[]>();
    for (const s of live) (liveByPair.get(`${s.a}\n${s.b}`) ?? liveByPair.set(`${s.a}\n${s.b}`, []).get(`${s.a}\n${s.b}`)!).push([s.from, s.to]);
    for (const [k, l] of liveByPair) liveByPair.set(k, merge(l));

    const spans: EstSpan[] = live.map((s) => ({ a: s.a, b: s.b, from: s.from, to: s.to, clips: 0, kind: "live" }));
    for (const [pk, { iv, clips: n }] of segs) {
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
