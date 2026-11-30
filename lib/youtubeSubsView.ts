import "server-only";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { getDb } from "./db";
import { createSwrCache } from "./swrCache";

/**
 * Abozuwachs für /youtube:
 * - rückwirkend von vidIQ (öffentliche Statistikseiten, einmal gesichert, scripts/youtube/vidiq-history.mjs und
 *   export-subs.mjs im Videoprojekt) → FACE_REVIEW_DIR/youtube-subs.json: je Kanal Monate [Monat, Abos am Ende, Zuwachs],
 *   Tage [Tag, Zuwachs] und Anfang/Ende der Tagestabelle (laufender Monat). Gerundet wie bei YouTube.
 * - laufend aus `youtube_channel_history` (lib/youtubeSubs.ts): offizielle Zahl und Mixerno-Schätzung, erster und
 *   letzter Messpunkt je Kanal.
 */
const DIR = process.env.FACE_REVIEW_DIR ?? join(homedir(), "craftattack-stats", "review");

export interface SubsChannel {
  months: [string, number, number][];
  days: [string, number][];
  span: [[string, number], [string, number]] | null;
}
export interface SubsMeasured {
  /** Erste und letzte Mixerno-Schätzung (Zeit ms, Abos) */
  estFirst: [number, number] | null;
  estLast: [number, number] | null;
}
export interface YoutubeSubsData {
  made: string | null;
  channels: Record<string, SubsChannel>;
  measured: Record<string, SubsMeasured>;
}

const swr = createSwrCache({ maxEntries: 2 });

export function getYoutubeSubs(): Promise<YoutubeSubsData> {
  return swr("subs", 15 * 60_000, async () => {
    let file: { made: string; channels: Record<string, SubsChannel> } | null = null;
    try {
      file = JSON.parse(await readFile(join(DIR, "youtube-subs.json"), "utf8"));
    } catch {
      file = null;
    }
    const db = await getDb();
    const r = await db.query<{ channel_id: string; f_at: Date | null; f: string | null; l_at: Date | null; l: string | null }>(
      `SELECT channel_id,
              (array_agg(at ORDER BY at) FILTER (WHERE est_subs IS NOT NULL))[1] AS f_at,
              (array_agg(est_subs ORDER BY at) FILTER (WHERE est_subs IS NOT NULL))[1] AS f,
              (array_agg(at ORDER BY at DESC) FILTER (WHERE est_subs IS NOT NULL))[1] AS l_at,
              (array_agg(est_subs ORDER BY at DESC) FILTER (WHERE est_subs IS NOT NULL))[1] AS l
         FROM youtube_channel_history GROUP BY channel_id`,
    ).catch(() => ({ rows: [] as { channel_id: string; f_at: Date | null; f: string | null; l_at: Date | null; l: string | null }[] }));
    const measured: Record<string, SubsMeasured> = {};
    for (const x of r.rows)
      measured[x.channel_id] = {
        estFirst: x.f_at && x.f !== null ? [x.f_at.getTime(), Number(x.f)] : null,
        estLast: x.l_at && x.l !== null ? [x.l_at.getTime(), Number(x.l)] : null,
      };
    return { made: file?.made ?? null, channels: file?.channels ?? {}, measured };
  });
}
