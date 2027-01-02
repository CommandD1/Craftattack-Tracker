import prs from "./projectPrs.json";
// Projektverlauf für /vorschau/<key>/projekt: alle gemergten Pull Requests und Meilensteine des Rückblick-Projekts (~/craftattack-stats, eigenes Repo). Neue Meilensteine einfach anhängen.
export interface ProjectPr { at: string; pr: number; title: string }
export interface ProjectMilestone { at: string; title: string; text: string; area: "tracker" | "video" | "youtube" }

export const PROJECT_MILESTONES: ProjectMilestone[] = [
  { at: "2026-10-10T10:52", title: "Tracker startet", text: "Erste Abfrage von craftattack.one: Spieler, Online-Zeiten, Statistiken – ab jetzt jede Minute.", area: "tracker" },
  { at: "2026-10-24T12:00", title: "Heim-Tunnel", text: "craftattack.one sperrt Anfragen aus dem Rechenzentrum; der Tracker fragt seitdem über die eigene Heimleitung.", area: "tracker" },
  { at: "2026-11-01T00:00", title: "Todestag", text: "Nach dem 100.000-TNT-Event am 31.10. bricht die Prime-Time-Zuschauerzahl über Nacht um 94 % ein.", area: "tracker" },
  { at: "2026-11-09T12:00", title: "Rückblick-Projekt", text: "Eigenes Projekt für das Video „Das war CraftAttack in Stats“: Schnappschuss der Datenbank, Analysen, gerenderte Grafiken.", area: "video" },
  { at: "2026-11-11T12:00", title: "Vorschau-Bereich", text: "Versteckte Seiten zum Ausprobieren neuer Funktionen, bevor sie öffentlich werden.", area: "tracker" },
  { at: "2026-11-14T12:00", title: "VOD-Scan", text: "Alle Twitch-VODs der Teilnehmer: ein Bild alle 10 Sekunden, Ingame-Chat per Texterkennung, Voicechat-Köpfe per Skin-Abgleich.", area: "video" },
  { at: "2026-11-15T07:44", title: "Laptop hilft mit", text: "Ein zweiter Rechner scannt mit und übernimmt rund zwei Drittel der Arbeit.", area: "video" },
  { at: "2026-11-16T12:00", title: "Voicechat-Auswertung", text: "Wer war mit wem in einer Gruppe? Köpfe über die Reihenfolge der Liste bei anderen Streamern gefolgert.", area: "video" },
  { at: "2026-11-21T12:00", title: "Chat-Bereinigung", text: "Gleiche Zeilen aus mehreren Streams zusammengeführt und Spielern zugeordnet, Rest per Hand.", area: "video" },
  { at: "2026-11-24T20:12", title: "YouTube", text: "Uploads und Livestreams der Teilnehmer über die offizielle YouTube-Schnittstelle; YouTube-Streams als Ersatz für gelöschte Twitch-VODs.", area: "youtube" },
  { at: "2026-11-25T23:00", title: "Voicechat-Zeitstrahl", text: "Je Spieltag, wer mit wem in der Gruppe war; Konflikte zwischen den Listen zeigen falsch erkannte Köpfe, die sich per Klick korrigieren lassen.", area: "video" },
  { at: "2026-11-28T12:00", title: "Voicechat öffentlich", text: "Mehrheitsabgleich der Listen, dann Voicechat als neue Datenquelle: eigene Seite, Sitzungen als Ereignisse mit Sprung ins VOD, Abschnitt im Profil.", area: "video" },
  { at: "2026-11-29T12:00", title: "Zeitstrahl öffentlich", text: "Voicechat-Gruppen je Spieltag für alle, Farbe je Gruppe, Sprung ins VOD; Overlay-Fehlkalibrierungen einzelner VODs erkannt und neu gelesen.", area: "video" },
  { at: "2026-11-29T21:00", title: "Voicechat im Zeitstrahl", text: "Die Voicechat-Gruppen werden eine Ansicht des normalen Zeitstrahls (0–24 Uhr, Online-Zeit im Hintergrund, Klick ins VOD); der gewählte Spieler bleibt seitenübergreifend ausgewählt.", area: "tracker" },
  { at: "2026-12-13T08:30", title: "Treffpunkt", text: "Ein Spieltag als Animation: Köpfe auf einem Ring, Voicechat-Gruppen als Blasen, ganzer Tag vorausgeplant, live und AFK, Nachrichten im Twitch-Chat anderer Spieler als Besuch mit Sprechblase; nach Vorschau als „Wabern“ öffentlich unter Community.", area: "tracker" },
  { at: "2026-12-13T16:00", title: "Staffel-Rückblick", text: "CraftAttack 14 in Zahlen für alle unter /rueckblick; Treffpunkt mit Ingame-Chat, Raids und Höhepunkten; Dauergäste und Dauersender als Graph; Zuschauerchat-Archiv alle 6 Stunden.", area: "tracker" },
  { at: "2026-12-13T21:30", title: "Raid-Netz", text: "Alle Raids der Staffel als Netz auf einer zoombaren Zeitleiste unter /raids: zwei Knoten je Raid, Streams als Striche, kein Raid durch einen anderen Stream, Klick öffnet den Treffpunkt.", area: "tracker" },
  { at: "2026-12-14T12:00", title: "YouTube in Reitern", text: "Die lange YouTube-Seite wird zu Übersicht, Videos, Streams und Creator; neu: was gerade geschaut wird, wann Uploads besser laufen, wie schnell ein Video nach dem Stream erscheint, Likes und Kommentare; Reiter Fans mit Fan-Uploads je Teilnehmer und den meistkopierten Stream-Momenten (nur Summen).", area: "tracker" },
  { at: "2026-12-14T14:00", title: "Unterwegs", text: "Neuer Reiter neben der Weltkarte: Zeit je Dimension und Höhe, Strecken, Basen und Lieblingsorte, gemeinsame Orte und wer sich wo getroffen hat (aus Koordinaten-Nähe, nicht Voicechat); Netz mit ausgewogener Standardgewichtung.", area: "tracker" },
  { at: "2026-12-14T20:00", title: "Tode und Fortschritte", text: "Eigene Seiten /tode (Ursachen aus den Todesnachrichten, Monster, Spieler gegen Spieler, je Tag und Uhrzeit) und /fortschritte (wer zuerst, wie viele Spieler, seltene und offene, Rangliste, Baum je Spieler) im Hub Server.", area: "tracker" },
  { at: "2026-12-14T22:00", title: "Prognose", text: "Monte-Carlo-Simulation der Ranglisten (/prognose, Spielerprofil): vergangene Spieltage als Vorlage, neuere öfter, Wochentrend aller; Einstellungen täglich per Rückblick-Test gewählt.", area: "tracker" },
  { at: "2026-12-14T22:30", title: "Quiz (Vorschau)", text: "Quiz aus allen Daten (Ranglisten, Tode, Twitch, YouTube, Voicechat, Welt, Fortschritte): 12 Fragen leicht bis schwer, Zeit, Serie, 50:50-Joker.", area: "tracker" },
  { at: "2026-12-19T12:00", title: "Ingame-Präfixe (Vorschau)", text: "Präfixe vor den Namen im Ingame-Chat als feste Standards mit Minecraft-Farbe; verlesene Schreibweisen automatisch oder von Hand zugeordnet, Verlauf je Spieler über die ganze Staffel mit Zeiträumen von Hand.", area: "video" },
  { at: "2026-12-26T12:00", title: "Fünf Vorschauseiten öffentlich", text: "Baustellen-Karte, Gebiete, Gruppen-Entwicklung, Raid-Fluss und Gemeinsam gestreamt (Clips) aus der Vorschau an ihre Plätze unter Server, Community und Twitch.", area: "tracker" },
  { at: "2026-12-26T18:00", title: "Weltkarte mit Ebenen", text: "Baustellen und Gebiete (mit Bauplätzen vom 10.10.) als zuschaltbare Ebenen der Weltkarte statt eigener Seiten; Daten erst beim Einschalten geladen, Zeitraum und Spieler gemeinsam.", area: "tracker" },
  { at: "2026-12-29T12:00", title: "Zusammenhänge (Vorschau)", text: "Fünf Vorschauseiten: Gemeinsam-Linien eines Tages (Voicechat + Nähe), Anziehung (mitziehen, gemeinsam kommen, zusammen online, abstoßen – gegen die normalen Spielzeiten), Schichten der Verbindungsarten mit Lücken, Pendelströme auf der Weltkarte und Fortschritts-Pfade mit Abkürzungen.", area: "tracker" },
];

/** Aus Git erzeugt (scripts/pr-liste.mjs, in CI vor jedem Build) */
export const PROJECT_PRS: ProjectPr[] = prs;
