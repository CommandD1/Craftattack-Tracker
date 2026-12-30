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
      { href: "/", label: "Heute" },
      { href: "/ereignisse", label: "Ereignisse", also: ["/ereignis"] },
      { href: "/rueckblick", label: "Rückblick" },
      { href: "/zeitstrahl", label: "Zeitstrahl", also: ["/zeitraffer"], extra: true },
      { href: "/quiz", label: "Quiz", extra: true },
      { href: "/graph", label: "Graph", extra: true },
    ],
  },
  {
    key: "spieler",
    label: "Spieler",
    tabs: [
      { href: "/spieler", label: "Alle Spieler" },
      { href: "/bestenlisten", label: "Bestenlisten" },
      { href: "/vergleich", label: "Vergleich" },
      { href: "/prognose", label: "Prognose", extra: true },
      { href: "/spielertypen", label: "Spielertypen", extra: true },
    ],
  },
  {
    key: "server",
    label: "Welt",
    src: "server",
    tabs: [
      { href: "/weltkarte", label: "Weltkarte", also: ["/baustellen", "/gebiete"] },
      { href: "/statistik", label: "Statistik" },
      { href: "/tode", label: "Tode" },
      { href: "/fortschritte", label: "Fortschritte", extra: true },
      { href: "/unterwegs", label: "Unterwegs", extra: true },
      { href: "/events", label: "Events", extra: true },
    ],
  },
  {
    key: "twitch",
    label: "Content",
    src: "twitch",
    tabs: [
      { href: "/twitch", label: "Twitch", also: ["/live"] },
      { href: "/youtube", label: "YouTube" },
      { href: "/twitch/clips", label: "Clips" },
      { href: "/raids", label: "Raids", extra: true },
      { href: "/twitch/gemeinsam", label: "Gemeinsam gestreamt", extra: true },
      { href: "/zuschauer", label: "Zuschauer", extra: true },
      { href: "/youtube/videos", label: "YouTube-Videos", extra: true },
      { href: "/youtube/streams", label: "YouTube-Streams", extra: true },
      { href: "/youtube/creator", label: "Creator", extra: true },
      { href: "/youtube/reaktionen", label: "Reaktionen", extra: true },
      { href: "/youtube/fans", label: "Fan-Kanäle", extra: true },
    ],
  },
  {
    key: "community",
    label: "Community",
    src: "community",
    tabs: [
      { href: "/verbindungen", label: "Verbindungen" },
      { href: "/gruppen", label: "Gruppen" },
      { href: "/treffpunkt", label: "Treffpunkt" },
      { href: "/voicechat", label: "Voicechat", extra: true },
      { href: "/ingame-chat", label: "Ingame-Chat", extra: true },
      { href: "/praefixe", label: "Präfixe", extra: true },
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
