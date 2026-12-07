import "server-only";
import { getDb } from "../core/db";
import { loadGuestScan, type GuestScan } from "./guestScan";
import { loadGuestFile, loadGuests, type Guest } from "./guestList";

/** Stream-Titel nennt CraftAttack (einziger Hinweis, ob ein Gast gerade auf dem Server ist) */
export const CA_TITLE_SQL = `(craft[ -]?attack|\\mca ?14\\M)`;

export interface GuestStream {
  id: string;
  start: number;
  end: number;
  minutes: number;
  avg: number;
  peak: number;
  msgs: number;
  title: string;
  ca: boolean;
}

export interface GuestView {
  guest: Guest;
  name: string;
  live: { at: number; viewers: number; title: string; game: string | null; since: number } | null;
  streams: GuestStream[];
  vods: { id: string; at: number; seconds: number; title: string; views: number; ca: boolean }[];
  followers: { first: { at: number; n: number } | null; last: { at: number; n: number } | null; days: { day: string; n: number }[] };
  clips: { total: number; views: number; top: { id: string; at: number; title: string; views: number; creator: string | null; url: string }[] };
  irc: { kind: string; n: number; amount: number }[];
  raids: { at: number; from: string; player: string | null; viewers: number }[];
  costream: { at: number; end: number | null; host: string; with: { login: string; player: string | null }[] }[];
  feed: { at: number; message: string; victim: string | null }[];
  /** YouTube-Uploads seit Staffelbeginn (nur mit Kanal-ID in guests.json); Livestreams mit Zuschauer-Spitze */
  youtube: { id: string; at: number; title: string; format: string; seconds: number | null; views: number | null; ca: boolean; live: boolean; peak: number | null }[];
  /** Skin, Voicechat und Ingame-Chat aus dem VOD-Scan; names = Spielernamen dazu */
  scan: (GuestScan & { made: string }) | null;
  names: Record<string, string>;
}

/** Übersicht aller Gäste (für die Auswahl) */
export async function listGuests(): Promise<{ guest: Guest; name: string; liveViewers: number | null; streams: number; minutes: number }[]> {
  const guests = await loadGuests();
  const db = await getDb();
  const rows = (
    await db.query<{ login: string; streams: number; minutes: number; live: number | null }>(
      `SELECT login, count(DISTINCT stream_id)::int AS streams, count(*)::int AS minutes,
              max(viewers) FILTER (WHERE at > now() - interval '3 minutes') AS live
         FROM guest_samples WHERE login = ANY($1) GROUP BY login`,
      [guests.map((g) => g.login)],
    )
  ).rows;
  const by = new Map(rows.map((r) => [r.login, r]));
  return guests.map((g) => ({ guest: g, name: g.name ?? g.login, liveViewers: by.get(g.login)?.live ?? null, streams: by.get(g.login)?.streams ?? 0, minutes: by.get(g.login)?.minutes ?? 0 }));
}

export async function getGuestView(login: string): Promise<GuestView | null> {
  const guest = (await loadGuests()).find((g) => g.login === login);
  if (!guest) return null;
  const name = guest.name ?? guest.login;
  const db = await getDb();
  const [scan, people, live, streams, vods, fol, clipSum, clipTop, irc, raids, co, feed, yt] = await Promise.all([
    loadGuestScan(login),
    db.query<{ id: string; name: string }>(`SELECT id, name FROM players`),
    db.query<{ at: Date; viewers: number; title: string; game: string | null; since: string }>(
      `SELECT at, viewers, title, game, stream_id AS since FROM guest_samples WHERE login = $1 AND at > now() - interval '3 minutes' ORDER BY at DESC LIMIT 1`,
      [login],
    ),
    db.query<{ id: string; start: Date; end: Date; minutes: number; avg: number; peak: number; msgs: number; title: string; ca: boolean }>(
      `SELECT stream_id AS id, min(at) AS start, max(at) AS end, count(*)::int AS minutes, round(avg(viewers))::int AS avg, max(viewers) AS peak,
              sum(msgs)::int AS msgs, (array_agg(title ORDER BY at DESC))[1] AS title, bool_or(title ~* '${CA_TITLE_SQL}') AS ca
         FROM guest_samples WHERE login = $1 GROUP BY stream_id ORDER BY min(at) DESC LIMIT 100`,
      [login],
    ),
    db.query<{ id: string; created_at: Date; duration_s: number; title: string; view_count: number; ca: boolean }>(
      `SELECT id, created_at, duration_s, title, view_count, title ~* '${CA_TITLE_SQL}' AS ca FROM guest_vods WHERE login = $1 ORDER BY created_at DESC`,
      [login],
    ),
    db.query<{ day: string; n: number; at: Date }>(
      `SELECT DISTINCT ON (day) to_char(at AT TIME ZONE 'Europe/Berlin', 'YYYY-MM-DD') AS day, followers AS n, at
         FROM guest_followers WHERE login = $1 ORDER BY day, at DESC`,
      [login],
    ),
    db.query<{ total: number; views: string | null }>(`SELECT count(*)::int AS total, sum(view_count) AS views FROM guest_clips WHERE login = $1`, [login]),
    db.query<{ id: string; created_at: Date; title: string; view_count: number; creator_name: string | null; url: string }>(
      `SELECT id, created_at, title, view_count, creator_name, url FROM guest_clips WHERE login = $1 ORDER BY view_count DESC LIMIT 15`,
      [login],
    ),
    db.query<{ kind: string; n: number; amount: number }>(`SELECT kind, count(*)::int AS n, sum(amount)::int AS amount FROM guest_irc WHERE login = $1 GROUP BY kind`, [login]),
    db.query<{ at: Date; actor: string | null; amount: number; player: string | null }>(
      `SELECT g.at, g.actor, g.amount, p.id AS player FROM guest_irc g LEFT JOIN players p ON lower(p.twitch_login) = lower(g.actor)
        WHERE g.login = $1 AND g.kind = 'raid' ORDER BY g.at DESC LIMIT 50`,
      [login],
    ),
    db.query<{ started_at: Date; ended_at: Date | null; host_login: string; others: { login: string; player: string | null }[] }>(
      `SELECT me.started_at, me.ended_at, me.host_login,
              coalesce((SELECT json_agg(DISTINCT jsonb_build_object('login', o.login, 'player', o.player)) FROM costream_presence o
                         WHERE o.session_key = me.session_key AND o.login <> me.login
                           AND o.started_at <= coalesce(me.ended_at, me.last_seen_at) AND coalesce(o.ended_at, o.last_seen_at) >= me.started_at), '[]') AS others
         FROM costream_presence me WHERE me.login = $1 ORDER BY me.started_at DESC LIMIT 50`,
      [login],
    ),
    db.query<{ at: Date; message: string; victim: string | null }>(
      // der Feed liefert denselben Eintrag manchmal mehrfach mit wenigen Sekunden Abstand
      `SELECT at, message, victim FROM (
         SELECT DISTINCT ON (data->>'message', player, date_trunc('minute', at)) at, data->>'message' AS message, player AS victim
           FROM feed_items WHERE data->>'message' ILIKE $1 ORDER BY data->>'message', player, date_trunc('minute', at), at) f
        ORDER BY at DESC LIMIT 50`,
      [`%${name.replace(/[%_\\]/g, "")}%`],
    ),
    db.query<{ id: string; published_at: Date; title: string; format: string; duration_s: number | null; views: string | null; ca: boolean; live: boolean; peak: number | null }>(
      `SELECT v.id, coalesce(v.live_start, v.published_at) AS published_at, v.title, v.format, v.duration_s, v.views, v.title ~* '${CA_TITLE_SQL}' AS ca,
              v.live_start IS NOT NULL AND v.live_end IS NULL AS live, (SELECT max(viewers) FROM guest_yt_live l WHERE l.video_id = v.id) AS peak
         FROM guest_yt_videos v WHERE v.login = $1 ORDER BY 2 DESC LIMIT 100`,
      [login],
    ),
  ]);
  const days = fol.rows.map((r) => ({ day: r.day, n: r.n }));
  const pt = (r: { at: Date; n: number } | undefined) => (r ? { at: r.at.getTime(), n: r.n } : null);
  const l = live.rows[0];
  return {
    guest,
    name,
    scan,
    names: Object.fromEntries(people.rows.map((r) => [r.id, r.name])),
    live: l ? { at: l.at.getTime(), viewers: l.viewers, title: l.title, game: l.game, since: Date.parse(l.since) } : null,
    streams: streams.rows.map((r) => ({ ...r, start: r.start.getTime(), end: r.end.getTime() })),
    vods: vods.rows.map((r) => ({ id: r.id, at: r.created_at.getTime(), seconds: r.duration_s, title: r.title, views: r.view_count, ca: r.ca })),
    followers: { first: pt(fol.rows[0]), last: pt(fol.rows.at(-1)), days },
    clips: {
      total: clipSum.rows[0]?.total ?? 0,
      views: Number(clipSum.rows[0]?.views ?? 0),
      top: clipTop.rows.map((r) => ({ id: r.id, at: r.created_at.getTime(), title: r.title, views: r.view_count, creator: r.creator_name, url: r.url })),
    },
    irc: irc.rows,
    raids: raids.rows.map((r) => ({ at: r.at.getTime(), from: r.actor ?? "?", player: r.player, viewers: r.amount })),
    costream: co.rows.map((r) => ({ at: r.started_at.getTime(), end: r.ended_at?.getTime() ?? null, host: r.host_login, with: r.others })),
    feed: feed.rows.map((r) => ({ at: r.at.getTime(), message: r.message, victim: r.victim })),
    youtube: yt.rows.map((r) => ({ id: r.id, at: r.published_at.getTime(), title: r.title, format: r.format, seconds: r.duration_s, views: r.views == null ? null : Number(r.views), ca: r.ca, live: r.live, peak: r.peak })),
  };
}

export interface GuestCandidate {
  login: string;
  display: string;
  firstSeen: number;
  lastSeen: number;
  title: string;
  maxViewers: number;
  seen: number;
  /** Titel klingt nach einem anderen Server (Nachahmer, eigener Release, Abklatsch) */
  copycat: boolean;
}

const COPYCAT = /abklatsch|fail ?attack|grind ?attack|\brelease\b|nitrado|eigene[nr]? server|server ?release|giveaway/i;

/** Offene Vorschläge der stündlichen Suche (weder Gast noch verworfen), zuletzt gesehene zuerst */
export async function listCandidates(): Promise<GuestCandidate[]> {
  const file = await loadGuestFile();
  const skip = [...file.guests.map((g) => g.login), ...file.dismissed];
  const db = await getDb();
  const rows = (
    await db.query<{ login: string; display: string; first_seen: Date; last_seen: Date; title: string; max_viewers: number; seen: number }>(
      `SELECT login, display, first_seen, last_seen, title, max_viewers, seen FROM guest_candidates WHERE NOT (login = ANY($1)) ORDER BY last_seen DESC LIMIT 60`,
      [skip],
    )
  ).rows;
  return rows.map((r) => ({
    login: r.login,
    display: r.display,
    firstSeen: r.first_seen.getTime(),
    lastSeen: r.last_seen.getTime(),
    title: r.title,
    maxViewers: r.max_viewers,
    seen: r.seen,
    copycat: COPYCAT.test(r.title),
  }));
}
