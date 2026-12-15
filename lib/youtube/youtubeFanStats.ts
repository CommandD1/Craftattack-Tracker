import "server-only";
import { getDb } from "@/lib/core/db";
import { createSwrCache } from "@/lib/core/swrCache";
import { loadShortClips } from "@/lib/preview/shortClips";

/**
 * Fan-Uploads zu CraftAttack 14 (Kanäle, die nicht den Teilnehmern gehören; lib/youtube/youtubeFans.ts), öffentlich nur
 * zusammengefasst: je Teilnehmer, je Tag und je Stream-Moment. Namen von Fan-Kanälen und Clip-Erstellern bleiben draußen.
 * Gezählt wird nur, was „Craft Attack“ im Titel trägt. Stream-Momente kommen aus der Zuordnung Short ↔ Twitch-Clip
 * (`short-clips.json` aus ~/craftattack-stats/scripts/youtube/match-shorts.mjs).
 */

export interface FanUpload {
  id: string;
  at: number;
  format: "video" | "short" | "livestream" | "vod";
  views: number;
  /** im Titel genannte Teilnehmer und der Streamer des zugeordneten Clips */
  players: string[];
  /** Twitch-Moment, aus dem der Short stammt (Index in `moments`) */
  moment: number | null;
  /** Stunden vom Clip bis zum Upload */
  lagH: number | null;
}

export interface FanMoment {
  player: string;
  /** Zeit des frühesten Clips (ms) */
  at: number;
  /** meistgesehener Clip des Moments */
  clip: { url: string; title: string };
}

export interface FanStats {
  uploads: FanUpload[];
  moments: FanMoment[];
  channels: number;
  /** Stand der Clip-Zuordnung */
  pairsMade: string | null;
}

const swr = createSwrCache("youtube/youtubeFanStats", { maxEntries: 1 });
/** Clips desselben Streamers so nah beieinander gehören zu einem Moment */
const MOMENT_GAP_MS = 3 * 60_000;

export function getFanStats(): Promise<FanStats> {
  return swr("fans", 6 * 3600_000, async () => {
    const db = await getDb();
    const r = await db.query<{ id: string; at: string; format: string; views: string | null; players: string[]; channel_id: string }>(
      `SELECT id, published_at::text AS at, format, views, players, channel_id FROM youtube_fan_videos WHERE ca_title`,
    );
    const uploads = new Map<string, FanUpload>(
      r.rows.map((x) => [x.id, { id: x.id, at: Date.parse(x.at), format: x.format as FanUpload["format"], views: Number(x.views ?? 0), players: [...x.players], moment: null, lagH: null }]),
    );
    const channels = new Set(r.rows.map((x) => x.channel_id)).size;

    // Short → Clip → Moment; die 8-MB-Datei nur hier lesen und gleich auf das Nötige verdichten
    const sc = await loadShortClips();
    const moments: FanMoment[] = [];
    if (sc) {
      const clips = new Map<string, { player: string; at: number; url: string; title: string; views: number }>();
      const shortClips = new Map<string, string[]>();
      for (const p of sc.pairs) {
        if (!p.c || !uploads.has(p.short)) continue;
        clips.set(p.c.id, { player: p.c.player, at: Date.parse(p.c.at), url: p.c.url, title: p.c.title, views: p.c.views });
        shortClips.set(p.short, [...(shortClips.get(p.short) ?? []), p.c.id]);
      }
      // Clips je Streamer zeitlich zu Momenten zusammenfassen
      const momentOf = new Map<string, number>();
      const byPlayer = new Map<string, string[]>();
      for (const [id, c] of clips) byPlayer.set(c.player, [...(byPlayer.get(c.player) ?? []), id]);
      for (const ids of byPlayer.values()) {
        ids.sort((a, b) => clips.get(a)!.at - clips.get(b)!.at);
        let last = -Infinity;
        let best = { views: -1 };
        for (const id of ids) {
          const c = clips.get(id)!;
          if (c.at - last > MOMENT_GAP_MS) {
            moments.push({ player: c.player, at: c.at, clip: { url: c.url, title: c.title } });
            best = { views: -1 };
          }
          const m = moments.length - 1;
          if (c.views > best.views) {
            moments[m].clip = { url: c.url, title: c.title };
            best = { views: c.views };
          }
          momentOf.set(id, m);
          last = c.at;
        }
      }
      for (const [short, ids] of shortClips) {
        const u = uploads.get(short)!;
        // mehrere Clips desselben Moments sind üblich; den häufigsten Moment nehmen
        const count = new Map<number, number>();
        for (const id of ids) count.set(momentOf.get(id)!, (count.get(momentOf.get(id)!) ?? 0) + 1);
        const m = [...count].sort((a, b) => b[1] - a[1])[0][0];
        u.moment = m;
        const first = Math.min(...ids.filter((id) => momentOf.get(id) === m).map((id) => clips.get(id)!.at));
        u.lagH = u.at > first ? (u.at - first) / 3600_000 : null;
        if (!u.players.includes(moments[m].player)) u.players.push(moments[m].player);
      }
    }
    return { uploads: [...uploads.values()].sort((a, b) => a.at - b.at), moments, channels, pairsMade: sc?.made ?? null };
  });
}
