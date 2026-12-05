import "server-only";
import { getDb } from "./db";
import type { Guest } from "./guestList";
import { classify, type ApiVideo } from "./youtube";

/**
 * YouTube der Gäste (Kanal-ID `youtube` in guests.json): alle 15 Min die letzten 50 Uploads (1 Einheit) und deren
 * Zahlen (1 Einheit) → guest_yt_videos. Läuft gerade ein Livestream, alle 2 Min dessen Zuschauer (1 Einheit) →
 * guest_yt_live. Bei 4 Gästen ≈ 800 Einheiten am Tag plus 30 je Live-Stunde.
 */
const KEY = process.env.YOUTUBE_API_KEY ?? "";
const SEASON_START = Date.parse(process.env.CA_SEASON_START ?? "2026-10-10T10:00:00Z");
const SYNC_MS = 15 * 60_000;
const LIVE_MS = 2 * 60_000;

type LiveVideo = ApiVideo & { liveStreamingDetails?: { actualStartTime?: string; actualEndTime?: string; concurrentViewers?: string } };

async function api<T>(endpoint: string, params: Record<string, string>): Promise<T> {
  const r = await fetch(`https://www.googleapis.com/youtube/v3/${endpoint}?${new URLSearchParams({ ...params, key: KEY })}`, { signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`${endpoint} HTTP ${r.status}`);
  return (await r.json()) as T;
}

/** login je laufendem Livestream (Video-ID) */
const live = new Map<string, string>();
let lastSync = 0;
let lastLive = 0;

async function saveVideos(login: string, items: LiveVideo[]) {
  const db = await getDb();
  for (const v of items) {
    const c = classify(v);
    const ls = v.liveStreamingDetails;
    await db.query(
      `INSERT INTO guest_yt_videos (id, login, channel_id, published_at, title, format, duration_s, views, likes, comments, live_start, live_end, fetched_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now())
       ON CONFLICT (id) DO UPDATE SET title = $5, format = $6, duration_s = $7, views = $8, likes = $9, comments = $10, live_start = $11, live_end = $12, fetched_at = now()`,
      [v.id, login, v.snippet.channelId, v.snippet.publishedAt, v.snippet.title, c.format, c.dur,
        v.statistics.viewCount != null ? Number(v.statistics.viewCount) : null,
        v.statistics.likeCount != null ? Number(v.statistics.likeCount) : null,
        v.statistics.commentCount != null ? Number(v.statistics.commentCount) : null,
        ls?.actualStartTime ?? null, ls?.actualEndTime ?? null],
    );
    if (ls?.actualStartTime && !ls.actualEndTime) {
      live.set(v.id, login);
      if (ls.concurrentViewers != null)
        await db.query(`INSERT INTO guest_yt_live (video_id, at, login, viewers) VALUES ($1, date_trunc('minute', now()), $2, $3) ON CONFLICT DO NOTHING`, [v.id, login, Number(ls.concurrentViewers)]);
    } else live.delete(v.id);
  }
}

const VIDEO_PARTS = "snippet,contentDetails,statistics,liveStreamingDetails,player";

/** Vom Takt in lib/guests.ts jede Minute aufgerufen; tut nur etwas, wenn fällig */
export async function syncGuestYoutube(guests: Guest[]) {
  if (!KEY) return;
  const now = Date.now();
  if (now - lastSync >= SYNC_MS) {
    lastSync = now;
    lastLive = now;
    for (const g of guests) {
      if (!g.youtube) continue;
      try {
        const pl = await api<{ items?: { contentDetails: { videoId: string; videoPublishedAt?: string } }[] }>("playlistItems", {
          part: "contentDetails", playlistId: `UU${g.youtube.slice(2)}`, maxResults: "50",
        });
        // laufende Livestreams haben noch kein videoPublishedAt
        const vids = (pl.items ?? []).filter((i) => !i.contentDetails.videoPublishedAt || Date.parse(i.contentDetails.videoPublishedAt) >= SEASON_START).map((i) => i.contentDetails.videoId);
        if (!vids.length) continue;
        const j = await api<{ items?: LiveVideo[] }>("videos", { part: VIDEO_PARTS, id: vids.join(","), maxResults: "50", maxHeight: "8192" });
        await saveVideos(g.login, j.items ?? []);
      } catch (e) {
        console.warn(`[gaeste] YouTube ${g.login}:`, e instanceof Error ? e.message : e);
      }
    }
    return;
  }
  if (live.size && now - lastLive >= LIVE_MS) {
    lastLive = now;
    const byLogin = new Map([...live]);
    try {
      const j = await api<{ items?: LiveVideo[] }>("videos", { part: VIDEO_PARTS, id: [...byLogin.keys()].join(","), maxHeight: "8192" });
      for (const v of j.items ?? []) await saveVideos(byLogin.get(v.id)!, [v]);
      for (const id of byLogin.keys()) if (!(j.items ?? []).some((v) => v.id === id)) live.delete(id); // gelöscht/privat
    } catch (e) {
      console.warn("[gaeste] YouTube live:", e instanceof Error ? e.message : e);
    }
  }
}
