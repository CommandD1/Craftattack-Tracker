import "server-only";
import { getDb } from "../core/db";
import { getPlayerDay, type PlayerDay } from "../viewers/viewerMigration";
import { loadChatDay } from "../chat/ingameChat";
import { subRowsSql } from "../twitch/earnings";

/**
 * Stream-Herzschlag (Vorschau): alles, was während der Streams eines Spielers an einem Tag passiert, auf einer
 * Zeitachse. Zuschauerverlauf, Raids, geteilte Chats und Auffälligkeiten kommen aus `getPlayerDay` (wie /zuschauer),
 * dazu Abos, Bits, Clips, Server-Zeit, Tode, Fortschritte, Ingame-Chat und Voicechat-Partner. Nur Lesen.
 */

export interface Beat {
  day: PlayerDay;
  from: number;
  to: number;
  /**
   * Wurde der Twitch-Chat dieses Streams gelesen? Wenn nicht, sind Abos und Bits unbekannt und nicht 0 (v. a. 10. bis
   * 13.10., bevor der Live-Chat mitlief, bei Kanälen ohne VOD)
   */
  chatRead: boolean;
  /** Abos je Minute */
  subs: { at: number; n: number }[];
  cheers: { at: number; bits: number; by: string }[];
  clips: { at: number; title: string; views: number; url: string }[];
  /** Server: online-Abschnitte, AFK-Abschnitte */
  online: [number, number][];
  afk: [number, number][];
  deaths: { at: number; text: string }[];
  advs: { at: number; text: string }[];
  chat: { at: number; text: string }[];
  voice: { from: number; to: number; names: string[] }[];
  bursts: { at: number; n: number }[];
}

const ms = (d: Date | string) => (typeof d === "string" ? Date.parse(d) : d.getTime());

/** Abschnitte aus Start/Ende-Ereignissen; offener Anfang = Fensterbeginn, offenes Ende = Fensterende */
function spans(rows: { at: number; on: boolean }[], from: number, to: number, startOn: boolean): [number, number][] {
  const out: [number, number][] = [];
  let open: number | null = startOn ? from : null;
  for (const r of rows) {
    if (r.on && open === null) open = r.at;
    else if (!r.on && open !== null) {
      out.push([open, r.at]);
      open = null;
    }
  }
  if (open !== null) out.push([open, to]);
  return out;
}

export async function loadBeat(id: string, wanted?: string): Promise<Beat | null> {
  const day = await getPlayerDay(id, wanted);
  if (!day || day.points.length === 0) return null;
  const from = day.points[0][0];
  // Läuft der Stream noch, endet die Achse kurz nach dem letzten Messpunkt statt um Mitternacht
  const to = Math.min(day.end, day.points[day.points.length - 1][0] + 30 * 60_000);
  const db = await getDb();
  const a = new Date(from);
  const b = new Date(to);
  const [subs, cheers, clips, ev, before, chatDay, read] = await Promise.all([
    // Abos wie auf /twitch (Einzelmeldungen, Community-Geschenk einmal); für Zeiten, bevor twitch_subs den Kanal
    // erfasste, die Minuten-Summen aus den Ereignissen (Live-Chat bzw. VOD-Nachtrag)
    db.query<{ at: Date; n: number }>(
      `SELECT at, units AS n FROM (${subRowsSql("t.channel_id = $1 AND t.at >= $2 AND t.at < $3")}) s
       UNION ALL
       SELECT at, value FROM events WHERE type = 'subscription' AND player = $1 AND at >= $2 AND at < $3
          AND at < coalesce((SELECT min(at) FROM twitch_subs WHERE channel_id = $1), 'infinity') ORDER BY 1`,
      [id, a, b],
    ),
    db.query<{ at: Date; bits: number; by: string | null }>(`SELECT at, bits, from_name AS by FROM twitch_cheers WHERE channel_id = $1 AND at >= $2 AND at < $3 ORDER BY at`, [id, a, b]),
    db.query<{ created_at: Date; title: string; view_count: number; url: string; vod_id: string | null; vod_offset: number | null; duration: number }>(
      `SELECT created_at, title, view_count, url, vod_id, vod_offset, duration FROM twitch_clips
        WHERE player = $1 AND created_at >= $2 AND created_at < $3::timestamptz + interval '2 days' ORDER BY view_count DESC LIMIT 400`,
      [id, a, b],
    ),
    db.query<{ at: Date; type: string; value: number | null; meta: Record<string, string> | null }>(
      `SELECT at, type, value, meta FROM events
        WHERE player = $1 AND at >= $2::timestamptz - interval '1 hour' AND at < $3
          AND type IN ('join', 'leave', 'afk_start', 'afk_end', 'death', 'achievement', 'voice_session', 'follower_burst') ORDER BY at`,
      [id, a, b],
    ),
    // War er zu Fensterbeginn schon online bzw. AFK?
    db.query<{ type: string }>(
      `SELECT DISTINCT ON (k) type FROM (SELECT type, CASE WHEN type IN ('join','leave') THEN 'o' ELSE 'a' END AS k, at FROM events
        WHERE player = $1 AND at < $2 AND type IN ('join', 'leave', 'afk_start', 'afk_end') AND at > $2::timestamptz - interval '3 days') x ORDER BY k, at DESC`,
      [id, a],
    ),
    loadChatDay(wanted ?? day.day).catch(() => null),
    // Live gelesen (irc_joined, seit 7.11.) oder VOD erledigt (scripts/vod-chat.mjs: nachgelesen bzw. vom Live-Chat gedeckt)
    db.query<{ ok: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM irc_joined WHERE player = $1 AND bin BETWEEN $4 AND $5)
           OR EXISTS (SELECT 1 FROM twitch_vods v JOIN vod_chat_progress p ON p.vod_id = v.id
                       WHERE v.player = $1 AND v.created_at < $3 AND v.created_at + make_interval(secs => v.duration_s) > $2) AS ok`,
      [id, a, b, Math.floor(from / 300_000), Math.floor(to / 300_000)],
    ),
  ]);
  const at = (e: { at: Date; meta: Record<string, string> | null }) => (e.meta?.feedAt ? ms(e.meta.feedAt) : ms(e.at));
  const inWin = (t: number) => t >= from && t < to;
  const types = new Set(before.rows.map((r) => r.type));
  const evs = ev.rows.filter((e) => e.at.getTime() >= from);

  // Clip-Zeit: Mitte des Clip-Inhalts im VOD (vod_offset ist das Ende), sonst Erstellzeit
  const vodStart = new Map(day.vods.map((v) => [v.vodId, v.vodStart]));
  const clipRows = clips.rows.flatMap((c) => {
    const vs = c.vod_id ? vodStart.get(c.vod_id) : undefined;
    const t = vs !== undefined && c.vod_offset !== null ? vs + (c.vod_offset - c.duration / 2) * 1000 : ms(c.created_at) - (c.duration / 2) * 1000;
    return inWin(t) ? [{ at: t, title: c.title, views: c.view_count, url: c.url }] : [];
  });

  return {
    day,
    from,
    to,
    chatRead: subs.rows.length > 0 || cheers.rows.length > 0 || read.rows[0].ok,
    subs: subs.rows.map((s) => ({ at: ms(s.at), n: s.n ?? 0 })),
    cheers: cheers.rows.map((c) => ({ at: ms(c.at), bits: c.bits, by: c.by ?? "" })),
    clips: clipRows,
    online: spans(evs.filter((e) => e.type === "join" || e.type === "leave").map((e) => ({ at: ms(e.at), on: e.type === "join" })), from, to, types.has("join")),
    afk: spans(evs.filter((e) => e.type === "afk_start" || e.type === "afk_end").map((e) => ({ at: ms(e.at), on: e.type === "afk_start" })), from, to, types.has("afk_start")),
    deaths: evs.filter((e) => e.type === "death" && inWin(at(e))).map((e) => ({ at: at(e), text: e.meta?.deathMessage ?? "Tod" })),
    advs: evs.filter((e) => e.type === "achievement" && inWin(at(e))).map((e) => ({ at: at(e), text: e.meta?.title ?? "Fortschritt" })),
    chat: (chatDay ?? []).filter((c) => c.p === id && c.k === "c" && inWin(c.t)).map((c) => ({ at: c.t, text: c.x })),
    voice: evs
      .filter((e) => e.type === "voice_session")
      .flatMap((e) => {
        const f = ms(e.at);
        const t2 = e.meta?.endAt ? ms(e.meta.endAt) : f + Number(e.meta?.seconds ?? 0) * 1000;
        return t2 > from && f < to ? [{ from: Math.max(f, from), to: Math.min(t2, to), names: (e.meta?.withNames ?? "").split("\n").filter(Boolean) }] : [];
      }),
    bursts: evs.filter((e) => e.type === "follower_burst" && inWin(ms(e.at))).map((e) => ({ at: ms(e.at), n: e.value ?? 0 })),
  };
}
