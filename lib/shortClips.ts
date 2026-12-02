import "server-only";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Sichere Paare Twitch-Clip → Fan-Upload auf YouTube aus ~/craftattack-stats/scripts/youtube/match-shorts.mjs
 * (FACE_REVIEW_DIR/short-clips.json): Clip-Link in der Beschreibung oder Bildabgleich mit klarem Abstand. Dazu je
 * Fan-Kanal das eigene Twitch-Konto (Name wie der Kanal) und die Ersteller der verlinkten Clips.
 * Nur für /vorschau/<key>/short-clips; je Aufruf gelesen (kleine Datei).
 */
const DIR = process.env.FACE_REVIEW_DIR ?? join(homedir(), "craftattack-stats", "review");

export interface ShortClipPair {
  short: string;
  clip: string;
  method: "link" | "bild";
  score: number | null;
  second: number | null;
  s: { id: string; title: string; channel: string; ch: string; at: string; format: string; views: number };
  c: { id: string; player: string; title: string; views: number; at: string; creator: string | null; url: string; thumb: boolean } | null;
}
export interface ShortClipAccount {
  channel: string;
  title: string;
  handle: string | null;
  uploads: number;
  own: { name: string; clips: number; sim: number } | null;
  linked: [string, number][];
}
export interface ShortClips {
  made: string;
  tested: number;
  uploads: number;
  pairs: ShortClipPair[];
  accounts: ShortClipAccount[];
}

export async function loadShortClips(): Promise<ShortClips | null> {
  try {
    return JSON.parse(await readFile(join(DIR, "short-clips.json"), "utf8")) as ShortClips;
  } catch {
    return null;
  }
}
