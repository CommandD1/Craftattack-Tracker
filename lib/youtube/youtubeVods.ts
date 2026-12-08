import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getDb } from "../core/db";
import { REVIEW_DIR } from "../core/reviewDir";
import { isoDayFmt } from "../ui/dateFormats";

/**
 * Stream-Aufzeichnungen auf YouTube (format 'vod') von normalen Videos trennen und den Twitch-VODs zuordnen.
 *
 * Aufzeichnung = mindestens 30 Minuten und: Datum oder Twitch-Link des Streams in Titel/Beschreibung („Stream vom
 * 16.10.26“), „VOD“/„Uncut“ im Titel, ein Archivkanal (Name mit Uncut, VOD, Archiv, Live; ab 1 Stunde), oder
 * über 3 Stunden lang.
 *
 * Zuordnung (`twitch_vods`, `vod_how`), das Sicherste zuerst:
 * - live: YouTube-Livestream lief gleichzeitig
 * - laenge: auf LEN_TOL_S genau so lang wie genau ein Twitch-VOD der letzten 45 Tage (ganzer Stream hochgeladen); nur
 *   bei Archivkanälen, „VOD“/„Uncut“ im Titel oder Stream-Datum, sonst trifft es bei vielen Videos zufällig
 * - teile: „Teil/Part 1…n“ ergeben zusammen genau ein Twitch-VOD (mit Stream-Datum darf die Summe mehr abweichen)
 * - link: Twitch-Link in der Beschreibung
 * - datum: alle Twitch-VODs, die an dem genannten Tag begannen
 * - ton: der Ton passt zu Stellen dieser Twitch-VODs (~/craftattack-stats, scripts/youtube/vod-fp.mjs schreibt
 *   REVIEW_DIR/youtube-vods.json); auch für geschnittene Videos, die dadurch Videos bleiben, und für mehrere Streams
 * Bei laenge und teile ist die Stelle im Stream bekannt (`vod_start` = echter Zeitpunkt von Sekunde 0). Ungefähr
 * gleiche Längen zählen nicht: im Test meist der falsche Stream.
 */
const MIN_S = 30 * 60;
const ARCHIVE_MIN_S = 3600;
const LONG_S = 3 * 3600;
const LEN_TOL_S = 3;
const PARTS_TOL_S = 5;
const PARTS_DAY_TOL_S = 90;
const WINDOW_MS = 45 * 86400_000;
/** Kürzere Twitch-VODs sind Abbrüche und zählen beim Datum nicht */
const MIN_TWITCH_S = 600;

const TITLE_VOD = /\bVODs?\b|\buncut\b|stream vom|\(livestream\)/i;
const ARCHIVE_CHANNEL = /uncut|vods?\b|archiv|full streams|live$/i;
const STREAM_DAY = /(?:stream(?:s|-?aufzeichnung)?|aufnahme)\s*(?:vom|war am)?\s*:?\s*(\d{1,2})\.\s?(\d{1,2})\.\s?((?:20)?\d\d)\b/i;
const TWITCH_LINK = /twitch\.tv\/videos\/(\d{6,})/i;
const PART = /\(?\b(?:teil|part)\s*(\d{1,2})(?:\s*\/\s*(\d{1,2}))?\)?/i;

/** Hinweis auf den Stream aus Titel und Beschreibung: „link:<Twitch-VOD>“, „tag:JJJJ-MM-TT“ oder "" */
export function vodHint(title: string, description: string): string {
  // Nur ein Link zählt: mehrere sind Verweise, nicht die Quelle
  const links = new Set([...description.matchAll(new RegExp(TWITCH_LINK, "gi"))].map((m) => m[1]));
  if (links.size === 1) return `link:${[...links][0]}`;
  const m = STREAM_DAY.exec(title) ?? STREAM_DAY.exec(description);
  if (!m) return "";
  const day = `${m[3].length === 2 ? "20" : ""}${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return Number.isNaN(Date.parse(day)) ? "" : `tag:${day}`;
}

interface Row {
  id: string;
  player: string;
  channel_id: string;
  channel: string;
  published_at: Date;
  title: string;
  format: string;
  duration_s: number;
  live_start: Date | null;
  live_end: Date | null;
  vod_hint: string | null;
}
interface TwitchVod {
  id: string;
  player: string;
  start: number;
  dur: number;
}
interface Match {
  how: "live" | "laenge" | "teile" | "link" | "datum";
  vods: string[];
  /** echter Zeitpunkt von Sekunde 0 des Uploads */
  start?: number;
}

/** Aufgeteilte Uploads: Teile 1…n desselben Streams, die zusammen so lang sind wie genau ein Twitch-VOD */
function matchParts(rows: Row[], twitch: Map<string, TwitchVod[]>, out: Map<string, Match>) {
  const groups = Map.groupBy(
    rows.flatMap((r) => {
      const m = r.format === "livestream" || out.has(r.id) ? null : PART.exec(r.title);
      if (!m) return [];
      const stream = r.vod_hint?.startsWith("tag:") && m[2] ? `${r.vod_hint}/${m[2]}` : r.title.replace(PART, "").replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();
      return [{ r, n: Number(m[1]), of: Number(m[2] ?? 0), key: `${r.channel_id}|${stream}` }];
    }),
    (x) => x.key,
  );
  for (const g of groups.values()) {
    g.sort((a, b) => a.n - b.n);
    if (g.length < 2 || g.some((x, i) => x.n !== i + 1) || (g[0].of && g[0].of !== g.length)) continue;
    const total = g.reduce((s, x) => s + x.r.duration_s, 0);
    const first = Math.min(...g.map((x) => x.r.published_at.getTime()));
    const day = g[0].r.vod_hint?.startsWith("tag:") ? g[0].r.vod_hint.slice(4) : null;
    const fits = (twitch.get(g[0].r.player) ?? []).filter((t) => t.start < first && first - t.start < WINDOW_MS && (day ? isoDayFmt.format(t.start) === day && Math.abs(t.dur - total) <= PARTS_DAY_TOL_S : Math.abs(t.dur - total) <= PARTS_TOL_S));
    if (fits.length !== 1) continue;
    let at = fits[0].start;
    for (const x of g) {
      out.set(x.r.id, { how: "teile", vods: [fits[0].id], start: at });
      at += x.r.duration_s * 1000;
    }
  }
}

/** Zuordnung über den Ton: Upload → Twitch-VODs, das deutlichste zuerst; leer, wenn die Datei fehlt */
async function audioMatches(): Promise<Map<string, string[]>> {
  try {
    const { uploads } = JSON.parse(await readFile(join(REVIEW_DIR, "youtube-vods.json"), "utf8")) as { uploads: Record<string, { vods: { vod: string }[] }> };
    return new Map(Object.entries(uploads).map(([id, u]) => [id, u.vods.map((x) => x.vod)]));
  } catch {
    return new Map();
  }
}

/** Alle langen Uploads und die über den Ton zugeordneten einordnen; nach jedem Abgleich (lib/youtube/youtube.ts) */
export async function matchYoutubeVods(): Promise<{ vods: number; matched: number }> {
  const db = await getDb();
  const audio = await audioMatches();
  const rows = (
    await db.query<Row>(
      `SELECT v.id, v.player, v.channel_id, c.title AS channel, v.published_at, v.title, v.format, v.duration_s, v.live_start, v.live_end, v.vod_hint
         FROM youtube_videos v JOIN youtube_channels c ON c.id = v.channel_id
        WHERE v.format <> 'short' AND (v.duration_s >= $1 OR v.id = ANY($2) OR v.vod_how = 'ton')`,
      [MIN_S, [...audio.keys()]],
    )
  ).rows;
  const all = (await db.query<{ id: string; player: string; created_at: Date; duration_s: number }>(`SELECT id, player, created_at, duration_s FROM twitch_vods`)).rows.map((t) => ({ id: t.id, player: t.player, start: t.created_at.getTime(), dur: t.duration_s }));
  const twitch = Map.groupBy(all, (t) => t.player);
  const out = new Map<string, Match>();
  for (const r of rows) {
    const mine = twitch.get(r.player) ?? [];
    if (r.format === "livestream") {
      if (!r.live_start) continue;
      const a = r.live_start.getTime();
      const b = r.live_end?.getTime() ?? a + r.duration_s * 1000;
      const same = mine.filter((t) => Math.min(b, t.start + t.dur * 1000) - Math.max(a, t.start) > MIN_TWITCH_S * 1000);
      if (same.length) out.set(r.id, { how: "live", vods: same.map((t) => t.id) });
      continue;
    }
    if (r.duration_s < MIN_S) continue;
    if (!r.vod_hint && !TITLE_VOD.test(r.title) && !ARCHIVE_CHANNEL.test(r.channel)) continue;
    const at = r.published_at.getTime();
    const day = r.vod_hint?.startsWith("tag:") ? r.vod_hint.slice(4) : null;
    const fits = mine.filter((t) => (!day || isoDayFmt.format(t.start) === day) && t.start < at && at - t.start < WINDOW_MS && Math.abs(t.dur - r.duration_s) <= LEN_TOL_S);
    if (fits.length === 1) out.set(r.id, { how: "laenge", vods: [fits[0].id], start: fits[0].start });
  }
  matchParts(rows, twitch, out);
  for (const r of rows) {
    if (out.has(r.id) || r.format === "livestream" || !r.vod_hint || r.duration_s < MIN_S) continue;
    const [kind, value] = r.vod_hint.split(":");
    const vods = (twitch.get(r.player) ?? []).filter((t) => (kind === "link" ? t.id === value : t.dur >= MIN_TWITCH_S && isoDayFmt.format(t.start) === value));
    if (vods.length) out.set(r.id, { how: kind === "link" ? "link" : "datum", vods: vods.sort((a, b) => a.start - b.start).map((t) => t.id) });
  }
  let vods = 0;
  let matched = 0;
  const cols = { id: [] as string[], format: [] as string[], vods: [] as (string | null)[], how: [] as (string | null)[], start: [] as (Date | null)[] };
  for (const r of rows) {
    const m = out.get(r.id);
    const vod =
      r.format !== "livestream" &&
      r.duration_s >= MIN_S &&
      (Boolean(m || r.vod_hint?.startsWith("tag:")) || TITLE_VOD.test(r.title) || r.duration_s >= LONG_S || (r.duration_s >= ARCHIVE_MIN_S && ARCHIVE_CHANNEL.test(r.channel)));
    // Der Ton ist genauer als das Datum (an einem Tag können mehrere Streams liegen)
    const heard = r.format !== "livestream" && (!m || m.how === "datum") ? audio.get(r.id) : undefined;
    if (vod) vods++;
    if (m || heard) matched++;
    cols.id.push(r.id);
    cols.format.push(r.format === "livestream" ? "livestream" : vod ? "vod" : "video");
    cols.vods.push((heard ?? m?.vods)?.join(",") ?? null);
    cols.how.push(heard ? "ton" : (m?.how ?? null));
    cols.start.push(m?.start ? new Date(m.start) : null);
  }
  await db.query(
    `UPDATE youtube_videos v SET format = x.format, twitch_vods = string_to_array(x.vods, ','), vod_how = x.how, vod_start = x.start
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::timestamptz[]) AS x(id, format, vods, how, start)
      WHERE v.id = x.id AND (v.format, v.twitch_vods, v.vod_how, v.vod_start) IS DISTINCT FROM (x.format, string_to_array(x.vods, ','), x.how, x.start)`,
    [cols.id, cols.format, cols.vods, cols.how, cols.start],
  );
  return { vods, matched };
}
