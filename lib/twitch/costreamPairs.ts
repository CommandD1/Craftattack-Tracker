import "server-only";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";

/**
 * „Gemeinsam gestreamt“ (Twitch Stream Together) als Zeitabschnitte je Paar. Grundlage: `costream_presence`
 * (lib/twitch/costream.ts, minutengenau seit 13.11.2026). Twitch hält eine Sitzung bis zu 48 Std offen, auch wenn
 * niemand live ist – gezählt wird deshalb nur, solange BEIDE live waren (stream_start/stream_end des Trackers, ergänzt
 * um die Twitch-VODs, weil der Tracker nicht jeden Stream als Ereignis hat).
 */

/** estimated: aus Clips geschätzt (vor der Live-Erfassung, lib/twitch/costreamEstimate.ts) */
export type CostreamSpan = { a: string; b: string; from: number; to: number; host: string | null; estimated?: boolean };

const swr = createSwrCache("twitch/costreamPairs", { maxEntries: 3 });
const TTL = 10 * 60_000;

export type Iv = [number, number];

/** Schnittmenge zweier sortierter Abschnittslisten */
export function intersect(x: Iv[], y: Iv[]): Iv[] {
  const out: Iv[] = [];
  let i = 0, j = 0;
  while (i < x.length && j < y.length) {
    const a = Math.max(x[i][0], y[j][0]), b = Math.min(x[i][1], y[j][1]);
    if (b > a) out.push([a, b]);
    if (x[i][1] < y[j][1]) i++;
    else j++;
  }
  return out;
}

/** Sortierte, zusammengelegte Abschnitte */
export function merge(list: Iv[]): Iv[] {
  list.sort((x, y) => x[0] - y[0]);
  const out: Iv[] = [];
  for (const [a, b] of list) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Live-Abschnitte je Spieler: stream_start/stream_end (laufender Stream bis jetzt, höchstens 24 Std ohne Ende) plus VODs */
async function liveSpans(): Promise<Map<string, Iv[]>> {
  const db = await getDb();
  const [{ rows }, vods] = await Promise.all([
    db.query<{ player: string; at: Date; type: string }>(
      `SELECT player, at, type FROM events WHERE type IN ('stream_start', 'stream_end') AND player IS NOT NULL AND at >= '2026-11-12' ORDER BY player, at`,
    ),
    db.query<{ player: string; s: Date; d: number }>(`SELECT player, created_at AS s, duration_s AS d FROM twitch_vods WHERE created_at >= '2026-11-12'`),
  ]);
  const now = Date.now();
  const out = new Map<string, Iv[]>();
  let open: { player: string; at: number } | null = null;
  const close = (to: number) => {
    if (!open) return;
    const list = out.get(open.player) ?? out.set(open.player, []).get(open.player)!;
    list.push([open.at, Math.min(to, open.at + 24 * 3600_000)]);
    open = null;
  };
  for (const r of rows) {
    if (open && open.player !== r.player) close(now);
    const t = r.at.getTime();
    if (r.type === "stream_start") {
      if (open) close(t);
      open = { player: r.player, at: t };
    } else close(t);
  }
  close(now);
  for (const v of vods.rows) {
    const list = out.get(v.player) ?? out.set(v.player, []).get(v.player)!;
    list.push([v.s.getTime(), v.s.getTime() + v.d * 1000]);
  }
  for (const [k, list] of out) out.set(k, merge(list));
  return out;
}

/**
 * Alle Abschnitte, in denen zwei Spieler gemeinsam live waren (a < b): live erfasst und davor aus Clips geschätzt.
 * `scope`: „ca“ = Schätzung nur aus Clips mit jemandem auf CraftAttack (für die Filter CraftAttack), „alle“ = aus allen Clips.
 */
export function getCostreamSpans(scope: "ca" | "alle" = "ca"): Promise<CostreamSpan[]> {
  return swr(`all:${scope}`, TTL, async () => {
    const [live, { getCostreamEstimate }] = await Promise.all([getLiveCostreamSpans(), import("./costreamEstimate")]);
    const est = await getCostreamEstimate(scope).catch(() => null);
    const out: CostreamSpan[] = [...live];
    for (const s of est?.spans ?? []) if (s.kind === "clip") out.push({ a: s.a, b: s.b, from: s.from, to: s.to, host: null, estimated: true });
    return out.sort((p, q) => p.from - q.from);
  });
}

/** Nur live erfasste Abschnitte (seit 13.11.2026), zeitlich sortiert */
export function getLiveCostreamSpans(): Promise<CostreamSpan[]> {
  return swr("spans", TTL, async () => {
    const db = await getDb();
    const [{ rows }, live] = await Promise.all([
      db.query<{ session_key: string; player: string; host: string | null; s: Date; e: Date }>(
        // `player` fehlt bei manchen Einträgen (v. a. beim Host) → über den Twitch-Login zuordnen
        `SELECT p.session_key, coalesce(p.player, me.id) AS player, h.id AS host, p.started_at AS s, coalesce(p.ended_at, p.last_seen_at) AS e
           FROM costream_presence p
           LEFT JOIN players h ON lower(h.twitch_login) = lower(p.host_login)
           LEFT JOIN players me ON lower(me.twitch_login) = lower(p.login)
          WHERE coalesce(p.player, me.id) IS NOT NULL`,
      ),
      liveSpans(),
    ]);
    const bySession = new Map<string, typeof rows>();
    for (const r of rows) (bySession.get(r.session_key) ?? bySession.set(r.session_key, []).get(r.session_key)!).push(r);
    const out: CostreamSpan[] = [];
    for (const ps of bySession.values())
      for (let i = 0; i < ps.length; i++)
        for (let j = i + 1; j < ps.length; j++) {
          const [x, y] = ps[i].player < ps[j].player ? [ps[i], ps[j]] : [ps[j], ps[i]];
          if (x.player === y.player) continue;
          const from = Math.max(x.s.getTime(), y.s.getTime()), to = Math.min(x.e.getTime(), y.e.getTime());
          if (to <= from) continue;
          const both = intersect(intersect([[from, to]], live.get(x.player) ?? []), live.get(y.player) ?? []);
          for (const [a, b] of both) if (b - a >= 60_000) out.push({ a: x.player, b: y.player, from: a, to: b, host: x.host ?? y.host ?? null });
        }
    return out.sort((p, q) => p.from - q.from);
  });
}

/** Mit wem ein Spieler gemeinsam gestreamt hat: Partner, Sekunden, Anzahl Abschnitte, zuletzt; längste zuerst */
export async function getCostreamPartners(id: string): Promise<{ partner: string; seconds: number; estSeconds: number; times: number; last: number }[]> {
  const m = new Map<string, { partner: string; seconds: number; estSeconds: number; times: number; last: number }>();
  for (const s of await getCostreamSpans()) {
    if (s.a !== id && s.b !== id) continue;
    const o = s.a === id ? s.b : s.a;
    const e = m.get(o) ?? m.set(o, { partner: o, seconds: 0, estSeconds: 0, times: 0, last: 0 }).get(o)!;
    e.seconds += (s.to - s.from) / 1000;
    if (s.estimated) e.estSeconds += (s.to - s.from) / 1000;
    e.times++;
    e.last = Math.max(e.last, s.to);
  }
  return [...m.values()].sort((x, y) => y.seconds - x.seconds);
}
