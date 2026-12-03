/**
 * Handprüfung der CraftAttack-Erkennung auf YouTube: Uploads, deren Titel einen anderen Teilnehmer nennt, aber nicht
 * „Craft Attack“, sind Kandidaten („vielleicht CraftAttack“). Auf /vorschau/<key>/youtube werden sie bestätigt oder
 * verworfen; die Entscheidungen stehen in FACE_REVIEW_DIR/youtube-ca-review.json (schreibt die Website), der Tracker
 * liest die Datei (lib/youtube.ts, applyExtraCa) und setzt danach `ca14` samt Ereignissen.
 *
 * Warum nicht automatisch: Ein Teilnehmername im Titel traf in der Staffel 318 Uploads, vor der Staffel (Juli bis
 * Mitte September) aber auch 101 – rund jeder dritte Treffer wäre falsch (Clips, Mario Kart, GTA …). Stand 1.12.2026.
 */
import { readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { getDb } from "./db";
import { nameMatcher } from "./playerNames";
import { loadPlayerNames } from "./playerNamesStore";

const DIR = process.env.FACE_REVIEW_DIR ?? join(homedir(), "craftattack-stats", "review");
export const CA_REVIEW_FILE = join(DIR, "youtube-ca-review.json");
/** Staffelstart: Kandidaten und CraftAttack über die Beschreibung erst ab hier */
export const CA_CANDIDATES_FROM = "2026-10-10T00:00:00Z";

export interface CaReview {
  ca: boolean;
  at: string;
}

export async function loadCaReview(): Promise<Record<string, CaReview>> {
  try {
    return JSON.parse(await readFile(CA_REVIEW_FILE, "utf8")) as Record<string, CaReview>;
  } catch {
    return {};
  }
}

// Schreibvorgänge nacheinander (ein Prozess), Datei atomar ersetzen
let chain: Promise<unknown> = Promise.resolve();
export function saveCaReview(id: string, ca: boolean | null): Promise<Record<string, CaReview>> {
  const run = chain.then(async () => {
    const all = await loadCaReview();
    if (ca === null) delete all[id];
    else all[id] = { ca, at: new Date().toISOString() };
    const tmp = `${CA_REVIEW_FILE}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(all, null, 1));
    await rename(tmp, CA_REVIEW_FILE);
    return all;
  });
  chain = run.catch(() => {});
  return run;
}

export interface CaCandidate {
  id: string;
  player: string;
  playerName: string;
  channel: string;
  title: string;
  at: string;
  format: string;
  views: number;
  /** genannte Teilnehmer: [ID, Name] */
  names: [string, string][];
  review: boolean | null;
}

/**
 * Kandidaten für die Handprüfung: Uploads ab Staffelbeginn ohne CraftAttack-Erkennung, deren Titel einen anderen
 * Teilnehmer nennt; dazu alle schon geprüften (zum Rückgängigmachen). Neueste zuerst.
 */
export async function getCaCandidates(): Promise<CaCandidate[]> {
  const db = await getDb();
  const reviews = await loadCaReview();
  const [videos, people] = await Promise.all([
    db.query<{ id: string; player: string; title: string; published_at: Date; format: string; views: string; channel: string }>(
      `SELECT v.id, v.player, v.title, v.published_at, v.format, v.views, c.title AS channel
         FROM youtube_videos v JOIN youtube_channels c ON c.id = v.channel_id
        WHERE v.published_at >= $1 AND (NOT v.ca14 OR v.id = ANY($2))
        ORDER BY v.published_at DESC`,
      [CA_CANDIDATES_FROM, Object.keys(reviews)],
    ),
    db.query<{ id: string; name: string; twitch_login: string | null }>(`SELECT id, name, twitch_login FROM players WHERE tracked_seconds > 0`),
  ]);
  const nameOf = new Map(people.rows.map((p) => [p.id, p.name]));
  const match = nameMatcher(people.rows.map((p) => [p.id, p.name, p.twitch_login]), await loadPlayerNames());
  return videos.rows.flatMap((v) => {
    const names = match(v.title, v.player);
    const review = reviews[v.id]?.ca ?? null;
    if (!names.length && review === null) return [];
    return [
      {
        id: v.id,
        player: v.player,
        playerName: nameOf.get(v.player) ?? v.player,
        channel: v.channel,
        title: v.title,
        at: v.published_at.toISOString(),
        format: v.format,
        views: Number(v.views),
        names: names.map((id) => [id, nameOf.get(id) ?? id] as [string, string]),
        review,
      },
    ];
  });
}
