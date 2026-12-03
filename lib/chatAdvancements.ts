import "server-only";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Fortschritte (Advancements) im Ingame-Chat: Auswertung aus ~/craftattack-stats/scripts/chat/advancements.mjs
 * (FACE_REVIEW_DIR/chat-advancements.json). Titel gegen Englisch und Deutsch geprüft (Sprache = Client des Streamers),
 * Abgleich mit dem Feed von craftattack.one. Nur für /vorschau/<key>/chat/fortschritte; je Aufruf gelesen (~150 kB).
 */
const DIR = process.env.FACE_REVIEW_DIR ?? join(homedir(), "craftattack-stats", "review");

export interface AdvExample {
  text: string;
  name: string | null;
  player: string | null;
  source: string;
  at: string;
  url: string;
  conf: number | null;
  title?: string | null;
  guess?: string | null;
  rival?: string | null;
  lang?: string | null;
  adv?: string | null;
  frame?: string | null;
  feedPlayer?: string;
  vods?: number;
}
export interface AdvStreamer {
  id: string;
  name: string;
  lines: number;
  en: number;
  de: number;
  title: number | null;
  player: number | null;
  both: number | null;
  cut: number | null;
  joined: number;
  feedSeen: number;
  feedFound: number;
  feedLine: number;
}
export interface ChatAdvancements {
  summary: {
    made: string;
    lines: number;
    en: number;
    de: number;
    title: number;
    player: number;
    both: number;
    cut: number;
    cutResolved: number;
    cutBefore: number;
    joined: number;
    joinedResolved: number;
    events: number;
    feed: number;
    feedMatch: number;
    otherPlayer: number;
    otherTime: number;
    notInFeed: number;
    feedSeenInChat: number;
    feedCovered: number;
    feedCoveredFound: number;
    offsetMedian: number | null;
    offsetP10: number | null;
    offsetP90: number | null;
    why: Record<string, number>;
  };
  streamers: AdvStreamer[];
  perAdv: { id: string; en: string; de: string; frame: string; lines: number; events: number; feed: number; unsure: number }[];
  names: { name: string; n: number; sugg: { player: string; mc: string } | null }[];
  examples: {
    titleUnknown: AdvExample[];
    ambiguous: AdvExample[];
    noPlayer: AdvExample[];
    frameBad: AdvExample[];
    otherPlayer: AdvExample[];
    notInFeed: AdvExample[];
    missed: { player: string; adv: string; at: string; source: string; url: string }[];
  };
}

export async function loadChatAdvancements(): Promise<ChatAdvancements | null> {
  try {
    return JSON.parse(await readFile(join(DIR, "chat-advancements.json"), "utf8")) as ChatAdvancements;
  } catch {
    return null;
  }
}
