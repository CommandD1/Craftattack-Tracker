import { SEASON_START } from "../core/season";
import "server-only";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";
import { getYoutubeInsights, type YoutubeInsights } from "./youtubeInsights";

/** Twitch-Stunden ab hier (vor Staffelbeginn aus twitch_vods_pre, soweit Twitch die VODs noch hatte) */
const TWITCH_FROM = "2026-09-01";

export type YtFormat = "video" | "vod" | "short" | "livestream";

export interface YtVideo {
  id: string;
  player: string;
  channel: string;
  /** Veröffentlichung (ms) */
  at: number;
  title: string;
  format: YtFormat;
  /** Länge in Sekunden */
  dur: number | null;
  views: number;
  likes: number | null;
  comments: number | null;
  /** Livestream: Dauer live in Sekunden */
  liveS: number | null;
  /** Derselbe Stream auf Twitch (lib/youtube/youtubeVods.ts), ältester zuerst */
  twitch: { id: string; at: number; gone: boolean }[];
}

export interface YtChannel {
  id: string;
  player: string;
  title: string;
  handle: string | null;
  subs: number | null;
}

export interface YoutubePageData {
  videos: YtVideo[];
  channels: YtChannel[];
  /** Alle Uploads seit Staffelbeginn je Spieler (auch ohne CraftAttack) */
  seasonUploads: Record<string, number>;
  /** Twitch-Stream-Sekunden je Spieler und Tag (Europe/Berlin, nach Start des VODs) */
  twitchDays: Record<string, Record<string, number>>;
  /** erster Tag mit Twitch-VOD (davor keine Daten: Twitch löscht VODs nach 7 bis 60 Tagen) */
  twitchFirst: string | null;
  insights: YoutubeInsights;
  made: number;
}

const swr = createSwrCache("youtube/youtubePage", { maxEntries: 2 });

export function getYoutubePage(): Promise<YoutubePageData> {
  return swr("page", 15 * 60_000, async () => {
    const db = await getDb();
    const [videos, channels, season, twitch, insights] = await Promise.all([
      db.query<{ id: string; player: string; channel_id: string; published_at: Date; title: string; format: YtFormat; duration_s: number | null; views: string; likes: number | null; comments: number | null; live_s: number | null; twitch: YtVideo["twitch"] | null }>(
        `SELECT id, player, channel_id, published_at, title, format, duration_s, views, likes, comments,
                CASE WHEN format = 'livestream' AND live_start IS NOT NULL
                     THEN extract(epoch FROM coalesce(live_end, live_start + make_interval(secs => coalesce(duration_s, 0))) - live_start)::int END AS live_s,
                (SELECT jsonb_agg(jsonb_build_object('id', t.id, 'at', extract(epoch FROM t.created_at) * 1000, 'gone', t.fetched_at < now() - interval '6 hours') ORDER BY t.created_at)
                   FROM twitch_vods t WHERE t.id = ANY(youtube_videos.twitch_vods)) AS twitch
           FROM youtube_videos WHERE ca14 ORDER BY published_at`,
      ),
      db.query<{ id: string; player: string; title: string; handle: string | null; subs: number | null }>(`SELECT id, player, title, handle, subs FROM youtube_channels`),
      db.query<{ player: string; n: string }>(`SELECT player, count(*) AS n FROM youtube_videos WHERE published_at >= $1 GROUP BY player`, [SEASON_START]),
      db.query<{ player: string; day: string; s: string }>(
        `SELECT player, to_char(created_at AT TIME ZONE 'Europe/Berlin', 'YYYY-MM-DD') AS day, sum(duration_s) AS s
           FROM (SELECT player, created_at, duration_s FROM twitch_vods UNION ALL SELECT player, created_at, duration_s FROM twitch_vods_pre) v
          WHERE created_at >= $1::date GROUP BY 1, 2`,
        [TWITCH_FROM],
      ),
      getYoutubeInsights(),
    ]);
    const twitchDays: YoutubePageData["twitchDays"] = {};
    let twitchFirst: string | null = null;
    for (const r of twitch.rows) {
      (twitchDays[r.player] ??= {})[r.day] = Number(r.s);
      if (!twitchFirst || r.day < twitchFirst) twitchFirst = r.day;
    }
    return {
      videos: videos.rows.map((r) => ({
        id: r.id,
        player: r.player,
        channel: r.channel_id,
        at: r.published_at.getTime(),
        title: r.title,
        format: r.format,
        dur: r.duration_s,
        views: Number(r.views),
        likes: r.likes,
        comments: r.comments,
        liveS: r.live_s,
        twitch: r.twitch ?? [],
      })),
      channels: channels.rows,
      seasonUploads: Object.fromEntries(season.rows.map((r) => [r.player, Number(r.n)])),
      twitchDays,
      twitchFirst,
      insights,
      made: Date.now(),
    };
  });
}
