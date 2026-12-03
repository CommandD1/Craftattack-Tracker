import "server-only";
import { getDb } from "./db";
import { CA, CA14_NAMED, classify, OLD_SEASON, YOUTUBE_ENABLED, type ApiVideo } from "./youtube";
import { nameMatcher } from "./playerNames";
import { loadPlayerNames, playerNamesMtime } from "./playerNamesStore";
import { CA_CANDIDATES_FROM } from "./youtubeCaReview";
import { YOUTUBE_CHANNELS } from "./youtubeChannels";

/**
 * Fan-Kanäle auf YouTube finden (Schritt 1): einmal am Tag sucht der Tracker über die offizielle YouTube-Suche
 * (search.list) nach CraftAttack-Uploads seit Staffelbeginn und speichert alle Treffer fremder Kanäle (nicht in
 * lib/youtubeChannels.ts) mit Aufrufen und genannten Teilnehmern. Ob ein Kanal ein Fan-Kanal ist, entscheidet die
 * Handprüfung auf /vorschau/<key>/fan-pruefung (lib/youtubeFanReview.ts).
 *
 * Kontingent: eine Suche kostet 100 Einheiten (von 10.000 am Tag, der Upload-Abgleich der Teilnehmer braucht ≈ 1.000).
 * Je Tag: jede allgemeine Suche neueste zuerst (1 Seite), die wichtigsten auch nach Aufrufen (2 Seiten), dazu einige
 * Teilnehmer reihum („<Name> craftattack“) – zusammen ≈ 22 Suchen = 2.200 Einheiten, plus 1 Einheit je 50 Videos/Kanäle.
 * Treffer zählen nur, wenn Titel oder Beschreibung CraftAttack nennen (ohne ältere Staffel im Titel); genannte Teilnehmer
 * kommen aus dem Titel (`players`), die der Beschreibung stehen getrennt (`desc_players`, oft eine Vorlage).
 */

const KEY = process.env.YOUTUBE_API_KEY ?? "";
const DAY_MS = 86400_000;
const MAX_UNITS = 3000;
/** allgemeine Suchen: [Begriff, auch nach Aufrufen] */
const QUERIES: [string, boolean][] = [
  ["craftattack", true],
  ["craft attack 14", true],
  ["craftattack clips", true],
  ["craftattack highlights", true],
  ["craftattack shorts", false],
  ["craftattack best of", false],
  ["craftattack funny moments", false],
  ["craftattack reaction", false],
];
/** Teilnehmer je Tag in der Namenssuche (reihum, ≈ 3 Wochen für alle) */
const PLAYERS_PER_DAY = 6;
/** Aufrufe gefundener Videos nachziehen, solange sie jünger sind */
const REFRESH_MS = 21 * DAY_MS;

let units = 0;
async function api<T>(endpoint: string, params: Record<string, string>, cost = 1): Promise<T> {
  if (units + cost > MAX_UNITS) throw new Error(`Kontingent für diesen Lauf (${MAX_UNITS}) erreicht`);
  units += cost;
  const r = await fetch(`https://www.googleapis.com/youtube/v3/${endpoint}?${new URLSearchParams({ ...params, key: KEY })}`, { signal: AbortSignal.timeout(30_000) });
  if (r.ok) return (await r.json()) as T;
  const j = (await r.json().catch(() => ({}))) as { error?: { errors?: { reason?: string }[] } };
  throw new Error(`${endpoint}: ${j.error?.errors?.[0]?.reason ?? r.status}`);
}

type SearchPage = { nextPageToken?: string; items: { id: { videoId?: string } }[] };

async function search(q: string, order: "date" | "viewCount", pages: number, hits: Map<string, string>) {
  let token: string | undefined;
  for (let p = 0; p < pages; p++) {
    const j = await api<SearchPage>(
      "search",
      { part: "id", q, type: "video", order, maxResults: "50", publishedAfter: CA_CANDIDATES_FROM, regionCode: "DE", relevanceLanguage: "de", ...(token ? { pageToken: token } : {}) },
      100,
    );
    for (const it of j.items) if (it.id.videoId && !hits.has(it.id.videoId)) hits.set(it.id.videoId, q);
    token = j.nextPageToken;
    if (!token) break;
  }
}

export async function syncYoutubeFans(): Promise<{ found: number; saved: number; channels: number; units: number }> {
  units = 0;
  const db = await getDb();
  const own = new Set(YOUTUBE_CHANNELS.map((c) => c.id));
  const people = (await db.query<{ id: string; name: string; twitch_login: string | null }>(`SELECT id, name, twitch_login FROM players WHERE tracked_seconds > 0 ORDER BY id`)).rows;
  const match = nameMatcher(people.map((p) => [p.id, p.name, p.twitch_login]), await loadPlayerNames());

  // 1. Suchen
  const hits = new Map<string, string>(); // Video → Suchbegriff
  for (const [q, byViews] of QUERIES) {
    await search(q, "date", 1, hits);
    if (byViews) await search(q, "viewCount", 2, hits);
  }
  const day = Math.floor(Date.now() / DAY_MS);
  for (let i = 0; i < PLAYERS_PER_DAY && people.length; i++) {
    const p = people[(day * PLAYERS_PER_DAY + i) % people.length];
    await search(`${p.name} craftattack`, "date", 1, hits);
  }

  // 2. Videodetails: neue Treffer und gespeicherte der letzten Wochen (Aufrufe), dazu einmalig die vor ca_title gespeicherten
  const known = (await db.query<{ id: string }>(`SELECT id FROM youtube_fan_videos WHERE published_at >= $1 OR ca_title IS NULL`, [new Date(Date.now() - REFRESH_MS)])).rows;
  const ids = [...new Set([...hits.keys(), ...known.map((r) => r.id)])];
  const channels = new Set<string>();
  let saved = 0;
  for (let i = 0; i < ids.length; i += 50) {
    const j = await api<{ items: (ApiVideo & { snippet: { channelTitle: string } })[] }>("videos", {
      part: "snippet,contentDetails,statistics,liveStreamingDetails,player",
      maxHeight: "8192",
      id: ids.slice(i, i + 50).join(","),
      maxResults: "50",
    });
    for (const v of j.items) {
      const { channelId, title, description, publishedAt } = v.snippet;
      if (own.has(channelId) || publishedAt < CA_CANDIDATES_FROM) continue;
      if (!(CA.test(title) || CA.test(description)) || (OLD_SEASON.test(title) && !CA14_NAMED.test(title))) continue;
      const c = classify(v);
      await db.query(
        `INSERT INTO youtube_fan_videos (id, channel_id, published_at, title, format, duration_s, views, likes, comments, players, found_by, ca_title, desc_players, fetched_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,now())
         ON CONFLICT (id) DO UPDATE SET title = $4, format = $5, duration_s = $6, views = $7, likes = $8, comments = $9, players = $10, ca_title = $12, desc_players = $13, fetched_at = now()`,
        [v.id, channelId, publishedAt, title, c.format, c.dur, Number(v.statistics.viewCount ?? 0),
          v.statistics.likeCount != null ? Number(v.statistics.likeCount) : null, v.statistics.commentCount != null ? Number(v.statistics.commentCount) : null,
          // Teilnehmer nur aus dem Titel: Beschreibungen tragen oft dieselbe Hashtag-Liste unter jedem Upload
          match(title, ""), hits.get(v.id) ?? "nachgezogen", CA.test(title), match(description, "")],
      );
      channels.add(channelId);
      saved++;
    }
  }

  // 3. Kanaldaten (Abos) der Kanäle mit Treffern
  const all = [...channels];
  for (let i = 0; i < all.length; i += 50) {
    const j = await api<{ items: { id: string; snippet: { title: string; customUrl?: string }; statistics: { subscriberCount?: string; viewCount?: string; videoCount?: string } }[] }>(
      "channels", { part: "snippet,statistics", id: all.slice(i, i + 50).join(","), maxResults: "50" },
    );
    for (const c of j.items)
      await db.query(
        `INSERT INTO youtube_fan_channels (id, title, handle, subs, views, videos, first_seen, fetched_at) VALUES ($1,$2,$3,$4,$5,$6,now(),now())
         ON CONFLICT (id) DO UPDATE SET title = $2, handle = $3, subs = $4, views = $5, videos = $6, fetched_at = now()`,
        [c.id, c.snippet.title, c.snippet.customUrl ?? null, c.statistics.subscriberCount ? Number(c.statistics.subscriberCount) : null,
          Number(c.statistics.viewCount ?? 0), Number(c.statistics.videoCount ?? 0)],
      );
  }
  // 4. Teilnehmer aller gespeicherten Titel neu bestimmen (Namenserkennung kann sich geändert haben)
  await refreshFanPlayers();
  await db.query(`UPDATE tracker_meta SET youtube_fans_at = now() WHERE id = 1`);
  return { found: hits.size, saved, channels: channels.size, units };
}

/**
 * Teilnehmer aller gespeicherten Fan-Titel neu bestimmen (ohne API-Kosten): nach jeder Fan-Suche und wenn sich
 * player-names.json ändert (Seite /vorschau/<key>/namen). Gibt die Zahl der geänderten Uploads zurück.
 */
export async function refreshFanPlayers(): Promise<number> {
  const db = await getDb();
  const people = (await db.query<{ id: string; name: string; twitch_login: string | null }>(`SELECT id, name, twitch_login FROM players WHERE tracked_seconds > 0`)).rows;
  const match = nameMatcher(people.map((p) => [p.id, p.name, p.twitch_login]), await loadPlayerNames());
  const stored = (await db.query<{ id: string; title: string; players: string[] }>(`SELECT id, title, players FROM youtube_fan_videos`)).rows;
  let changed = 0;
  for (const r of stored) {
    const now = match(r.title, "");
    if (now.length !== r.players.length || now.some((p) => !r.players.includes(p))) {
      await db.query(`UPDATE youtube_fan_videos SET players = $2 WHERE id = $1`, [r.id, now]);
      changed++;
    }
  }
  return changed;
}

/** Einmal am Tag (Zeitpunkt in tracker_meta, übersteht Neustarts); Prüfung stündlich */
export function startYoutubeFanSearch() {
  const gl = globalThis as typeof globalThis & { __acYoutubeFans?: boolean };
  if (gl.__acYoutubeFans || !YOUTUBE_ENABLED) return;
  gl.__acYoutubeFans = true;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const db = await getDb();
      const last = (await db.query<{ youtube_fans_at: Date | null }>(`SELECT youtube_fans_at FROM tracker_meta WHERE id = 1`)).rows[0]?.youtube_fans_at;
      if (last && Date.now() - last.getTime() < DAY_MS - 30 * 60_000) return;
      const t0 = Date.now();
      const r = await syncYoutubeFans();
      console.log(`[youtube-fans] ${r.found} Suchtreffer · ${r.saved} CraftAttack-Uploads fremder Kanäle · ${r.channels} Kanäle · ${r.units} API-Einheiten (${Math.round((Date.now() - t0) / 1000)} s)`);
    } catch (err) {
      console.warn("[youtube-fans] Suche fehlgeschlagen:", err instanceof Error ? err.message : err, `(${units} API-Einheiten)`);
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 20 * 60_000).unref();
  setInterval(tick, 3600_000).unref();

  // Namensliste geändert (Seite /vorschau/<key>/namen) → Teilnehmer der Fan-Titel innerhalb von 2 min neu setzen
  let namesAt = -1;
  setInterval(async () => {
    if (running) return;
    const m = await playerNamesMtime();
    if (m === namesAt) return;
    running = true;
    try {
      const n = await refreshFanPlayers();
      namesAt = m;
      if (n) console.log(`[youtube-fans] Namensliste geändert: ${n} Fan-Uploads mit neuen Teilnehmern`);
    } catch (err) {
      console.warn("[youtube-fans] Teilnehmer neu setzen fehlgeschlagen:", err instanceof Error ? err.message : err);
    } finally {
      running = false;
    }
  }, 2 * 60_000).unref();
}
