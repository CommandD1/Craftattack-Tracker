import "server-only";
import { getDb } from "../core/db";
import { vodLink } from "../twitch/twitch";
import { getAudioUploads, type AudioHit } from "../youtube/youtubeAudio";
import { youtubeMomentUrl } from "../youtube/youtubeLive";
import { placeInVideo } from "../youtube/youtubeVideo";
import { processShared } from "@/lib/core/processShared";

/**
 * Die beste noch vorhandene Aufzeichnung einer Stelle (Spieler + Zeitpunkt), das Sicherste zuerst:
 * 1. Twitch-VOD, solange Twitch es noch listet (der Tracker sieht vorhandene VODs mehrmals täglich; gelöscht nach 60 Tagen)
 * 2. YouTube-Livestream zur selben Zeit
 * 3. YouTube-Upload des VODs, sekundengenau: ganzer Stream bzw. Teile (`vod_start`) oder über den Ton (vod-fp, Treffer-Kette;
 *    nur, wo die Stelle sicher nicht herausgeschnitten ist)
 * 4. Clip des Spielers höchstens 5 Minuten daneben (der nächste, bei Gleichstand der meistgesehene)
 */
export type MomentKind = "twitch" | "yt-live" | "yt-vod" | "clip";
export interface Moment {
  href: string;
  kind: MomentKind;
  /** Für Tooltips: was geöffnet wird */
  label: string;
}

export const CLIP_WINDOW_MS = 5 * 60_000;
const TTL_MS = 5 * 60_000;

interface Vod {
  id: string;
  player: string;
  start: number;
  end: number;
  alive: boolean;
}
interface Span {
  id: string;
  start: number;
  end: number;
}
export interface ClipAt {
  url: string;
  start: number;
  end: number;
  title: string;
  views: number;
}
interface Index {
  vods: Map<string, Vod>;
  vodsOf: Map<string, Vod[]>;
  ytLive: Map<string, Span[]>;
  ytExact: Map<string, Span[]>;
  ytTon: Map<string, { id: string; hits: AudioHit[] }[]>;
}

const M = processShared("media/moments", () => ({
  cache: null as { at: number; p: Promise<Index> } | null,
}));

async function build(): Promise<Index> {
  const db = await getDb();
  const [vods, yt, audio] = await Promise.all([
    db.query<{ id: string; player: string; created_at: Date; duration_s: number; alive: boolean }>(
      `SELECT id, player, created_at, duration_s, fetched_at > now() - interval '30 hours' AS alive FROM twitch_vods`,
    ),
    db.query<{ id: string; player: string; format: string; start: Date | null; end: Date | null; duration_s: number | null; vod_how: string | null; twitch_vods: string[] | null }>(
      `SELECT id, player, format, coalesce(live_start, vod_start) AS start, live_end AS end, duration_s, vod_how, twitch_vods FROM youtube_videos
        WHERE (format = 'livestream' AND live_start IS NOT NULL) OR (format = 'vod' AND vod_start IS NOT NULL) OR vod_how = 'ton'`,
    ),
    getAudioUploads(),
  ]);
  const ix: Index = { vods: new Map(), vodsOf: new Map(), ytLive: new Map(), ytExact: new Map(), ytTon: new Map() };
  const push = <T>(m: Map<string, T[]>, k: string, v: T) => (m.get(k) ?? m.set(k, []).get(k)!).push(v);
  for (const r of vods.rows) {
    const v = { id: r.id, player: r.player, start: r.created_at.getTime(), end: r.created_at.getTime() + r.duration_s * 1000, alive: r.alive };
    ix.vods.set(v.id, v);
    push(ix.vodsOf, v.player, v);
  }
  for (const r of yt.rows) {
    if (r.start && (r.format === "livestream" || r.format === "vod")) {
      const span = { id: r.id, start: r.start.getTime(), end: r.end?.getTime() ?? r.start.getTime() + (r.duration_s ?? 0) * 1000 };
      push(r.format === "livestream" ? ix.ytLive : ix.ytExact, r.player, span);
    } else if (r.vod_how === "ton") {
      for (const x of audio[r.id]?.vods ?? []) if (x.hits.length) push(ix.ytTon, x.vod, { id: r.id, hits: x.hits });
    }
  }
  return ix;
}

function index(): Promise<Index> {
  if (!M.cache || Date.now() - M.cache.at > TTL_MS) {
    const p = build();
    M.cache = { at: Date.now(), p };
    p.catch(() => (M.cache = null));
  }
  return M.cache.p;
}

const cover = (list: Span[] | undefined, at: number, tol = 60_000) => list?.find((x) => at >= x.start - tol && at <= x.end + tol);

/** Clips werden meist gleich, manchmal erst Tage später aus dem VOD erstellt */
const CLIP_LATE_MS = 4 * 86400_000;

/**
 * Clips des Spielers, deren Stelle [a, b] berührt, nach Zeit. Nicht im Index (über 170.000 Clips sprengen den Speicher
 * der Website), sondern je Abfrage über (player, created_at).
 */
async function loadClips(ix: Index, player: string, a: number, b: number): Promise<ClipAt[]> {
  const rows = (
    await (await getDb()).query<{ url: string; created_at: Date; vod_id: string | null; vod_offset: number | null; duration: number | null; title: string; view_count: number }>(
      `SELECT url, created_at, vod_id, vod_offset, duration, title, view_count FROM twitch_clips
        WHERE player = $1 AND created_at BETWEEN $2 AND $3`,
      [player, new Date(a - 60_000), new Date(b + CLIP_LATE_MS)],
    )
  ).rows;
  const out: ClipAt[] = [];
  for (const r of rows) {
    const dur = (r.duration ?? 30) * 1000;
    const v = r.vod_id ? ix.vods.get(r.vod_id) : undefined;
    // vod_offset ist in der Praxis das ENDE des Clips (Audio-Abgleich 2.12.2026: der Ton liegt eine Cliplänge davor).
    // Ohne VOD-Bezug: ein Clip wird kurz nach dem Moment erstellt
    const start = (v && r.vod_offset !== null ? v.start + r.vod_offset * 1000 : r.created_at.getTime()) - dur;
    if (start + dur >= a && start <= b) out.push({ url: r.url, start, end: start + dur, title: r.title, views: r.view_count });
  }
  return out.sort((x, y) => x.start - y.start);
}

/** Clips des Spielers, deren Stelle [a, b] berührt, nach Zeit */
export async function clipsBetween(player: string, a: number, b: number): Promise<ClipAt[]> {
  return loadClips(await index(), player, a, b);
}

/** Alles außer Twitch für einen Spieler zu einem Zeitpunkt; `lead` = Sekunden Vorlauf, die schon im Zeitpunkt stecken */
async function fallback(ix: Index, player: string, at: number, lead: number): Promise<Moment | null> {
  const live = cover(ix.ytLive.get(player), at);
  if (live) return { href: youtubeMomentUrl(live.id, (at - live.start) / 1000, 0), kind: "yt-live", label: "YouTube-Livestream" };
  const exact = cover(ix.ytExact.get(player), at, 0);
  if (exact) return { href: youtubeMomentUrl(exact.id, (at - exact.start) / 1000, 0), kind: "yt-vod", label: "Stream-Aufzeichnung auf YouTube" };
  for (const v of ix.vodsOf.get(player) ?? []) {
    if (at < v.start || at > v.end) continue;
    // Die Stelle selbst (ohne Vorlauf) muss im Upload sein; geöffnet wird mit Vorlauf, soweit das Video ihn hat
    const s = (at - v.start) / 1000 + lead;
    for (const u of ix.ytTon.get(v.id) ?? []) {
      const y = placeInVideo(u.hits, s);
      if (y !== null) return { href: youtubeMomentUrl(u.id, y - lead, 0), kind: "yt-vod", label: "Stream-Aufzeichnung auf YouTube" };
    }
  }
  const t = at + lead * 1000;
  let best: ClipAt | null = null;
  let bestD = Infinity;
  for (const c of await loadClips(ix, player, t - CLIP_WINDOW_MS, t + CLIP_WINDOW_MS)) {
    const d = Math.max(0, c.start - t, t - c.end);
    if (d > CLIP_WINDOW_MS) continue;
    if (d < bestD || (d === bestD && best && c.views > best.views)) [best, bestD] = [c, d];
  }
  return best ? { href: best.url, kind: "clip", label: `Clip „${best.title}“` } : null;
}

/** Stelle in einem Twitch-VOD (Sekunde `t`, mit `lead` Sekunden Vorlauf darin); unbekanntes VOD: null */
export async function resolveVodMoment(vodId: string, t: number, lead = 0): Promise<Moment | null> {
  const ix = await index();
  const v = ix.vods.get(vodId);
  if (!v) return null;
  if (v.alive) return { href: vodLink(vodId, t), kind: "twitch", label: "Twitch-VOD" };
  return fallback(ix, v.player, v.start + t * 1000, lead);
}

/** Stelle eines Spielers zu einem Zeitpunkt */
export async function resolveMoment(player: string, at: number, lead = 0): Promise<Moment | null> {
  const ix = await index();
  const v = (ix.vodsOf.get(player) ?? []).find((x) => x.alive && at >= x.start && at <= x.end);
  if (v) return { href: vodLink(v.id, (at - v.start) / 1000), kind: "twitch", label: "Twitch-VOD" };
  return fallback(ix, player, at, lead);
}

/** VODs des Spielers (auch gelöschte), die [a, b] berühren */
export async function vodsOverlapping(player: string, a: number, b: number): Promise<Vod[]> {
  const ix = await index();
  return (ix.vodsOf.get(player) ?? []).filter((v) => v.start < b && v.end > a);
}
