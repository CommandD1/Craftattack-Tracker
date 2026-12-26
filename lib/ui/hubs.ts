import type { SourceKey } from "./sources";

/**
 * Hauptnavigation: sechs Bereiche, jeder mit eigenen Reitern. Die Adressen der Seiten bleiben, wie sie sind;
 * die Bereiche fassen sie nur zusammen (Reiterleiste unter dem Kopf).
 *
 * Aufbau (30.11.2026): Chronik (wann), Spieler (wer), dann je Datenquelle ein Bereich in deren Farbe
 * (lib/ui/sources.ts) – dieselbe Reihenfolge und Farbe wie die Abschnitte der Spielerseite.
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
      { href: "/rueckblick", label: "Rückblick" },
      { href: "/quiz", label: "Quiz" },
      { href: "/graph", label: "Graph" },
    ],
  },
  {
    key: "spieler",
    label: "Spieler",
    tabs: [
      { href: "/spieler", label: "Alle Spieler" },
      { href: "/bestenlisten", label: "Bestenlisten" },
      { href: "/prognose", label: "Prognose" },
      { href: "/vergleich", label: "Vergleich" },
      { href: "/spielertypen", label: "Spielertypen" },
    ],
  },
  {
    key: "server",
    label: "Server",
    src: "server",
    tabs: [
      { href: "/statistik", label: "Statistik" },
      { href: "/fortschritte", label: "Fortschritte" },
      { href: "/tode", label: "Tode" },
      { href: "/weltkarte", label: "Weltkarte" },
      { href: "/baustellen", label: "Baustellen" },
      { href: "/gebiete", label: "Gebiete" },
      { href: "/unterwegs", label: "Unterwegs" },
      { href: "/events", label: "Events" },
    ],
  },
  {
    key: "twitch",
    label: "Twitch",
    src: "twitch",
    tabs: [
      { href: "/twitch", label: "Übersicht", also: ["/live"] },
      { href: "/raids", label: "Raids" },
      { href: "/twitch/clips", label: "Clips" },
      { href: "/twitch/gemeinsam", label: "Gemeinsam" },
      { href: "/zuschauer", label: "Zuschauer" },
    ],
  },
  {
    key: "youtube",
    label: "YouTube",
    src: "youtube",
    tabs: [
      { href: "/youtube", label: "Übersicht" },
      { href: "/youtube/videos", label: "Videos" },
      { href: "/youtube/streams", label: "Streams" },
      { href: "/youtube/creator", label: "Creator" },
      { href: "/youtube/reaktionen", label: "Reaktionen" },
      { href: "/youtube/fans", label: "Fans" },
    ],
  },
  {
    key: "community",
    label: "Community",
    src: "community",
    tabs: [
      { href: "/verbindungen", label: "Verbindungen", also: ["/gruppen"] },
      { href: "/verbindungen/entwicklung", label: "Gruppen" },
      { href: "/treffpunkt", label: "Treffpunkt" },
      { href: "/voicechat", label: "Voicechat" },
      { href: "/ingame-chat", label: "Ingame-Chat" },
      { href: "/praefixe", label: "Präfixe" },
    ],
  },
];

/** Seiten mit dem Filter „Nur CraftAttack“ (?ca=): der Filter bleibt beim Wechsel zwischen ihnen erhalten */
export const CA_FILTER_PAGES = ["/verbindungen", "/zuschauer", "/raids", "/twitch"];

const matches = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

/** Bereich und Reiter zu einem Pfad (null, wenn die Seite zu keinem Bereich gehört) */
export function hubOf(path: string | null): { hub: Hub; tab: HubTab } | null {
  if (!path) return null;
  // genauester Treffer gewinnt (/twitch/clips gehört zum Reiter „Clips“, nicht zu „Übersicht“ = /twitch)
  let best: { hub: Hub; tab: HubTab; len: number } | null = null;
  for (const hub of HUBS)
    for (const tab of hub.tabs)
      for (const href of [tab.href, ...(tab.also ?? [])])
        if (matches(path, href) && (!best || href.length > best.len)) best = { hub, tab, len: href.length };
  return best && { hub: best.hub, tab: best.tab };
}
