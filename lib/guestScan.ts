import "server-only";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Gäste aus dem VOD-Scan des Videoprojekts (scripts/chat/export-guests.mjs → guest-scan.json, stündlich): Skin,
 * Voicechat-Zeit (Kopf in der Gruppenliste eines Streams) und Ingame-Chat. Nur, was in Aufnahmen zu sehen war.
 */
const FILE = join(process.env.FACE_REVIEW_DIR ?? join(homedir(), "craftattack-stats", "review"), "guest-scan.json");

export interface GuestScan {
  mc: string;
  uuid: string | null;
  model: string | null;
  /** Kopf 8×8 als PNG (base64) */
  face: string | null;
  scan: { frames: number; playing: number; open: number };
  voice: {
    minutes: number;
    partners: [string, number][];
    sessions: { from: number; to: number; minutes: number; with: [string, number][]; vod: string; sec: number }[];
  };
  chat: { at: number; kind: string; text: string | null; n: number; vod: string; sec: number; victim?: string }[];
}

export async function loadGuestScan(login: string): Promise<(GuestScan & { made: string }) | null> {
  try {
    const j = JSON.parse(await readFile(FILE, "utf8")) as { made: string; guests: Record<string, GuestScan> };
    const g = Object.hasOwn(j.guests, login) ? j.guests[login] : null;
    return g ? { ...g, made: j.made } : null;
  } catch {
    return null;
  }
}
