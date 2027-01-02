/**
 * Alle versteckten Vorschau-Seiten für die Übersicht /vorschau/<key>. Neue Seite → hier eintragen (tests/previewPages.test.ts
 * vergleicht mit den Ordnern). `status`: offen = könnte öffentlich werden, versteckt = bleibt es, werkzeug = zum Prüfen und Zuordnen.
 */
export type PreviewStatus = "offen" | "versteckt" | "werkzeug";
export interface PreviewPage { path: string; title: string; text: string; status: PreviewStatus }

export const PREVIEW_PAGES: PreviewPage[] = [
  { path: "anziehung", title: "Anziehung", text: "Wer zieht wen auf den Server, wer kommt gemeinsam, wer geht", status: "offen" },
  { path: "fortschritt-pfade", title: "Fortschritts-Pfade", text: "In welcher Reihenfolge Fortschritte fallen, mit Abkürzungen", status: "offen" },
  { path: "schichten", title: "Schichten", text: "Wer viel redet und sich nie trifft: Verbindungsarten übereinander", status: "offen" },
  { path: "pendel", title: "Pendelströme", text: "Wege zwischen den Gebieten auf der Karte", status: "offen" },
  { path: "trampelpfade", title: "Trampelpfade", text: "Wege, die viele Spieler gehen", status: "offen" },
  { path: "herzschlag", title: "Stream-Herzschlag", text: "Zuschauer eines Streams mit allem, was dabei passierte", status: "offen" },
  { path: "short-clips", title: "Clip → Short", text: "Welche Twitch-Clips als YouTube-Short weiterlebten", status: "offen" },
  { path: "gaeste", title: "Gast-Streamer", text: "Wer ohne eigenen Platz mitgespielt hat", status: "offen" },
  { path: "gezeiten", title: "Zuschauer-Gezeiten", text: "Ebbe und Flut der Zuschauer über den Tag", status: "offen" },
  { path: "live-chat", title: "Live-Chat", text: "Chat-Tempo der Streams in Stundensummen", status: "versteckt" },
  { path: "abos", title: "Abos", text: "Abos und Geschenke je Kanal", status: "versteckt" },
  { path: "chatter", title: "Gemeinsame Chatter", text: "Überschneidung der Zuschauer zwischen Kanälen", status: "versteckt" },
  { path: "teilnahme", title: "Teilnahme-Analyse", text: "Was die Teilnahme den Kanälen brachte", status: "versteckt" },
  { path: "projekt", title: "Das Projekt", text: "Datenwege und Verlauf des Trackers", status: "versteckt" },
  { path: "projekt/code", title: "Code-Netz", text: "Alle Funktionen und ihre Verbindungen", status: "versteckt" },
  { path: "voicechat", title: "Voicechat", text: "Auswertung und Datenqualität der Voicechat-Listen", status: "werkzeug" },
  { path: "voicechat/zeitstrahl", title: "Voicechat-Zeitstrahl", text: "Jede gelesene Liste eines Tages", status: "werkzeug" },
  { path: "gesichter", title: "Gesichter zuordnen", text: "Unbekannte Köpfe aus dem Voicechat", status: "werkzeug" },
  { path: "chat", title: "Ingame-Chat aufräumen", text: "Gelesene Zeilen prüfen und zuordnen", status: "werkzeug" },
  { path: "chat/qualitaet", title: "Chat-Qualität", text: "Wie gut der Scan den Chat liest", status: "werkzeug" },
  { path: "chat/namen", title: "Chat-Namen", text: "Gelesene Namen ohne Spieler", status: "werkzeug" },
  { path: "chat/fortschritte", title: "Chat-Fortschritte", text: "Fortschritte aus dem Chat zuordnen", status: "werkzeug" },
  { path: "praefixe", title: "Ingame-Präfixe", text: "Standards für Präfixe festlegen", status: "werkzeug" },
  { path: "namen", title: "Namen und Spitznamen", text: "Wie Spieler in Videotiteln genannt werden", status: "werkzeug" },
  { path: "fan-pruefung", title: "Fan-Kanäle prüfen", text: "Gefundene Fan-Kanäle bestätigen", status: "werkzeug" },
  { path: "youtube-pruefung", title: "YouTube prüfen", text: "Unsichere Videos zuordnen", status: "werkzeug" },
];
