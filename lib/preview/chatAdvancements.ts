import { REVIEW_DIR } from "../core/reviewDir";
import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";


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
/** Ein Fortschritt eines Spielers aus dem Chat (gleiche Meldung in mehreren VODs zusammengefasst) */
export interface AdvPlayerEvent {
  adv: string;
  /** ms, früheste Lesung */
  at: number;
  /** Abgleich mit dem Feed: ja, andere Zeit, anderer Spieler, nicht im Feed, vor dem Feed */
  feed: string;
  /** s, Chat − Feed (bei ja / andere Zeit) */
  off: number | null;
  feedPlayer: string | null;
  /** Lesungen (Bilder/VODs) */
  n: number;
  /** Streamer, in deren VOD es gelesen wurde */
  sources: string[];
  url: string;
  text: string;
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
  /** Spieler → Fortschritte aus dem Chat und Zeilen mit Spieler, aber ohne sicheren Titel */
  players?: Record<string, { events: AdvPlayerEvent[]; unclear: (AdvExample & { why?: string | null })[] }>;
}

let cache: { mtime: number; data: ChatAdvancements } | null = null;
export async function loadChatAdvancements(): Promise<ChatAdvancements | null> {
  const file = join(REVIEW_DIR, "chat-advancements.json");
  try {
    const mtime = (await stat(file)).mtimeMs;
    if (cache?.mtime !== mtime) cache = { mtime, data: JSON.parse(await readFile(file, "utf8")) as ChatAdvancements };
    return cache.data;
  } catch {
    return null;
  }
}
