import { eur } from "../ui/format";
import type { YtEarnings } from "./youtubeEarnings";
import type { YtFormat } from "./youtubePage";

export const FORMATS: { key: YtFormat; label: string; plural: string }[] = [
  { key: "video", label: "Video", plural: "Videos" },
  { key: "vod", label: "Stream-VOD", plural: "Stream-VODs" },
  { key: "short", label: "Short", plural: "Shorts" },
  { key: "livestream", label: "Livestream", plural: "Livestreams" },
];

/** Länge: „34:12“ oder „2:05 h“ */
export const len = (s: number | null) => (s === null ? "–" : s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")} h` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`);
/** Stelle im Video: „0:42“ oder „1:05:09“ */
export const clock = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}` : len(s));
export const watch = (id: string, t = 0) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}${t > 0 ? `&t=${Math.floor(t)}s` : ""}`;
/** Eigene Seite eines Uploads */
export const videoHref = (id: string) => `/youtube/${encodeURIComponent(id)}`;
export const median = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** Themen nach dem Titel, das erste passende zählt; ohne Treffer kein Thema */
const TOPICS: [string, RegExp][] = [
  ["Bewerbung", /bewerb/i],
  ["Musik", /\bsingt\b|musical|\bsong\b|konzert|musikvideo/i],
  ["Reaktion", /reagier|reaktion|reaction|\breact/i],
  ["Best-of", /best of|highlights|zusammen(schnitt|fassung)|rückblick/i],
  ["Tour", /rou?nd ?tour|room ?tour|server ?tour|base ?tour/i],
  ["Talk", /\btalk\b|podcast|reden über|statement/i],
  ["Serie", /\b(folge|episode|part|teil|tag) ?\d+|#\d+\b/i],
];
export const topicOf = (title: string) => TOPICS.find(([, re]) => re.test(title))?.[0] ?? null;

/** Woher das Material stammt; null = nicht bekannt */
export function originOf(v: { format: YtFormat; twitch: unknown[] }): string | null {
  if (v.format === "livestream") return v.twitch.length ? "Livestream, gleichzeitig auf Twitch" : "Livestream";
  if (v.format === "vod") return "Aufzeichnung eines Streams";
  if (!v.twitch.length) return null;
  return v.twitch.length > 1 ? `Aus ${v.twitch.length} Streams geschnitten` : "Aus einem Stream geschnitten";
}

/** Geschätzte Euro auf zwei Stellen gerundet, damit sie nicht genauer wirken als sie sind */
export const eurRough = (n: number) => eur(n < 10 ? n : Number(n.toPrecision(2)));
export const eurRange = (e: YtEarnings) => `${eurRough(e.low)} bis ${eurRough(e.high)}`;
