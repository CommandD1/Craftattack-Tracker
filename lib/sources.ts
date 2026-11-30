/**
 * Die vier Datenquellen der Seite mit fester Farbe und festem Symbol. Überall gleich (Spielerprofil, später Navigation
 * und Quellenseiten), damit man an der Farbe erkennt, woher eine Zahl kommt. CSS: `[data-src="…"]` setzt `--src`.
 */
import type { IconName } from "./iconNames";

export type SourceKey = "server" | "twitch" | "youtube" | "community";

export const SOURCES: Record<SourceKey, { label: string; icon: IconName }> = {
  server: { label: "Server", icon: "server" },
  twitch: { label: "Twitch", icon: "twitch" },
  youtube: { label: "YouTube", icon: "youtube" },
  community: { label: "Community", icon: "users" },
};

export const SOURCE_KEYS = Object.keys(SOURCES) as SourceKey[];
