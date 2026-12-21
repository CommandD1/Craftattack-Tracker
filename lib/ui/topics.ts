import type { IconName } from "./iconNames";
import type { SourceKey } from "./sources";
import type { Tone } from "./statTone";

/**
 * Die eine Einteilung für Ereignisse, Graph-Kennzahlen und Bestenlisten: gleiche Rubriken, gleiche Namen, gleiche
 * Reihenfolge, gleiche Farbe und gleiches Icon auf /ereignisse, /graph und /bestenlisten (und im Profil). Jede
 * Seite zeigt nur die Rubriken, zu denen sie etwas hat.
 *
 * Neue Kennzahl, Liste oder Ereignisart: eine dieser Rubriken geben, keine neue Gruppe erfinden.
 */
export type Topic = "zeit" | "abbau" | "kampf" | "bewegung" | "items" | "tiere" | "afk" | "twitch" | "youtube" | "voice" | "highlights";

export interface TopicMeta {
  key: Topic;
  label: string;
  tone: Tone;
  icon: IconName;
  /** Quelle (Auswahl „Quelle“ auf /bestenlisten); Highlights gehören zu keiner */
  source: SourceKey | null;
}

export const TOPICS: TopicMeta[] = [
  { key: "zeit", label: "Spielzeit", tone: "sky", icon: "clock", source: "server" },
  { key: "abbau", label: "Abbau & Bau", tone: "gold", icon: "pickaxe", source: "server" },
  { key: "kampf", label: "Kampf", tone: "lava", icon: "sword", source: "server" },
  { key: "bewegung", label: "Bewegung", tone: "pink", icon: "boots", source: "server" },
  { key: "items", label: "Items & Handel", tone: "ender", icon: "chest", source: "server" },
  { key: "tiere", label: "Tiere & Natur", tone: "grass", icon: "paw", source: "server" },
  { key: "afk", label: "AFK", tone: "idle", icon: "moon", source: "server" },
  { key: "twitch", label: "Twitch", tone: "twitch", icon: "twitch", source: "twitch" },
  { key: "youtube", label: "YouTube", tone: "youtube", icon: "youtube", source: "youtube" },
  { key: "voice", label: "Voicechat", tone: "amethyst", icon: "headphones", source: "community" },
  { key: "highlights", label: "Highlights", tone: "white", icon: "trophy", source: null },
];

export const TOPIC: Record<Topic, TopicMeta> = Object.fromEntries(TOPICS.map((t) => [t.key, t])) as Record<Topic, TopicMeta>;
export const isTopic = (v: unknown): v is Topic => typeof v === "string" && v in TOPIC;
