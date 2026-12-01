/**
 * Gelesene Ingame-Namen je Spieler (FACE_REVIEW_DIR/chat-names.json aus ~/craftattack-stats/scripts/chat/
 * export-chat-names.mjs) für die versteckte Seite /vorschau/<key>/chat/namen. Korrekturen sind Namensregeln in
 * chat-labels.json (lib/chatReview.ts saveChatLabel), wirksam nach chat-review.mjs --apply.
 */
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const FILE = join(process.env.FACE_REVIEW_DIR ?? join(homedir(), "craftattack-stats", "review"), "chat-names.json");

export interface ReadName {
  /** gefalteter Name (OCR-Verwechslungen zusammengelegt) = Schlüssel der Namensregel */
  nk: string;
  n: number;
  /** häufigste Schreibweisen [gelesen, Anzahl] */
  raws: [string, number][];
  status: Record<string, number>;
  kinds: Record<string, number>;
  /** Ähnlichkeit zum Namen des Spielers (0–1) */
  sim: number;
  /** derselbe gelesene Name auch bei anderen Spielern [id, Anzahl] */
  also: [string, number][];
  rule: string | null;
}

export interface ChatNames {
  made: string;
  players: { id: string; name: string; mc: string | null; total: number; names: ReadName[] }[];
  mixedStats?: { events: number; mixed: number; lost: number };
  mixed?: { id: string; at: string; kind: string; player: string; text: string; reads: number; who: [string, number][] }[];
}

export async function loadChatNames(): Promise<ChatNames | null> {
  try {
    return JSON.parse(await readFile(FILE, "utf8")) as ChatNames;
  } catch {
    return null;
  }
}
