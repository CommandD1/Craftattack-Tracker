import "server-only";
import { getDb } from "../core/db";
import { YOUTUBE_CHANNELS } from "./youtubeChannels";

/**
 * Abo-Verlauf der YouTube-Kanäle (vorerst nur aufgezeichnet, noch nicht angezeigt) → Tabelle `youtube_channel_history`.
 *
 * - Stündlich die offiziellen Zahlen der YouTube Data API (Abos, Aufrufe, Videos). YouTube rundet Abos auf drei
 *   Stellen (2,38 Mio. ändert sich erst in 10.000er-Schritten), bei kleinen Kanälen ist das genau genug.
 *   Kosten: 1 Einheit je 50 Kanäle, also ~4 je Stunde.
 * - Alle 6 Stunden zusätzlich die Schätzung von Mixerno (mixerno.space, öffentliche Zähler-Schnittstelle): Abos auf
 *   die Person genau, aber hochgerechnet, keine offizielle Zahl → eigene Spalten `est_*`, immer als Schätzung zeigen.
 *   Langsam (eine Anfrage alle 3 s), bei Fehlern wird der Kanal ausgelassen.
 *
 * Rückwirkend gibt es nichts: Der Verlauf beginnt mit dem ersten Lauf (30.11.2026).
 */
const KEY = process.env.YOUTUBE_API_KEY ?? "";
const HOUR = 3600_000;
const EST_EVERY_MS = 6 * HOUR;
const EST_PAUSE_MS = 3000;
const UA = "actracker-youtube-subs/1.0";

async function officialCounts(): Promise<{ id: string; subs: number | null; views: number; videos: number }[]> {
  const out: { id: string; subs: number | null; views: number; videos: number }[] = [];
  for (let i = 0; i < YOUTUBE_CHANNELS.length; i += 50) {
    const ids = YOUTUBE_CHANNELS.slice(i, i + 50).map((c) => c.id);
    const r = await fetch(`https://www.googleapis.com/youtube/v3/channels?${new URLSearchParams({ part: "statistics", id: ids.join(","), maxResults: "50", key: KEY })}`, {
      signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) throw new Error(`channels: HTTP ${r.status}`);
    const j = (await r.json()) as { items?: { id: string; statistics: { subscriberCount?: string; hiddenSubscriberCount?: boolean; viewCount?: string; videoCount?: string } }[] };
    for (const c of j.items ?? [])
      out.push({
        id: c.id,
        subs: c.statistics.hiddenSubscriberCount || c.statistics.subscriberCount == null ? null : Number(c.statistics.subscriberCount),
        views: Number(c.statistics.viewCount ?? 0),
        videos: Number(c.statistics.videoCount ?? 0),
      });
  }
  return out;
}

async function mixerno(id: string): Promise<{ subs: number; views: number | null } | null> {
  try {
    const r = await fetch(`https://mixerno.space/api/youtube-channel-counter/user/${encodeURIComponent(id)}`, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { counts?: { value: string; count: number }[] };
    const get = (k: string) => j.counts?.find((c) => c.value === k)?.count;
    const subs = get("subscribers");
    return typeof subs === "number" && subs >= 0 ? { subs, views: typeof get("views") === "number" ? get("views")! : null } : null;
  } catch {
    return null;
  }
}

let lastEst = 0;

export async function recordYoutubeSubs(): Promise<{ official: number; estimated: number }> {
  const db = await getDb();
  const at = new Date();
  const official = await officialCounts();
  for (const c of official)
    await db.query(`INSERT INTO youtube_channel_history (channel_id, at, subs, views, videos) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`, [c.id, at, c.subs, c.views, c.videos]);
  let estimated = 0;
  if (Date.now() - lastEst >= EST_EVERY_MS - 5 * 60_000) {
    lastEst = Date.now();
    for (const ch of YOUTUBE_CHANNELS) {
      const m = await mixerno(ch.id);
      if (m) {
        await db.query(
          `INSERT INTO youtube_channel_history (channel_id, at, est_subs, est_views) VALUES ($1, $2, $3, $4)
           ON CONFLICT (channel_id, at) DO UPDATE SET est_subs = $3, est_views = $4`,
          [ch.id, new Date(), m.subs, m.views],
        );
        estimated++;
      }
      await new Promise((r) => setTimeout(r, EST_PAUSE_MS));
    }
  }
  return { official: official.length, estimated };
}

export function startYoutubeSubsTracking() {
  const gl = globalThis as typeof globalThis & { __acYoutubeSubs?: boolean };
  if (gl.__acYoutubeSubs || !KEY) return;
  gl.__acYoutubeSubs = true;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const r = await recordYoutubeSubs();
      console.log(`[youtube-abos] ${r.official} Kanäle offiziell${r.estimated ? ` · ${r.estimated} Schätzungen (Mixerno)` : ""}`);
    } catch (err) {
      console.warn("[youtube-abos] fehlgeschlagen:", err instanceof Error ? err.message : err);
    } finally {
      running = false;
    }
  };
  setTimeout(run, 6 * 60_000).unref();
  setInterval(run, HOUR).unref();
}
