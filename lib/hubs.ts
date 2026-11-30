import type { SourceKey } from "./sources";

/**
 * Hauptnavigation: sechs Bereiche, jeder mit eigenen Reitern. Die Adressen der Seiten bleiben, wie sie sind;
 * die Bereiche fassen sie nur zusammen (Reiterleiste unter dem Kopf).
 *
 * Aufbau (30.11.2026): Chronik (wann), Spieler (wer), dann je Datenquelle ein Bereich in deren Farbe
 * (lib/sources.ts) – dieselbe Reihenfolge und Farbe wie die Abschnitte der Spielerseite.
 */
export interface HubTab {
  href: string;
  label: string;
  /** Weitere Pfade, die zu diesem Reiter gehören (Unterseiten) */
  also?: string[];
}
export interface Hub {
  key: string;
  label: string;
  /** Datenquelle: färbt den Bereich in der Navigation */
  src?: SourceKey;
  tabs: HubTab[];
}

export const HUBS: Hub[] = [
  {
    key: "chronik",
    label: "Chronik",
    tabs: [
      { href: "/", label: "Heute" },
      { href: "/ereignisse", label: "Ereignisse", also: ["/ereignis"] },
      { href: "/zeitstrahl", label: "Zeitstrahl", also: ["/zeitraffer"] },
    ],
  },
  {
    key: "spieler",
    label: "Spieler",
    tabs: [
      { href: "/spieler", label: "Alle Spieler" },
      { href: "/bestenlisten", label: "Bestenlisten" },
      { href: "/vergleich", label: "Vergleich" },
      { href: "/spielertypen", label: "Spielertypen" },
      { href: "/graph", label: "Graph" },
    ],
  },
  {
    key: "server",
    label: "Server",
    src: "server",
    tabs: [
      { href: "/statistik", label: "Statistik" },
      { href: "/events", label: "Events" },
    ],
  },
  {
    key: "twitch",
    label: "Twitch",
    src: "twitch",
    tabs: [
      { href: "/twitch", label: "Übersicht", also: ["/live"] },
      { href: "/zuschauer", label: "Zuschauer" },
      { href: "/raids", label: "Raids" },
    ],
  },
  { key: "youtube", label: "YouTube", src: "youtube", tabs: [{ href: "/youtube", label: "YouTube" }] },
  {
    key: "community",
    label: "Community",
    src: "community",
    tabs: [
      { href: "/verbindungen", label: "Verbindungen", also: ["/gruppen"] },
      { href: "/voicechat", label: "Voicechat" },
    ],
  },
];

/** Seiten mit dem Filter „Nur CraftAttack“ (?ca=): der Filter bleibt beim Wechsel zwischen ihnen erhalten */
export const CA_FILTER_PAGES = ["/verbindungen", "/zuschauer", "/raids"];

const matches = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

/** Bereich und Reiter zu einem Pfad (null, wenn die Seite zu keinem Bereich gehört) */
export function hubOf(path: string | null): { hub: Hub; tab: HubTab } | null {
  if (!path) return null;
  for (const hub of HUBS)
    for (const tab of hub.tabs) if (matches(path, tab.href) || tab.also?.some((a) => matches(path, a))) return { hub, tab };
  return null;
}
