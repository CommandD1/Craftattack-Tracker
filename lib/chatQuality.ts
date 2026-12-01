/**
 * Qualität des Ingame-Chat-Scans (VOD-Scan in ~/craftattack-stats): scripts/chat/chat-quality.mjs schreibt
 * FACE_REVIEW_DIR/chat-quality.json, die versteckte Seite /vorschau/<key>/chat/qualitaet zeigt sie an.
 */
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const FILE = join(process.env.FACE_REVIEW_DIR ?? join(homedir(), "craftattack-stats", "review"), "chat-quality.json");

/** Maße einer Gruppe von Chatzeilen (Prozent, cer = Zeichenfehler gegen den Mehrheitstext) */
export interface QualityAgg {
  n: number;
  good: number;
  name: number;
  junk: number;
  empty: number;
  words: number;
  cer: number | null;
  cerN: number;
}

export interface ChatQuality {
  made: string;
  total: QualityAgg;
  byWeek: (QualityAgg & { week: string })[];
  byWorker: (QualityAgg & { worker: string })[];
  byHeight: (QualityAgg & { h: string })[];
  byHud: (QualityAgg & { hud: string })[];
  bySource: (QualityAgg & { source: string })[];
  eventsShowable: Record<string, { n: number; zeigbar: number; pct: number }>;
  kinds?: { kind: string; n: number; ok: number; multi: number; open: number; foreign: number }[];
  raw?: { used: string; n: number }[];
  tracker?: { kind: string; chat: number; chatInTracker: number; precision: number; tracker: number; trackerInChat: number; recall: number }[];
  byDay?: { d: string; frames: number; ocr: number; with_lines: number; events: number; chat: number; players: number }[];
  samples?: {
    gut: { at: string; player: string; text: string; reads: number }[];
    eineLesung: { at: string; player: string; text: string; reads: number }[];
    offen: { name: string; n: number; text: string | null }[];
    ungenutzt: { text: string; conf: number }[];
    haeufig?: { text: string; n: number; players: number }[];
  };
}

export async function loadChatQuality(): Promise<ChatQuality | null> {
  try {
    return JSON.parse(await readFile(FILE, "utf8")) as ChatQuality;
  } catch {
    return null;
  }
}
