import "server-only";
import { getDb } from "./db";

/**
 * YouTube-Zahlen auf Tagesstand: einmal täglich (ab 4 Uhr Berlin) alle Fan-Uploads auffrischen (Data API `videos`,
 * part=statistics, 1 Einheit je 50 Videos; die eigenen Uploads frischt lib/youtube.ts alle 6 Std auf) und für jedes
 * Video der Teilnehmer, der Fans und der Gäste den Stand des Tages speichern (youtube_video_daily). Aus den
 * Unterschieden von Tag zu Tag ergeben sich die Aufrufe je Tag, z. B. für die Einnahmen-Schätzung mit Saison.
 */
const KEY = process.env.YOUTUBE_API_KEY ?? "";
const CHECK_MS = 30 * 60_000;
const MAX_UNITS = 400;

const berlinDay = (d = new Date()) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(d);
const berlinHour = (d = new Date()) => Number(new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", hour12: false }).format(d));

async function refreshFanStats(): Promise<{ videos: number; units: number }> {
  const db = await getDb();
  const ids = (await db.query<{ id: string }>(`SELECT id FROM youtube_fan_videos ORDER BY fetched_at`)).rows.map((r) => r.id);
  let units = 0;
  let videos = 0;
  for (let i = 0; i < ids.length && units < MAX_UNITS; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?${new URLSearchParams({ part: "statistics", id: chunk.join(","), maxResults: "50", key: KEY })}`, {
      signal: AbortSignal.timeout(30_000),
    });
    units++;
    if (!r.ok) throw new Error(`videos HTTP ${r.status}`);
    const j = (await r.json()) as { items?: { id: string; statistics: { viewCount?: string; likeCount?: string; commentCount?: string } }[] };
    for (const it of j.items ?? []) {
      await db.query(`UPDATE youtube_fan_videos SET views = $2, likes = $3, comments = $4, fetched_at = now() WHERE id = $1`, [
        it.id,
        Number(it.statistics.viewCount ?? 0),
        it.statistics.likeCount != null ? Number(it.statistics.likeCount) : null,
        it.statistics.commentCount != null ? Number(it.statistics.commentCount) : null,
      ]);
      videos++;
    }
  }
  return { videos, units };
}

async function snapshot(day: string): Promise<number> {
  const db = await getDb();
  await db.query(
    `INSERT INTO youtube_video_daily (day, id, kind, views, likes, comments)
       SELECT $1::date, id, 'own', views, likes, comments FROM youtube_videos
       UNION ALL SELECT $1::date, id, 'fan', views, likes, comments FROM youtube_fan_videos
       UNION ALL SELECT $1::date, id, 'gast', views, likes, comments FROM guest_yt_videos
     ON CONFLICT (day, id) DO UPDATE SET views = EXCLUDED.views, likes = EXCLUDED.likes, comments = EXCLUDED.comments`,
    [day],
  );
  return (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM youtube_video_daily WHERE day = $1::date`, [day])).rows[0]?.n ?? 0;
}

export function startYoutubeDaily() {
  if (!KEY) return;
  const gl = globalThis as typeof globalThis & { __acYoutubeDaily?: boolean };
  if (gl.__acYoutubeDaily) return;
  gl.__acYoutubeDaily = true;
  let running = false;
  const run = async () => {
    if (running || berlinHour() < 4) return;
    const day = berlinDay();
    const db = await getDb();
    const done = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM youtube_video_daily WHERE day = $1::date AND kind = 'fan'`, [day])).rows[0]?.n ?? 0;
    if (done > 0) return;
    running = true;
    try {
      const f = await refreshFanStats();
      const n = await snapshot(day);
      console.log(`[youtube-tag] ${day}: ${f.videos} Fan-Uploads aufgefrischt (${f.units} Einheiten), ${n} Tagesstände gespeichert`);
    } catch (e) {
      console.warn("[youtube-tag]", e instanceof Error ? e.message : e);
    } finally {
      running = false;
    }
  };
  setTimeout(() => void run(), 6 * 60_000).unref();
  setInterval(() => void run(), CHECK_MS).unref();
}
