import type { SourceKey } from "./sources";

/**
 * Hauptnavigation: fünf Bereiche (seit 30.12. Twitch und YouTube zusammen als „Content“), jeder mit eigenen Reitern. Die Adressen der Seiten bleiben, wie sie sind;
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
  /** Symbol (lucide-Name, components/layout/HubMenu.tsx) und Stichwort fürs Menü beim Überfahren */
  icon?: string;
  hint?: string;
  /** Nur unter „Mehr“ (für Kenner; Umbau 30.12.: neue Besucher sahen 35 gleichrangige Reiter) */
  extra?: boolean;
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
    label: "Heute",
    tabs: [
      { href: "/", label: "Heute", icon: "Sun", hint: "Was gerade los ist" },
      { href: "/ereignisse", label: "Ereignisse", icon: "ListOrdered", hint: "Alles der Reihe nach", also: ["/ereignis"] },
      { href: "/rueckblick", label: "Rückblick", icon: "History", hint: "Tage und Wochen" },
      { href: "/zeitstrahl", label: "Zeitstrahl", icon: "GanttChart", hint: "Staffel im Zeitraffer", also: ["/zeitraffer"], extra: true },
      { href: "/quiz", label: "Quiz", icon: "CircleHelp", hint: "Täglich raten", extra: true },
      { href: "/graph", label: "Graph", icon: "ChartLine", hint: "Eigene Diagramme", extra: true },
    ],
  },
  {
    key: "spieler",
    label: "Spieler",
    tabs: [
      { href: "/spieler", label: "Alle Spieler", icon: "Users", hint: "Profile aller" },
      { href: "/bestenlisten", label: "Bestenlisten", icon: "Trophy", hint: "Wer vorne liegt" },
      { href: "/vergleich", label: "Vergleich", icon: "Scale", hint: "Zwei nebeneinander" },
      { href: "/prognose", label: "Prognose", icon: "TrendingUp", hint: "Wer überholt wen", extra: true },
      { href: "/spielertypen", label: "Spielertypen", icon: "Shapes", hint: "Wie gespielt wird", extra: true },
    ],
  },
  {
    key: "server",
    label: "Welt",
    src: "server",
    tabs: [
      { href: "/weltkarte", label: "Weltkarte", icon: "Map", hint: "Basen, Wege, Tode", also: ["/baustellen", "/gebiete"] },
      { href: "/statistik", label: "Statistik", icon: "ChartColumn", hint: "Server in Zahlen" },
      { href: "/tode", label: "Tode", icon: "Skull", hint: "Wie gestorben wird" },
      { href: "/fortschritte", label: "Fortschritte", icon: "Award", hint: "Erfolge im Spiel", extra: true },
      { href: "/unterwegs", label: "Unterwegs", icon: "Footprints", hint: "Wer wohin läuft", extra: true },
      { href: "/events", label: "Events", icon: "PartyPopper", hint: "Server-Events", extra: true },
    ],
  },
  {
    key: "twitch",
    label: "Content",
    src: "twitch",
    tabs: [
      { href: "/twitch", label: "Twitch", icon: "Tv", hint: "Streams und Zuschauer", also: ["/live"] },
      { href: "/youtube", label: "YouTube", icon: "Play", hint: "Videos und Kanäle" },
      { href: "/twitch/clips", label: "Clips", icon: "Clapperboard", hint: "Beste Momente" },
      { href: "/raids", label: "Raids", icon: "Swords", hint: "Wer wen schickt", extra: true },
      { href: "/twitch/gemeinsam", label: "Gemeinsam gestreamt", icon: "UsersRound", hint: "Zusammen live", extra: true },
      { href: "/zuschauer", label: "Zuschauer", icon: "Eye", hint: "Wohin Zuschauer ziehen", extra: true },
      { href: "/youtube/videos", label: "YouTube-Videos", icon: "Film", hint: "Alle Videos", extra: true },
      { href: "/youtube/streams", label: "YouTube-Streams", icon: "Radio", hint: "Live auf YouTube", extra: true },
      { href: "/youtube/creator", label: "Creator", icon: "Sparkles", hint: "Kanäle im Überblick", extra: true },
      { href: "/youtube/reaktionen", label: "Reaktionen", icon: "MessageCircle", hint: "Reaktions-Videos", extra: true },
      { href: "/youtube/fans", label: "Fan-Kanäle", icon: "Heart", hint: "Fan-Kanäle", extra: true },
    ],
  },
  {
    key: "community",
    label: "Community",
    src: "community",
    tabs: [
      { href: "/verbindungen", label: "Verbindungen", icon: "Network", hint: "Wer mit wem" },
      { href: "/gruppen", label: "Gruppen", icon: "Group", hint: "Clans und Teams" },
      { href: "/treffpunkt", label: "Treffpunkt", icon: "MapPin", hint: "Wo man sich trifft" },
      { href: "/voicechat", label: "Voicechat", icon: "Headphones", hint: "Wer redet mit wem", extra: true },
      { href: "/ingame-chat", label: "Ingame-Chat", icon: "MessagesSquare", hint: "Chat im Spiel", extra: true },
      { href: "/praefixe", label: "Präfixe", icon: "Tag", hint: "Tags der Spieler", extra: true },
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
