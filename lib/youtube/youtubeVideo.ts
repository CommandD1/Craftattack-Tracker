import "server-only";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";
import type { Clip } from "../twitch/clips";
import { getClipsOfVods } from "../twitch/clips";
import type { TrackerEvent } from "../core/types";
import { getAudioUploads, type AudioHit } from "./youtubeAudio";

export interface VideoStream {
  id: string;
  /** Beginn (ms) und Länge (s) des Twitch-VODs */
  at: number;
  dur: number;
  gone: boolean;
  viewersAvg: number | null;
  viewersMax: number | null;
  /** Erkannte Stellen (Ton), leer bei Link, Datum und Länge */
  hits: AudioHit[];
}
export interface VideoMoment {
  id: string;
  type: TrackerEvent["type"];
  meta: TrackerEvent["meta"];
  /** Zeitpunkt auf dem Server (ms) */
  at: number;
  /** Stelle im Video (s) */
  t: number;
}
export interface VideoDetail {
  /** Wie die Streams gefunden wurden (lib/youtube/youtubeVods.ts) */
  how: string | null;
  days: { day: string; views: number; likes: number | null; comments: number | null }[];
  streams: VideoStream[];
  /** Nicht zugeordnet: die letzten Streams vor dem Upload, neuester zuerst */
  maybe: { id: string; at: number; dur: number }[];
  moments: VideoMoment[];
  clips: Clip[];
}

const swr = createSwrCache("youtube/youtubeVideo", { maxEntries: 60 });
/** So nah (s) muss ein Ereignis an einer erkannten Tonstelle liegen, wenn davor oder danach geschnitten ist */
const NEAR_S = 8;
/** Bei 94 % der am Ton erkannten Videos gehört einer der letzten fünf Streams vor dem Upload dazu (75 % der Aufzeichnungen, 8.12.2026) */
const MAYBE_N = 5;

/** Stelle im Video zu einer Stelle im Stream; null, wenn sie vielleicht herausgeschnitten ist */
export function placeInVideo(hits: AudioHit[], s: number): number | null {
  for (let i = 0; i < hits.length; i++) {
    const [a, b] = hits[i];
    if (s >= b - NEAR_S / 2 && s <= b + 10 + NEAR_S / 2) return a + s - b;
    const n = hits[i + 1];
    // Zwei Stellen im selben Abstand: dazwischen wurde nichts geschnitten
    if (n && s > b && s < n[1] && Math.abs(n[0] - a - (n[1] - b)) <= 2) return a + s - b;
  }
  return null;
}

/** Alles zu einem CraftAttack-Upload, was nicht schon in getYoutubePage() steht */
export function getVideoDetail(id: string): Promise<VideoDetail> {
  return swr(id, 10 * 60_000, async () => {
    const db = await getDb();
    const [video, days, audio] = await Promise.all([
      db.query<{ player: string; twitch_vods: string[] | null; vod_how: string | null; start: Date | null; secs: number | null }>(
        `SELECT player, twitch_vods, vod_how, coalesce(live_start, vod_start) AS start,
                coalesce(extract(epoch FROM live_end - live_start)::int, duration_s) AS secs FROM youtube_videos WHERE id = $1`,
        [id],
      ),
      db.query<{ day: string; views: string; likes: string | null; comments: string | null }>(`SELECT day::text, views, likes, comments FROM youtube_video_daily WHERE id = $1 ORDER BY day`, [id]),
      getAudioUploads(),
    ]);
    const v = video.rows[0];
    const vods = v?.twitch_vods ?? [];
    const heard = new Map(v?.vod_how === "ton" ? audio[id]?.vods.map((x) => [x.vod, x.hits]) : []);
    const streams = (
      await db.query<{ id: string; created_at: Date; duration_s: number; gone: boolean; avg: number | null; max: number | null }>(
        `SELECT t.id, t.created_at, t.duration_s, t.fetched_at < now() - interval '6 hours' AS gone, h.avg, h.max
           FROM twitch_vods t LEFT JOIN LATERAL (
             SELECT round(avg(viewers))::int AS avg, max(viewers) AS max FROM player_history
              WHERE player = t.player AND at BETWEEN t.created_at AND t.created_at + make_interval(secs => t.duration_s) AND viewers IS NOT NULL) h ON true
          WHERE t.id = ANY($1) ORDER BY t.created_at`,
        [vods],
      )
    ).rows.map((r) => ({ id: r.id, at: r.created_at.getTime(), dur: r.duration_s, gone: r.gone, viewersAvg: r.avg, viewersMax: r.max, hits: heard.get(r.id) ?? [] }));

    const maybe = streams.length
      ? []
      : (
          await db.query<{ id: string; created_at: Date; duration_s: number }>(
            `SELECT t.id, t.created_at, t.duration_s FROM twitch_vods t JOIN youtube_videos v ON v.player = t.player
              WHERE v.id = $1 AND v.format IN ('video', 'vod') AND t.duration_s >= 600 AND t.fetched_at >= now() - interval '6 hours'
                AND t.created_at BETWEEN v.published_at - interval '21 days' AND v.published_at ORDER BY t.created_at DESC LIMIT $2`,
            [id, MAYBE_N],
          )
        ).rows.map((r) => ({ id: r.id, at: r.created_at.getTime(), dur: r.duration_s }));

    // Zeitabschnitte auf dem Server, die im Video vorkommen können, und die Umrechnung in die Stelle im Video
    const spans: { from: number; to: number; place: (ms: number) => number | null }[] = [];
    if (v?.start && v.secs) {
      const start = v.start.getTime();
      spans.push({ from: start, to: start + v.secs * 1000, place: (ms) => (ms - start) / 1000 });
    } else for (const s of streams) if (s.hits.length) spans.push({ from: s.at, to: s.at + s.dur * 1000, place: (ms) => placeInVideo(s.hits, (ms - s.at) / 1000) });
    const moments: VideoMoment[] = [];
    for (const s of spans) {
      const rows = (
        await db.query<{ id: string; type: TrackerEvent["type"]; meta: TrackerEvent["meta"]; at: Date }>(
          // Bei Toden ist feedAt genauer als der Zeitpunkt, an dem der Zähler stieg
          `SELECT * FROM (SELECT id, type, meta, coalesce((meta->>'feedAt')::timestamptz, at) AS at FROM events
             WHERE player = $1 AND type IN ('death', 'achievement', 'first_join', 'raid') AND at BETWEEN $2::timestamptz - interval '10 minutes' AND $3::timestamptz + interval '10 minutes') e
            WHERE at BETWEEN $2 AND $3 ORDER BY at`,
          [v.player, new Date(s.from), new Date(s.to)],
        )
      ).rows;
      for (const r of rows) {
        const t = s.place(r.at.getTime());
        if (t !== null && t >= 0) moments.push({ ...r, at: r.at.getTime(), t });
      }
    }
    return {
      how: v?.vod_how ?? null,
      days: days.rows.map((r) => ({ day: r.day, views: Number(r.views), likes: r.likes === null ? null : Number(r.likes), comments: r.comments === null ? null : Number(r.comments) })),
      streams,
      maybe,
      moments: moments.sort((a, b) => a.t - b.t),
      clips: vods.length ? await getClipsOfVods(vods, 8) : [],
    };
  });
}
