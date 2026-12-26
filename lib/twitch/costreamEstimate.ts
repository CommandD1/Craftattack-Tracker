import "server-only";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";
import { getLiveCostreamSpans, intersect, merge, type Iv } from "./costreamPairs";
import { getTrackerGaps, loadAllSessions } from "../players/sessions";
import { caSpans, onlineIndex, type CaMode } from "../players/onlineSpans";

/**
 * „Gemeinsam gestreamt“ aus Clips geschätzt, für die Zeit vor der Live-Erfassung (13.11.). Über getCostreamSpans
 * (estimated: true) auf Profil, Zeitstrahl und Verbindungen; Übersicht auf /twitch/gemeinsam.
 *
 * Annahme (Nutzer 15.12.): Zeitraum = beide durchgehend live auf Twitch (VODs). Darin zählen alle geprüften Clips, auf
 * denen einer der beiden ist (eigener Kanal oder als Gast); Zustand = beide in derselben Stream-Together-Runde.
 * Nur Clips, bei denen zum Zeitpunkt der Szene mindestens eine Person auf dem Clip auf CraftAttack online war (Nutzer
 * 19.12.); andere Clips gibt es für die Schätzung nicht. In Tracker-Lücken gilt niemand als online.
 * Ausnahme Filter „Alles“ (Nutzer 26.12.): `scope = "alle"` nimmt alle Clips, wie die Live-Erfassung alle Spiele zählt.
 * - kein Clip im Zeitraum → nicht zusammen
 * - ein Clip → sein Zustand gilt für den ganzen Zeitraum
 * - mehrere: der erste gilt ab Beginn, der letzte bis zum Ende; zwischen zwei unterschiedlichen Zuständen liegt die
 *   Grenze in der Mitte.
 * Szene eines Clips = Mitte des Clip-Inhalts: VOD-Start + vod_offset (= Clip-ENDE, Audio-Abgleich 2.12.2026) bzw. ohne VOD
 * die Erstellzeit, jeweils minus halbe Cliplänge.
 */

export type EstSpan = { a: string; b: string; from: number; to: number; clips: number; kind: "live" | "clip" };
export type CostreamEstimate = { spans: EstSpan[]; sessions: number; clips: number; liveFrom: number; offServer: number };

const SEASON = "2026-10-10";
const swr = createSwrCache("twitch/costreamEstimate", { maxEntries: 2 });
export type EstScope = "ca" | "alle";

type Clip = { id: number; t: number; with: string[] };

export function getCostreamEstimate(scope: EstScope = "ca"): Promise<CostreamEstimate> {
  return swr(scope, 6 * 3600_000, async () => {
    const live = await getLiveCostreamSpans();
    const liveFrom = live.length ? Math.min(...live.map((s) => s.from)) : Date.now();
    const db = await getDb();
    const [clips, vods, ids, sessionList] = await Promise.all([
      db.query<{ player: string; session: string | null; guests: string[] | null; t: number }>(
        `SELECT c.player, c.costream_session AS session, c.costream_guests AS guests,
                (CASE WHEN c.vod_offset IS NOT NULL AND coalesce(v.created_at, vp.created_at) IS NOT NULL
                      THEN extract(epoch FROM coalesce(v.created_at, vp.created_at)) + c.vod_offset
                      ELSE extract(epoch FROM c.created_at) END - coalesce(c.duration, 30) / 2.0)::float8 * 1000 AS t
           FROM twitch_clips c
           LEFT JOIN twitch_vods v ON v.id = c.vod_id
           LEFT JOIN twitch_vods_pre vp ON vp.id = c.vod_id
          WHERE c.created_at >= '${SEASON}' AND c.created_at < to_timestamp($1 / 1000.0) + interval '2 days' AND c.costream_checked_at IS NOT NULL`,
        [liveFrom],
      ),
      db.query<{ player: string; s: number; e: number }>(
        `SELECT player, extract(epoch FROM created_at)::float8 * 1000 AS s, (extract(epoch FROM created_at) + duration_s)::float8 * 1000 AS e
           FROM (SELECT player, created_at, duration_s FROM twitch_vods UNION ALL SELECT player, created_at, duration_s FROM twitch_vods_pre) x
          WHERE created_at >= '${SEASON}'::date - 3`,
      ),
      db.query<{ id: string; login: string }>(`SELECT id, lower(twitch_login) AS login FROM players WHERE twitch_login IS NOT NULL`),
      loadAllSessions(),
    ]);
    const online = onlineIndex(sessionList, liveFrom);
    const byLogin = new Map(ids.rows.map((r) => [r.login, r.id]));
    const liveOf = new Map<string, Iv[]>();
    for (const v of vods.rows) (liveOf.get(v.player) ?? liveOf.set(v.player, []).get(v.player)!).push([v.s, v.e]);
    for (const [k, l] of liveOf) liveOf.set(k, merge(l));

    // Je Spieler: Clips, auf denen er zu sehen ist, mit allen Beteiligten der Runde
    const ofPlayer = new Map<string, Clip[]>();
    const pairs = new Set<string>();
    const sessions = new Set<string>();
    let withGuests = 0;
    let offServer = 0;
    clips.rows.forEach((c, id) => {
      if (c.t >= liveFrom) return;
      const w = [...new Set([c.player, ...(c.guests ?? []).map((g) => byLogin.get(g.toLowerCase())).filter((x): x is string => !!x)])].sort();
      // Clip zählt nur, wenn gerade jemand darauf CraftAttack spielte
      if (!w.some((p) => online.at(p, c.t))) {
        offServer++;
        if (scope === "ca") return;
      }
      const clip = { id, t: c.t, with: w };
      for (const p of w) (ofPlayer.get(p) ?? ofPlayer.set(p, []).get(p)!).push(clip);
      if (w.length > 1) {
        withGuests++;
        if (c.session) sessions.add(c.session);
        for (let i = 0; i < w.length; i++) for (let j = i + 1; j < w.length; j++) pairs.add(`${w[i]}\n${w[j]}`);
      }
    });
    for (const l of ofPlayer.values()) l.sort((x, y) => x.t - y.t);

    const spans: EstSpan[] = live.map((s) => ({ a: s.a, b: s.b, from: s.from, to: s.to, clips: 0, kind: "live" }));
    const inRange = (l: Clip[], a: number, b: number) => {
      let lo = 0, hi = l.length;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (l[m].t < a) lo = m + 1;
        else hi = m;
      }
      const out: Clip[] = [];
      for (let i = lo; i < l.length && l[i].t <= b; i++) out.push(l[i]);
      return out;
    };
    // Nur Paare, die irgendwann auf einem Clip zusammen waren (sonst gibt es nach der Annahme keine gemeinsame Zeit)
    for (const pk of pairs) {
      const [a, b] = pk.split("\n");
      const both = intersect(intersect(liveOf.get(a) ?? [], liveOf.get(b) ?? []), [[0, liveFrom]]);
      for (const [s, e] of both) {
        const seen = new Set<number>();
        const list = [...inRange(ofPlayer.get(a) ?? [], s, e), ...inRange(ofPlayer.get(b) ?? [], s, e)]
          .filter((c) => !seen.has(c.id) && (seen.add(c.id), true))
          .sort((x, y) => x.t - y.t)
          .map((c) => ({ t: c.t, on: c.with.includes(a) && c.with.includes(b) }));
        if (!list.some((c) => c.on)) continue;
        // Zustandswechsel in der Mitte zwischen zwei Clips
        let from = list[0].on ? s : -1;
        let n = list[0].on ? 1 : 0;
        for (let i = 1; i < list.length; i++) {
          const p = list[i - 1], c = list[i];
          if (p.on === c.on) {
            if (c.on) n++;
            continue;
          }
          const mid = (p.t + c.t) / 2;
          if (c.on) {
            from = mid;
            n = 1;
          } else {
            if (mid - from >= 60_000) spans.push({ a, b, from, to: mid, clips: n, kind: "clip" });
            from = -1;
          }
        }
        if (list[list.length - 1].on && e - from >= 60_000) spans.push({ a, b, from, to: e, clips: n, kind: "clip" });
      }
    }
    spans.sort((x, y) => x.from - y.from);
    return { spans, sessions: sessions.size, clips: withGuests, liveFrom, offServer };
  });
}

export type CostreamView = CostreamEstimate & { mode: CaMode; gaps: { from: number; to: number }[] };
const viewSwr = createSwrCache("twitch/costreamView", { maxEntries: 3 });

/**
 * Übersicht /twitch/gemeinsam im Filter „CraftAttack / Alles“: Bei `einer`/`beide` werden live erfasste UND geschätzte
 * Abschnitte auf die Zeit zugeschnitten, in der einer bzw. beide auf CraftAttack online waren (wie auf /verbindungen),
 * sonst wären live (alle Spiele) und Schätzung (nur Clips von CraftAttack) nicht vergleichbar. `gaps` = Tracker-Lücken:
 * dort gilt niemand als online.
 */
export function getCostreamView(mode: CaMode): Promise<CostreamView> {
  return viewSwr(mode, 6 * 3600_000, async () => {
    const [est, gaps] = await Promise.all([getCostreamEstimate(mode === "alle" ? "alle" : "ca"), getTrackerGaps().catch(() => [])]);
    if (mode === "alle") return { ...est, mode, gaps };
    const online = onlineIndex(await loadAllSessions(), Date.now());
    const spans: EstSpan[] = [];
    for (const s of est.spans) for (const [from, to] of caSpans(online, mode, s.a, s.b, s.from, s.to)) if (to - from >= 60_000) spans.push({ ...s, from, to });
    return { ...est, spans, mode, gaps };
  });
}
