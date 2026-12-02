import "server-only";
import { readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { getDb } from "./db";

/**
 * Handprüfung der Fan-Kanäle (/vorschau/<key>/fan-pruefung): Kanäle mit CraftAttack-Uploads aus der YouTube-Suche
 * (lib/youtubeFans.ts) werden als Fan-Kanal, kein Fan-Kanal (News, Reupload, Zufallstreffer) oder Kanal eines
 * Teilnehmers (fehlt in lib/youtubeChannels.ts) markiert. Entscheidungen in FACE_REVIEW_DIR/youtube-fan-review.json.
 */
const DIR = process.env.FACE_REVIEW_DIR ?? join(homedir(), "craftattack-stats", "review");
export const FAN_REVIEW_FILE = join(DIR, "youtube-fan-review.json");

export type FanStatus = "fan" | "nein" | "spieler";
export interface FanReview {
  status: FanStatus;
  at: string;
}

export async function loadFanReview(): Promise<Record<string, FanReview>> {
  try {
    return JSON.parse(await readFile(FAN_REVIEW_FILE, "utf8")) as Record<string, FanReview>;
  } catch {
    return {};
  }
}

let chain: Promise<unknown> = Promise.resolve();
export function saveFanReview(id: string, status: FanStatus | null): Promise<void> {
  const run = chain.then(async () => {
    const all = await loadFanReview();
    if (status === null) delete all[id];
    else all[id] = { status, at: new Date().toISOString() };
    const tmp = `${FAN_REVIEW_FILE}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(all, null, 1));
    await rename(tmp, FAN_REVIEW_FILE);
  });
  chain = run.catch(() => {});
  return run;
}

export interface FanVideo {
  id: string;
  title: string;
  at: string;
  format: string;
  views: number;
}
export interface FanChannel {
  id: string;
  title: string;
  handle: string | null;
  subs: number | null;
  /** gefundene CraftAttack-Uploads */
  count: number;
  /** davon mit CraftAttack im Titel (der Rest nur in der Beschreibung) */
  inTitle: number;
  shorts: number;
  views: number;
  last: string;
  /** genannte Teilnehmer: [ID, Name, Uploads] */
  players: [string, string, number][];
  /** meistgesehene Uploads (höchstens 4) */
  top: FanVideo[];
  review: FanStatus | null;
}

export interface FanOverview {
  channels: FanChannel[];
  videos: number;
  searchedAt: string | null;
}

/** Alle Kanäle mit Treffern, meiste Aufrufe zuerst (kleine Tabellen, je Aufruf gelesen) */
export async function getFanOverview(): Promise<FanOverview> {
  const db = await getDb();
  const [reviews, ch, vids, people, meta] = await Promise.all([
    loadFanReview(),
    db.query<{ id: string; title: string; handle: string | null; subs: number | null }>(`SELECT id, title, handle, subs FROM youtube_fan_channels`),
    db.query<{ id: string; channel_id: string; title: string; published_at: Date; format: string; views: string; players: string[]; ca_title: boolean | null }>(
      `SELECT id, channel_id, title, published_at, format, views, players, ca_title FROM youtube_fan_videos ORDER BY views DESC`,
    ),
    db.query<{ id: string; name: string }>(`SELECT id, name FROM players`),
    db.query<{ youtube_fans_at: Date | null }>(`SELECT youtube_fans_at FROM tracker_meta WHERE id = 1`),
  ]);
  const nameOf = new Map(people.rows.map((p) => [p.id, p.name]));
  const by = new Map<string, FanChannel>();
  for (const c of ch.rows) by.set(c.id, { ...c, count: 0, inTitle: 0, shorts: 0, views: 0, last: "", players: [], top: [], review: reviews[c.id]?.status ?? null });
  const mentions = new Map<string, Map<string, number>>();
  for (const v of vids.rows) {
    const c = by.get(v.channel_id);
    if (!c) continue;
    const at = v.published_at.toISOString();
    c.count++;
    if (v.ca_title ?? /craft\s*-?\s*attack/i.test(v.title)) c.inTitle++;
    if (v.format === "short") c.shorts++;
    c.views += Number(v.views);
    if (at > c.last) c.last = at;
    if (c.top.length < 4) c.top.push({ id: v.id, title: v.title, at, format: v.format, views: Number(v.views) });
    const m = mentions.get(c.id) ?? mentions.set(c.id, new Map()).get(c.id)!;
    for (const p of v.players) m.set(p, (m.get(p) ?? 0) + 1);
  }
  for (const [id, m] of mentions)
    by.get(id)!.players = [...m].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([p, n]) => [p, nameOf.get(p) ?? p, n]);
  return {
    channels: [...by.values()].filter((c) => c.count > 0).sort((a, b) => b.views - a.views),
    videos: vids.rows.length,
    searchedAt: meta.rows[0]?.youtube_fans_at?.toISOString() ?? null,
  };
}
