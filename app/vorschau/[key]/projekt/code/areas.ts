/** Gruppierung des Code-Netzes: jeder Baustein gehört zu genau einem Bereich, jeder Bereich zu einer Spalte */
export type Kind = "code" | "obj" | "url" | "data" | "ext";
/** scripts/code-graph.mjs: Art, Unterart, Name, Datei, Zeile, Zeilen, Lage, Beschreibung, Signatur, exportiert, Quelltext [ab, Bytes] */
export interface Node {
  t: Kind;
  k: string;
  n: string;
  f: string;
  l: number;
  z: number;
  x: number;
  y: number;
  d?: string;
  g?: string;
  e?: 1;
  c?: [number, number];
}
export type Edge = [number, number, string];
export interface Graph {
  made: string;
  files: number;
  lines: number;
  nodes: Node[];
  edges: Edge[];
  /** Kreis je Bereich im ganzen Netz */
  islands?: { key: string; x: number; y: number; r: number }[];
}

export const COLUMNS = ["Seiten", "Auswertung", "Daten und Dienste", "Sammler"];
export interface Area {
  key: string;
  col: number;
  label: string;
  hint: string;
}
const A = (key: string, col: number, label: string, hint: string): Area => ({ key, col, label, hint });
export const AREAS: Area[] = [
  A("p-start", 0, "Start und Chronik", "Startseite, Ereignisse, Zeitstrahl, Zeitraffer"),
  A("p-spieler", 0, "Spieler", "Profile, Rückblick, Vergleich, Spielertypen"),
  A("p-server", 0, "Server", "Bestenlisten, Statistik, Graph, Events"),
  A("p-twitch", 0, "Twitch", "Streams, Clips, Zuschauer, Raids"),
  A("p-youtube", 0, "YouTube", "Uploads, Abos, Livestreams"),
  A("p-community", 0, "Community", "Verbindungen und Voicechat"),
  A("p-vorschau", 0, "Versteckte Seiten", "Vorschau-Bereich und FitnaCraft"),
  A("p-api", 0, "Schnittstellen", "Adressen unter /api, Bilder und Daten für die Seiten"),
  A("p-sonst", 0, "Rahmen und Infoseiten", "Navigation, Impressum, So funktioniert’s"),
  A("l-ereignisse", 1, "Ereignisse", "Texte, Filter, Detailseite eines Ereignisses"),
  A("l-spieler", 1, "Spieler und Listen", "Spielzeit, Ranglisten, Rhythmus, Fortschritte"),
  A("l-twitch", 1, "Twitch-Auswertung", "Stream-Stunden, Zuschauer, Clips, Einnahmen"),
  A("l-youtube", 1, "YouTube-Auswertung", "Uploads, Abos, CraftAttack-Bonus"),
  A("l-community", 1, "Verbindungen", "Wer mit wem, Gruppen, Nähe"),
  A("l-scan", 1, "Scan-Ergebnisse", "Voicechat, Chat, Gesichter und Gäste aus den VODs"),
  A("ui", 1, "Oberfläche", "Gemeinsame Diagramme, Listen und Knöpfe"),
  A("store", 1, "Speicher", "Liest den Stand des Trackers und die Datenbank"),
  A("d-kern", 2, "Tabellen: Server", "Spieler, Ereignisse, Verläufe"),
  A("d-twitch", 2, "Tabellen: Twitch", "Streams, Clips, Chat, Abos"),
  A("d-youtube", 2, "Tabellen: YouTube", "Uploads, Kanäle, Abos"),
  A("d-gaeste", 2, "Tabellen: Gäste", "Streamer, die nicht auf der offiziellen Liste stehen"),
  A("d-scan", 2, "Tabellen: VOD-Scan", "Was aus den Videobildern gelesen wurde"),
  A("d-dateien", 2, "Dateien", "Übergabe vom Scan-Projekt an die Website"),
  A("x-ca", 2, "craftattack.one", "Offizielle Server-Daten"),
  A("x-twitch", 2, "Twitch", "Offizielle Schnittstelle, Chat und Webseite"),
  A("x-youtube", 2, "YouTube", "Offizielle Schnittstelle und Links"),
  A("x-sonst", 2, "Andere Dienste", "Minecraft-Köpfe, Statistik-Dienste, Warnungen"),
  A("b-tracker", 3, "Tracker", "Fragt craftattack.one jede Minute ab und macht Ereignisse daraus"),
  A("b-twitch", 3, "Twitch-Sammler", "Live-Status, Chat, VODs und Clips"),
  A("b-youtube", 3, "YouTube-Sammler", "Uploads, Abos, Fan-Kanäle"),
  A("b-gaeste", 3, "Gäste-Sammler", "Streams und Uploads der Gäste"),
  A("b-scan", 3, "VOD-Scan: Bilder", "Chat, Voicechat und Gesichter aus Videobildern (eigenes Projekt)"),
  A("b-scanrest", 3, "VOD-Scan: Rest", "YouTube-Abgleich, Clips und Auswertungen fürs Video"),
  A("b-betrieb", 3, "Betrieb", "Ausrollen, Überwachen, Sichern"),
  A("helfer", -1, "Helfer und Typen", "Zahlen und Daten schreiben, gemeinsame Formen, Symbole"),
];

const RULES: [RegExp, string][] = [
  [/^scan:scripts\/chat\//, "b-scan"],
  [/^scan:/, "b-scanrest"],
  [/^scripts\/vod-chat/, "b-twitch"],
  [/^(scripts\/|proxy\.ts|instrumentation\.ts)/, "b-betrieb"],
  [/^app\/(vorschau|fitnacraft)\//, "p-vorschau"],
  [/^app\/(api|\.well-known)\//, "p-api"],
  [/^app\/(page\.tsx|_start|ereignis|ereignisse|zeitstrahl|zeitraffer)/, "p-start"],
  [/^app\/(spieler|vergleich|spielertypen)/, "p-spieler"],
  [/^app\/(bestenlisten|statistik|graph|events)/, "p-server"],
  [/^app\/(twitch|zuschauer|raids)/, "p-twitch"],
  [/^app\/youtube/, "p-youtube"],
  [/^app\/(verbindungen|voicechat)/, "p-community"],
  [/^app\//, "p-sonst"],
  [/^components\/(Icons|Head|Skeletons|Fig|FigValue|PageHead|Section|Seg|DataTable|Fold|ShowMore|HowLink|Explain)\.tsx/, "helfer"],
  [/^components\/layout\//, "p-sonst"],
  [/^components\//, "ui"],
  [/^lib\/\w+\/(format|dateFormats|berlin|days|dayRange|types|swrCache|season|reviewDir|chartScale|statTone|sources|site|iconNames|fuzzy|hubs|mode|boards|changelog|selectedPlayer|compareHref|thinHistory|estimateMode|preview|previewKey|previewRoute|postJson|playerHref)\.ts/, "helfer"],
  [/^lib\/\w+\/(data|db|store|storeRows|statsCache|analyticsCache|eventStore|chatStore|supportStore|playerHistory|sessions|snapshots|snapshotJobs|imageCache)\.ts/, "store"],
  [/^lib\/\w+\/(tracker|craftattackFetch|backfill|cronPoll|officialEvents|webBotAuth|extraEvents|eventQuality|eventDedupe)\.ts/, "b-tracker"],
  [/^lib\/\w+\/(guests|guestsYoutube)\.ts/, "b-gaeste"],
  [/^lib\/\w+\/(twitch|twitchIrc|twitchHistory|costream|followerBursts|ircCoverage)\.ts/, "b-twitch"],
  [/^lib\/\w+\/(youtube|youtubeDaily|youtubeFans|youtubeSubs|youtubeChannels)\.ts/, "b-youtube"],
  [/^lib\/\w+\/(youtube|playerNames)/, "l-youtube"],
  [/^lib\/\w+\/(voice|chat|face|guest|shortClip|projectMap|projectTimeline)/, "l-scan"],
  [/^lib\/\w+\/(twitchPage|clip|earnings|viewer|raidAnalysis|stream|sharedChat|titleMentions)/, "l-twitch"],
  [/^lib\/\w+\/(connection|network|dailyNetwork|groups|overlap|thirdParties|communitySettings)/, "l-community"],
  [/^lib\/\w+\/(event|feedThresholds|craftScope|highlights|onServer|onlineSpans|playerEventStatus)/, "l-ereignisse"],
  [/^lib\//, "l-spieler"],
];
/** Viel benutzte Einzelstücke, die in jeder Seite stecken und den Ablauf nur verdecken */
const SMALL = new Set(["getDb", "ensureLoaded", "g", "eventDetailHref", "graphHref", "boardHref"]);

/** Bereich je Baustein */
export function areasOf(g: Pick<Graph, "nodes" | "edges">): string[] {
  const scanned = new Set<number>();
  const site = new Set<number>();
  for (const [a, b] of g.edges) if (g.nodes[b].k === "Tabelle") (g.nodes[a].f.startsWith("scan:") ? scanned : site).add(b);
  return g.nodes.map((n, i) => {
    if (n.t === "ext") return /craftattack/.test(n.n) ? "x-ca" : /twitch|ttv|jtv/.test(n.n) ? "x-twitch" : /youtu|ytimg|googleapis/.test(n.n) ? "x-youtube" : "x-sonst";
    if (n.k === "Datei") return "d-dateien";
    if (n.k === "Tabelle") {
      if (scanned.has(i) && !site.has(i)) return "d-scan";
      return /^guest/.test(n.n) ? "d-gaeste" : /^youtube/.test(n.n) ? "d-youtube" : /twitch|clip|chat|costream|irc|vod|stream/.test(n.n) ? "d-twitch" : "d-kern";
    }
    if (SMALL.has(n.n)) return "helfer";
    return RULES.find(([re]) => re.test(n.f))?.[1] ?? "helfer";
  });
}
