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

/** Spitznamen, die sich nicht aus ID/Name/Login ableiten lassen (Fan-Titel, Stand 3.12.2026) */
const NICKNAMES: Record<string, string> = {
  rewi: "rewinside",
  spark: "sparkofphoenixtv",
  marcant: "vollmarcant",
  rose: "rosemondy",
  gtime: "gamerstime",
  monte: "montanablack88",
  spacex: "spacemitx",
  kroko: "krokoboss",
  noreax: "nooreax",
  esxl: "exsl95",
  elina: "awesomeelina",
};

/** Kurzformen eines Namens: Zahlen und tv/yt/lp/hd/live am Ende weg, x/yt/lets/its/not am Anfang weg (exsl95 → exsl,
 *  xrohat → rohat, letshugo → hugo, tridanyt → tridan) */
export function shortForms(w: string): string[] {
  const out = new Set<string>();
  let cur = [w.toLowerCase()];
  for (let pass = 0; pass < 3; pass++) {
    const next: string[] = [];
    for (const v of cur) {
      for (const t of [v.replace(/[_-]?\d+$/, ""), v.replace(/[_-]?(tv|yt|lp|hd|live)$/, ""), v.replace(/^(x|yt|lets|its|not)(?=[a-z]{4})/, "")]) {
        if (t !== v && t.length >= 4 && !out.has(t)) { out.add(t); next.push(t); }
      }
    }
    cur = next;
  }
  return [...out];
}

/**
 * Sucht Teilnehmer in Titeln (ohne den Kanalinhaber): Spieler-ID, Name oder Twitch-Login, ab 4 Zeichen, als ganzes
 * Wort, auch mit @ davor; dazu Kurzformen (shortForms) und NICKNAMES, sofern eindeutig (passt eine Kurzform auf zwei
 * Spieler, fällt sie weg). `people` = [Spieler-ID, Name, Twitch-Login]; gibt eine Funktion (Titel, Inhaber) → IDs.
 */
export function nameMatcher(people: [string, string, string | null][]): (title: string, owner: string) => string[] {
  const words = new Map<string, string>();
  for (const [id, name, login] of people) for (const w of [id, name, login]) if (w && w.length >= 4) words.set(w.toLowerCase(), id);
  const short = new Map<string, string | null>(); // null = mehrdeutig
  const ids = new Set(people.map(([id]) => id));
  for (const [id, name, login] of people)
    for (const w of [id, name, login]) for (const f of w ? shortForms(w) : []) short.set(f, short.has(f) && short.get(f) !== id ? null : id);
  for (const [nick, id] of Object.entries(NICKNAMES)) if (ids.has(id)) short.set(nick, short.has(nick) && short.get(nick) !== id ? null : id);
  for (const [f, id] of short) if (id && !words.has(f)) words.set(f, id);
  if (!words.size) return () => [];
  const alt = [...words.keys()].sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])@?(${alt})(?![\\p{L}\\p{N}_])`, "giu");
  return (title, owner) => {
    const hit = new Set<string>();
    for (const m of title.matchAll(re)) {
      const id = words.get(m[1].toLowerCase());
      if (id && id !== owner) hit.add(id);
    }
    return [...hit];
  };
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
  const match = nameMatcher(people.rows.map((p) => [p.id, p.name, p.twitch_login]));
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
