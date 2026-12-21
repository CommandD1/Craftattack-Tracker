import "server-only";
import { getDb } from "@/lib/core/db";
import { createSwrCache } from "@/lib/core/swrCache";
import type { YtVideo } from "@/lib/youtube/youtubePage";

/**
 * Likes und Kommentare (Seite /youtube/reaktionen). Was nur aus den Uploads selbst folgt (Raten je Creator, Größe,
 * Beliebteste), rechnet reactionsOf() aus der Upload-Liste; aus der Datenbank kommen der Verlauf nach dem Upload
 * (youtube_video_daily, seit 6.12.2026) und die Summen der Fan-Uploads (nur Summen, keine einzelnen Fan-Kanäle).
 */

export const CURVE_DAYS = 7;
/** Ab so vielen Aufrufen zählt ein Upload in Ranglisten nach Rate (kleine Uploads schwanken stark) */
export const MIN_VIEWS_RATE = 5_000;
/** Ab so vielen Uploads steht ein Creator in der Tabelle */
export const MIN_UPLOADS_CREATOR = 3;

export interface ReactionCurve {
  /** Uploads mit vollständigem Verlauf über CURVE_DAYS Tage */
  n: number;
  /** Anteil am Stand nach CURVE_DAYS Tagen, je Tag (Index 0 = Ende des Upload-Tags, Index CURVE_DAYS − 1 = 100 %) */
  views: number[];
  likes: number[];
  comments: number[];
}

export interface ReactionDb {
  curve: ReactionCurve;
  fans: { uploads: number; views: number; likes: number; comments: number };
}

const swr = createSwrCache("youtube/youtubeReactions", { maxEntries: 1 });

export function getReactionDb(): Promise<ReactionDb> {
  return swr("reaktionen", 3 * 3600_000, async () => {
    const db = await getDb();
    // Verlauf: eigene CraftAttack-Uploads, die nach Beginn der Tagesstände erschienen sind. Der Stand eines Tages wird kurz
    // nach Mitternacht gespeichert: Alter 1 = Ende des Upload-Tags, Alter CURVE_DAYS = nach CURVE_DAYS Tagen
    const r = await db.query<{ id: string; age: number; views: string | null; likes: string | null; comments: string | null }>(
      `SELECT d.id, (d.day - (v.published_at AT TIME ZONE 'Europe/Berlin')::date) AS age, d.views, d.likes, d.comments
         FROM youtube_video_daily d JOIN youtube_videos v ON v.id = d.id
        WHERE d.kind = 'own' AND v.ca14
          AND (v.published_at AT TIME ZONE 'Europe/Berlin')::date >= (SELECT min(day) FROM youtube_video_daily)
          AND d.day - (v.published_at AT TIME ZONE 'Europe/Berlin')::date BETWEEN 1 AND $1::int`,
      [CURVE_DAYS],
    );
    const per = new Map<string, Map<number, [number, number, number]>>();
    for (const x of r.rows) {
      if (x.views === null || x.likes === null || x.comments === null) continue;
      const m = per.get(x.id) ?? new Map<number, [number, number, number]>();
      m.set(Number(x.age), [Number(x.views), Number(x.likes), Number(x.comments)]);
      per.set(x.id, m);
    }
    const sums = [0, 1, 2].map(() => Array<number>(CURVE_DAYS).fill(0));
    let n = 0;
    for (const m of per.values()) {
      // nur Uploads mit jedem Tag bis CURVE_DAYS, sonst verschiebt sich die Mischung je Tag
      if (!Array.from({ length: CURVE_DAYS }, (_, d) => m.has(d + 1)).every(Boolean)) continue;
      n++;
      for (let d = 0; d < CURVE_DAYS; d++) for (let k = 0; k < 3; k++) sums[k][d] += m.get(d + 1)![k];
    }
    const share = (a: number[]) => a.map((x) => (a[CURVE_DAYS - 1] ? x / a[CURVE_DAYS - 1] : 0));
    const f = (
      await db.query<{ uploads: string; views: string | null; likes: string | null; comments: string | null }>(
        `SELECT count(*) AS uploads, sum(views) FILTER (WHERE likes IS NOT NULL AND comments IS NOT NULL) AS views,
                sum(likes) FILTER (WHERE comments IS NOT NULL) AS likes, sum(comments) FILTER (WHERE likes IS NOT NULL) AS comments
           FROM youtube_fan_videos WHERE ca_title`,
      )
    ).rows[0];
    return {
      curve: { n, views: share(sums[0]), likes: share(sums[1]), comments: share(sums[2]) },
      fans: { uploads: Number(f?.uploads ?? 0), views: Number(f?.views ?? 0), likes: Number(f?.likes ?? 0), comments: Number(f?.comments ?? 0) },
    };
  });
}

const perMille = (part: number, views: number) => (views ? (part / views) * 1000 : null);

/** Summen und Raten einer Menge Uploads (nur Uploads mit Likes und Kommentaren, sonst stimmen die Raten nicht) */
export function rates(vs: YtVideo[]) {
  const ok = vs.filter((v) => v.likes !== null && v.comments !== null);
  const views = ok.reduce((s, v) => s + v.views, 0);
  const likes = ok.reduce((s, v) => s + (v.likes ?? 0), 0);
  const comments = ok.reduce((s, v) => s + (v.comments ?? 0), 0);
  return { n: ok.length, views, likes, comments, likesPm: perMille(likes, views), commentsPm: perMille(comments, views), commentsPerLike: likes ? (comments / likes) * 100 : null };
}

const SIZES = [
  { max: 10_000, label: "unter 10.000" },
  { max: 100_000, label: "10.000–100.000" },
  { max: 1_000_000, label: "100.000–1 Mio." },
  { max: Infinity, label: "über 1 Mio." },
];

/** Alles, was aus der Upload-Liste folgt */
export function reactionsOf(videos: YtVideo[]) {
  const all = rates(videos);
  const byPlayer = new Map<string, YtVideo[]>();
  for (const v of videos) byPlayer.set(v.player, [...(byPlayer.get(v.player) ?? []), v]);
  const creators = [...byPlayer]
    .map(([player, vs]) => ({ player, ...rates(vs) }))
    .filter((c) => c.n >= MIN_UPLOADS_CREATOR && c.likesPm !== null)
    .sort((a, b) => (b.likesPm ?? 0) - (a.likesPm ?? 0));
  let lo = 0;
  const sizes = SIZES.map((s) => {
    const r = rates(videos.filter((v) => v.views >= lo && v.views < s.max));
    lo = s.max;
    return { label: s.label, ...r };
  }).filter((s) => s.n > 0);
  const big = videos.filter((v) => v.likes !== null && v.views >= MIN_VIEWS_RATE);
  const liked = big
    .map((v) => ({ v, rate: ((v.likes ?? 0) / v.views) * 1000 }))
    .sort((a, b) => b.rate - a.rate)
    .slice(0, 10);
  const mostLikes = [...videos].filter((v) => v.likes !== null).sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0)).slice(0, 10);
  const mostComments = [...videos].filter((v) => v.comments !== null).sort((a, b) => (b.comments ?? 0) - (a.comments ?? 0)).slice(0, 10);
  return { all, creators, sizes, liked, mostLikes, mostComments };
}
