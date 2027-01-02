import { dec2Fmt } from "../ui/format";

/**
 * Gewichtung der Verbindungen auf /verbindungen. Ohne `server-only`: Die Seite liefert nur die Zählwerte,
 * Punkte und Farbe rechnet der Browser mit den Faktoren, die der Besucher einstellt.
 */

export type LinkKind = "raid" | "shared" | "costream" | "voice" | "title" | "msgs" | "shelf" | "clan";
export type Weights = Record<LinkKind, number>;

/** Zählwerte einer Verbindung zweier Spieler, ohne Gewicht */
export interface LinkCounts {
  /** IDs, alphabetisch sortiert (a < b) */
  a: string;
  b: string;
  /** Raids von a nach b */
  raidsAB: number;
  /** Raids von b nach a */
  raidsBA: number;
  /** Geteilte Chats (Shared Chat), an denen beide beteiligt waren */
  chats: number;
  /** Gemeinsame Zeit im geteilten Chat in Sekunden */
  chatSeconds: number;
  /** Nachrichten von a im Chat von b */
  msgsAB: number;
  /** Nachrichten von b im Chat von a */
  msgsBA: number;
  /** Stream-Zeit in Sekunden, in der a im Titel b nannte („WG mit @b“), höchstens 8 Std je Tag */
  titleAB: number;
  /** Stream-Zeit in Sekunden, in der b im Titel a nannte */
  titleBA: number;
  /** Zeit in derselben Voicechat-Gruppe in Sekunden (VOD-Scan, lib/voice/voiceChat.ts); fehlt in älteren Vorberechnungen */
  voiceSeconds?: number;
  /** Zeit, in der beide gemeinsam live waren (Twitch „Gemeinsam streamen“, lib/twitch/costreamPairs.ts); fehlt in älteren Vorberechnungen */
  costreamSeconds?: number;
  /** a empfiehlt b im Twitch-Streamer-Regal (0/1, neuester Stand, lib/twitch/shelf.ts); fehlt in älteren Vorberechnungen */
  shelfAB?: number;
  /** b empfiehlt a im Twitch-Streamer-Regal */
  shelfBA?: number;
  /** Tage, an denen beide denselben Clantag trugen (Präfix im Ingame-Chat, lib/community/clans.ts) */
  clanDays?: number;
  /** Dieselben Tage, bei großen Clans je Tag weniger wert (dailyNetwork.ts) */
  clanScore?: number;
  /** Gerade im geteilten Chat verbunden */
  now: boolean;
}

/**
 * Punkte bei Faktor 1: je Raid, je Stunde im geteilten Chat, je Stunde zusammen im Voicechat, je Stunde Stream mit
 * Namen im Titel und je Chat-Nachricht (20 Nachrichten = 1 Punkt). Geteilter Chat, Voicechat und Titel zählen nach
 * Zeit, nicht nach Anzahl.
 *
 * Abgestimmt am 14.12.2026 auf das Staffel-Netz: Mit allen Faktoren auf 1 trägt jede Art unter den 300 stärksten
 * Verbindungen etwa ein Fünftel des Gewichts bei (vorher geteilter Chat 36 %, Voicechat 5 %). Voicechat ist breit
 * gestreut (fast jedes Paar ein paar Minuten), geteilter Chat und Titel stecken fast ganz in einer WG mit Hunderten
 * Stunden – deshalb zusätzlich das Knie unten.
 */
/**
 * Twitch-Regal (16.12.): eine bewusste, dauerhafte Empfehlung – stark: je Richtung 10 Punkte, gegenseitig 20 (= Knie).
 */
export const BASE_POINTS: Weights = { raid: 1, shared: 0.4, costream: 0.3, voice: 0.12, title: 0.5, msgs: 0.05, shelf: 10, clan: 0.5 };
/**
 * Clantag (28.12.): mittelstark. Je Tag 0,5 Punkte, höchstens 10 je Paar (halb so viel wie eine gegenseitige Empfehlung im
 * Twitch-Regal).
 */
export const CLAN_MAX = 10;
export const DEFAULT_WEIGHTS: Weights = { raid: 1, shared: 1, costream: 1, voice: 1, title: 1, msgs: 1, shelf: 1, clan: 1 };
export const LINK_KINDS: LinkKind[] = ["raid", "shared", "costream", "voice", "title", "msgs", "shelf", "clan"];

/**
 * Bis zu so vielen Punkten je Art und Paar zählt jede Einheit voll, darüber wächst es nur noch logarithmisch
 * (40 P. → 34 P., 400 P. → 80 P.). So überdeckt ein Paar, das monatelang zusammen streamt, nicht das übrige Netz;
 * die Reihenfolge der Paare bleibt gleich. Der Faktor wirkt danach, bleibt also voll wirksam.
 */
export const POINTS_KNEE = 20;
const damp = (p: number) => (p <= POINTS_KNEE ? p : POINTS_KNEE * (1 + Math.log(p / POINTS_KNEE)));

/** Leere Zählwerte für ein Paar */
export function emptyLink(a: string, b: string): LinkCounts {
  return { a, b, raidsAB: 0, raidsBA: 0, chats: 0, chatSeconds: 0, voiceSeconds: 0, costreamSeconds: 0, titleAB: 0, titleBA: 0, msgsAB: 0, msgsBA: 0, shelfAB: 0, shelfBA: 0, clanDays: 0, clanScore: 0, now: false };
}

/** Gedämpfte Punkte einer Art (beide Richtungen zusammen), anteilig auf die Richtungen verteilt */
function split(ab: number, ba: number, base: number, w: number): [number, number] {
  const sum = ab + ba;
  if (!sum) return [0, 0];
  const p = damp(sum * base) * w;
  return [(p * ab) / sum, (p * ba) / sum];
}

/** Punkte je Richtung (a → b, b → a); geteilter Chat, Voicechat und Clantag zählen für beide Seiten gleich */
export function directedPoints(e: LinkCounts, w: Weights): { ab: Weights; ba: Weights } {
  const shared = damp((e.chatSeconds / 3600) * BASE_POINTS.shared) * w.shared;
  const voice = damp(((e.voiceSeconds ?? 0) / 3600) * BASE_POINTS.voice) * (w.voice ?? 1);
  const costream = damp(((e.costreamSeconds ?? 0) / 3600) * BASE_POINTS.costream) * (w.costream ?? 1);
  const [raidAB, raidBA] = split(e.raidsAB, e.raidsBA, BASE_POINTS.raid, w.raid);
  const [titleAB, titleBA] = split(e.titleAB / 3600, e.titleBA / 3600, BASE_POINTS.title, w.title);
  const [msgsAB, msgsBA] = split(e.msgsAB, e.msgsBA, BASE_POINTS.msgs, w.msgs);
  const shelfAB = (e.shelfAB ?? 0) * BASE_POINTS.shelf * (w.shelf ?? 1);
  const shelfBA = (e.shelfBA ?? 0) * BASE_POINTS.shelf * (w.shelf ?? 1);
  const clan = Math.min(CLAN_MAX, (e.clanScore ?? 0) * BASE_POINTS.clan) * (w.clan ?? 1);
  return {
    ab: { raid: raidAB, shared, costream, voice, title: titleAB, msgs: msgsAB, shelf: shelfAB, clan },
    ba: { raid: raidBA, shared, costream, voice, title: titleBA, msgs: msgsBA, shelf: shelfBA, clan },
  };
}

/** Punkte einer Verbindung je Art, mit den Faktoren `w` */
export function linkPoints(e: LinkCounts, w: Weights): Weights {
  const { ab, ba } = directedPoints(e, w);
  return { raid: ab.raid + ba.raid, shared: ab.shared, costream: ab.costream, voice: ab.voice, title: ab.title + ba.title, msgs: ab.msgs + ba.msgs, shelf: ab.shelf + ba.shelf, clan: ab.clan };
}

/** Gesamtgewicht und die Art, die am meisten beiträgt (bestimmt die Linienfarbe) */
export function weigh(e: LinkCounts, w: Weights): { weight: number; kind: LinkKind } {
  const p = linkPoints(e, w);
  const kind = LINK_KINDS.reduce((best, k) => (p[k] > p[best] ? k : best), "raid" as LinkKind);
  return { weight: p.raid + p.shared + p.costream + p.voice + p.title + p.msgs + p.shelf + p.clan, kind };
}

/** So viele Nachrichten ergeben bei Faktor 1 einen Punkt */
const MSGS_PER_POINT = Math.round(1 / BASE_POINTS.msgs);
/** So viele Stunden Voicechat ergeben bei Faktor 1 einen Punkt */
const VOICE_H_PER_POINT = Math.round(1 / BASE_POINTS.voice);

/** Name, Farbe und Punkte-Erklärung je Art (Regler auf /verbindungen und den Gruppen-Seiten) */
export const KIND_INFO: Record<LinkKind, { label: string; color: string; hint: string; unit: (w: number) => string }> = {
  raid: { label: "Raids", color: "var(--twitch)", hint: "Wer wen raidet", unit: (w) => `1 Raid = ${dec2Fmt.format(BASE_POINTS.raid * w)} P.` },
  shared: {
    label: "Geteilter Chat",
    color: "var(--diamond)",
    hint: "Gemeinsame Zeit im geteilten Chat (Shared Chat), zählt für beide",
    unit: (w) => `1 Std geteilter Chat = ${dec2Fmt.format(BASE_POINTS.shared * w)} P.`,
  },
  costream: {
    label: "Gemeinsam gestreamt",
    color: "var(--redstone)",
    hint: "Zeit, in der beide über „Gemeinsam streamen“ (Stream Together) zusammen live waren, zählt für beide; vor dem 13.11. aus Clips geschätzt",
    unit: (w) => `1 Std gemeinsam live = ${dec2Fmt.format(BASE_POINTS.costream * w)} P.`,
  },
  voice: {
    label: "Voicechat",
    color: "var(--amethyst)",
    hint: "Zeit in derselben Voicechat-Gruppe, gelesen aus den Stream-Aufnahmen (nur, was ein Streamer im Bild hatte), zählt für beide",
    unit: (w) => `${VOICE_H_PER_POINT} Std im Voicechat = ${dec2Fmt.format(VOICE_H_PER_POINT * BASE_POINTS.voice * w)} P.`,
  },
  title: {
    label: "Im Stream-Titel",
    color: "var(--grass)",
    hint: "Stream-Zeit, in der jemand den anderen im Titel nennt („WG mit @…“), höchstens 8 Std je Tag",
    unit: (w) => `1 Std Stream mit Namen im Titel = ${dec2Fmt.format(BASE_POINTS.title * w)} P.`,
  },
  msgs: {
    label: "Chat-Nachrichten",
    color: "var(--gold)",
    hint: "Nachrichten im Chat des anderen",
    unit: (w) => `${MSGS_PER_POINT} Nachrichten = ${dec2Fmt.format(MSGS_PER_POINT * BASE_POINTS.msgs * w)} P.`,
  },
  shelf: {
    label: "Twitch-Regal",
    color: "var(--pink)",
    hint: "Empfiehlt den anderen auf der Twitch-Startseite (Streamer-Regal, aktueller Stand), je Richtung",
    unit: (w) => `1 Empfehlung = ${dec2Fmt.format(BASE_POINTS.shelf * w)} P.`,
  },
  clan: {
    label: "Clantag",
    color: "var(--dirt)",
    hint: "Tage mit demselben Präfix im Ingame-Chat ([EVG], [TITAN] …), gelesen aus den Stream-Aufnahmen; bei großen Clans wie GHG zählt ein Tag weniger",
    unit: (w) => `1 Tag = bis ${dec2Fmt.format(BASE_POINTS.clan * w)} P., höchstens ${dec2Fmt.format(CLAN_MAX * w)}`,
  },
};

/**
 * Strichart als zweites Merkmal neben der Farbe, in Vielfachen der Linienbreite [Strich, Lücke]. Bei einer
 * Rot-Grün-Schwäche fallen Grün (Titel) und Gold (Nachrichten) sowie Rosa (Regal) und Türkis (geteilter Chat) zusammen.
 */
const KIND_DASH: Partial<Record<LinkKind, [number, number]>> = { title: [3, 1.5], shelf: [1, 1] };
/** Strichmuster für eine Linie dieser Breite; leer = durchgezogen. Dünne Linien bekommen Mindestlängen, sonst verschwimmt es */
export const kindDash = (k: LinkKind, width: number): number[] => (KIND_DASH[k] ?? []).map((n) => n * Math.max(2, width));
/** Farbfeld der Legende mit demselben Muster */
export function kindSwatch(k: LinkKind): string {
  const c = KIND_INFO[k].color, d = KIND_DASH[k];
  return d ? `repeating-linear-gradient(90deg, ${c} 0 ${d[0] * 2}px, transparent 0 ${(d[0] + d[1]) * 2}px)` : c;
}

/** Mindestwert je Art in ihrer eigenen Einheit (Raids, Stunden, Nachrichten); 0 = jeder Wert zählt */
export type Mins = Record<LinkKind, number>;
export const NO_MINS: Mins = { raid: 0, shared: 0, costream: 0, voice: 0, title: 0, msgs: 0, shelf: 0, clan: 0 };

const hrs = (v: number) => (v < 1 ? `${Math.round(v * 60)} Min` : `${dec2Fmt.format(v)} Std`);
/** Regler-Stufen je Art: fein bei kleinen Werten (eine Viertelstunde Voicechat ist oft nur Vorbeischauen) */
const HOUR_STEPS = [0, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 7.5, 10, 15, 20, 30, 40, 50, 75, 100];
export const MIN_INFO: Record<LinkKind, { steps: number[]; label: (v: number) => string; hint: string }> = {
  raid: { steps: [0, 1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30], label: (v) => `${dec2Fmt.format(v)} ${v === 1 ? "Raid" : "Raids"}`, hint: "Raids zählen erst ab so vielen (beide Richtungen zusammen)" },
  shared: { steps: HOUR_STEPS, label: hrs, hint: "Geteilter Chat zählt erst ab so viel gemeinsamer Zeit" },
  costream: { steps: HOUR_STEPS, label: hrs, hint: "Gemeinsam gestreamt zählt erst ab so viel gemeinsamer Live-Zeit" },
  voice: { steps: HOUR_STEPS, label: hrs, hint: "Voicechat zählt erst ab so viel gemeinsamer Zeit in einer Gruppe" },
  title: { steps: HOUR_STEPS, label: hrs, hint: "Titel zählen erst ab so viel Stream-Zeit mit Namen im Titel (beide Richtungen zusammen)" },
  msgs: { steps: [0, 1, 2, 3, 5, 10, 15, 20, 30, 50, 75, 100, 150, 200, 300, 500, 1000], label: (v) => `${dec2Fmt.format(v)} Nachr.`, hint: "Chat-Nachrichten zählen erst ab so vielen (beide Richtungen zusammen)" },
  shelf: { steps: [0, 1, 2], label: (v) => (v >= 2 ? "gegenseitig" : v >= 1 ? "einseitig" : "0"), hint: "Twitch-Regal zählt erst, wenn sich beide gegenseitig empfehlen (2) oder schon einseitig (1)" },
  clan: { steps: [0, 1, 3, 5, 7, 10, 14, 21, 28, 42, 56], label: (v) => `${dec2Fmt.format(v)} ${v === 1 ? "Tag" : "Tage"}`, hint: "Clantag zählt erst ab so vielen gemeinsamen Tagen" },
};

/** Arten unter ihrem Mindestwert fallen für dieses Paar weg (die anderen Arten zählen weiter) */
export function applyMins(e: LinkCounts, m: Mins): LinkCounts {
  if (!LINK_KINDS.some((k) => m[k] > 0)) return e;
  const x = { ...e };
  if (m.raid && e.raidsAB + e.raidsBA < m.raid) x.raidsAB = x.raidsBA = 0;
  if (m.shared && e.chatSeconds < m.shared * 3600) {
    x.chatSeconds = 0;
    x.chats = 0;
  }
  if (m.costream && (e.costreamSeconds ?? 0) < m.costream * 3600) x.costreamSeconds = 0;
  if (m.voice && (e.voiceSeconds ?? 0) < m.voice * 3600) x.voiceSeconds = 0;
  if (m.title && e.titleAB + e.titleBA < m.title * 3600) x.titleAB = x.titleBA = 0;
  if (m.msgs && e.msgsAB + e.msgsBA < m.msgs) x.msgsAB = x.msgsBA = 0;
  if (m.shelf && (e.shelfAB ?? 0) + (e.shelfBA ?? 0) < m.shelf) x.shelfAB = x.shelfBA = 0;
  if (m.clan && (e.clanDays ?? 0) < m.clan) x.clanDays = x.clanScore = 0;
  return x;
}
