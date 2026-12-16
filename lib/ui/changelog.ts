/**
 * Neuerungen für Besucher (Seite /neuigkeiten, im Footer verlinkt).
 * Nur neue Auswertungen und Ansichten – keine Fehlerbehebungen, Feinschliff oder Technik im Hintergrund.
 * Neueste zuerst; `date` als TT.MM.
 */
export interface ChangelogEntry {
  date: string;
  title: string;
  text: string;
  href: string;
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    date: "16.12.",
    title: "Twitch-Regal",
    text: "Wer wen auf seiner Twitch-Startseite empfiehlt: Rangliste auf Twitch, im Profil bei den Verbindungen, gegenseitige Empfehlungen markiert.",
    href: "/twitch#tw-regal",
  },
  {
    date: "16.12.",
    title: "Twitch-Werbung geschätzt",
    text: "Grobe Spanne der Werbeeinnahmen aus den Zuschauerstunden, auf Twitch, in der Streamer-Tabelle und im Profil.",
    href: "/so-funktionierts#werbung",
  },
  {
    date: "16.12.",
    title: "Tabellen sortieren",
    text: "Spaltenkopf anklicken sortiert jede Tabelle, nochmal anklicken dreht um. Neu auf Twitch: Follower gesamt.",
    href: "/twitch",
  },
  {
    date: "16.12.",
    title: "Ein Tag, alle Seiten",
    text: "Zeitstrahl, Weltkarte, Ingame-Chat, Treffpunkt und die Treffen auf Unterwegs springen jetzt direkt zum selben Tag auf den anderen Seiten.",
    href: "/unterwegs#treffen",
  },
  {
    date: "16.12.",
    title: "Tode und Basen auf der Weltkarte",
    text: "Wo jemand gestorben ist und wo jemand wohnt, direkt auf der Karte. Von Profil, Ereignis, Tode-Seite und Unterwegs geht es mit einem Klick zur Stelle.",
    href: "/weltkarte?tode=1",
  },
  {
    date: "15.12.",
    title: "Gemeinsam gestreamt ab Staffelbeginn",
    text: "Vor dem 13.11. aus Clips geschätzt: Jeder Clip zeigt, wer gerade mitstreamt. Schraffiert in Profil und Zeitstrahl, zählt bei Verbindungen mit.",
    href: "/zeitstrahl?ansicht=gemeinsam&tag=2026-10-20",
  },
  {
    date: "15.12.",
    title: "Tagesquiz",
    text: "Jeden Tag 12 neue Fragen, für alle gleich. Ergebnis als Kästchen teilen und Tage in Folge sammeln.",
    href: "/quiz",
  },
  {
    date: "15.12.",
    title: "Diabank",
    text: "Die Diamanten-Zahl ist der Kontostand der Diabank, kein Abbau. Überall so benannt.",
    href: "/bestenlisten",
  },
  {
    date: "15.12.",
    title: "Quiz",
    text: "Wie gut kennst du CraftAttack 14? Zahlen schätzen, zuordnen, sortieren und den Ausreißer finden – alles aus echten Daten des Trackers.",
    href: "/quiz",
  },
  {
    date: "15.12.",
    title: "Seite für jeden Fortschritt",
    text: "Jeder Fortschritt im Baum ist anklickbar: wer ihn hat, ob laut Feed, Event-Rangliste, Ingame-Chat, abgeleitet oder nur vermutet, mit Ereignis. Der Baum steht jetzt auch auf der Fortschritte-Seite.",
    href: "/fortschritte",
  },
  {
    date: "14.12.",
    title: "Gemeinsam gestreamt",
    text: "Wer mit wem über „Gemeinsam streamen“ live war: neue Verbindungsart, eigener Abschnitt im Spielerprofil und Ansicht im Zeitstrahl.",
    href: "/zeitstrahl?ansicht=gemeinsam",
  },
  {
    date: "14.12.",
    title: "Weltkarte ohne Verzögerung",
    text: "Positionen, Landschaft und Waypoints erscheinen jetzt ohne die bisherigen 14 Tage Wartezeit – sie waren ja im Stream zu sehen.",
    href: "/weltkarte",
  },
  {
    date: "14.12.",
    title: "Prognose für alle Werte, auch in den Bestenlisten",
    text: "Die Prognose rechnet jetzt auch Sprünge, Truhen, Handel, Fische und alle anderen Zusatzwerte. In den Bestenlisten zeigt ▲ oder ▼ mit Datum, wann jemand wahrscheinlich einen Platz gewinnt oder verliert.",
    href: "/bestenlisten",
  },
  {
    date: "14.12.",
    title: "Tode und Fortschritte aus dem Ingame-Chat",
    text: "Tode, die der Feed nicht gemeldet hat, bekommen ihre Ursache jetzt aus dem Ingame-Chat der Stream-Aufnahmen (markiert mit „Chat“). Fortschritte aus dem Chat erscheinen auch als Ereignisse.",
    href: "/tode",
  },
  {
    date: "14.12.",
    title: "Prognose",
    text: "Wann steigt wer einen Platz auf, wann wird jemand Erster? Eine Simulation der nächsten 60 Tage für alle neun Ranglisten, nach dem, wie viel und wie jeder zuletzt gespielt hat, mit Datum, Bereich und Wahrscheinlichkeit. Dazu ein Abschnitt auf jeder Spielerseite.",
    href: "/prognose",
  },
  {
    date: "14.12.",
    title: "Fortschritte",
    text: "Alle Minecraft-Fortschritte auf einer Seite: wer welchen zuerst hatte, wie viele Spieler ihn haben, die seltensten, die noch offenen, der Verlauf je Tag und die Rangliste. Mit Spielerauswahl und dem Fortschrittsbaum des Spielers.",
    href: "/fortschritte",
  },
  {
    date: "14.12.",
    title: "Tode",
    text: "Wie auf CraftAttack gestorben wird: Ursachen aus den Todesnachrichten, die tödlichsten Monster, wer wen getötet hat und mit welcher Waffe, Tode je Tag und Uhrzeit, je Spieler und die letzten Tode mit VOD-Link.",
    href: "/tode",
  },
  {
    date: "14.12.",
    title: "Unterwegs",
    text: "Neuer Reiter neben der Weltkarte: wie viel Zeit jeder Spieler in Oberwelt, Nether und End verbringt, wie tief oder hoch, wie weit er läuft, wo seine Basis liegt, wer am nächsten wohnt und wer sich wo getroffen hat. Mit Karte, Spielerauswahl und wie die Weltkarte 14 Tage verzögert.",
    href: "/unterwegs",
  },
  {
    date: "13.12.",
    title: "Staffel-Rückblick",
    text: "CraftAttack 14 in Zahlen: Spielzeit, Diamanten und Tode aller Spieler, der Verlauf Tag für Tag mit dem stärksten Tag, die Spitzenreiter, Twitch, Raids, Voicechat und Ingame-Chat. Auf der Startseite verlinkt.",
    href: "/rueckblick",
  },
  {
    date: "13.12.",
    title: "Treffpunkt",
    text: "Ein Tag auf CraftAttack zum Zuschauen: Köpfe kommen online, finden sich im Voicechat zu Blasen zusammen und laufen hinüber, wenn sie einem anderen Spieler in seinen Twitch-Chat schreiben. Lila Rahmen = live, blass = AFK. Mit Fokus auf einen Spieler, seiner Tagesleiste und Sprung ins VOD; am Tagesende geht es nahtlos weiter. Dazu Ingame-Chat als grüne Blasen, Raids als fliegende Zuschauer, Marken für die Höhepunkte des Tages und Links auf einen bestimmten Moment.",
    href: "/treffpunkt",
  },
  {
    date: "11.12.",
    title: "Weltkarte",
    text: "Wo auf CraftAttack gespielt wurde: Heatmap, Wege und Zeitraffer für Oberwelt, Nether und End, gelesen aus den Koordinaten unter der Minimap in den Streams. Positionen erscheinen erst nach 14 Tagen. Auf jeder Spielerseite führt ein Knopf zu seinen Wegen.",
    href: "/weltkarte",
  },
  {
    date: "11.12.",
    title: "Ingame-Chat",
    text: "Was sich die Spieler in den Minecraft-Chat geschrieben haben, aus den Streams gelesen: der Insider „liege wie“ mit Wellen und Rangliste, und der Chat jedes Tages im Minecraft-Look mit Toden, Fortschritten und Sprung ins VOD. Dazu ein neuer Abschnitt auf jeder Spielerseite.",
    href: "/ingame-chat",
  },
  {
    date: "07.12.",
    title: "YouTube: geschätzte Einnahmen",
    text: "Die YouTube-Seite schätzt jetzt die Werbeeinnahmen der CraftAttack-Uploads aus Aufrufen, Länge und Jahreszeit, geeicht an den Zahlen, die Trymacs für seine Kanäle veröffentlicht hat – für alle oder einen Creator.",
    href: "/youtube/creator#yt-einnahmen",
  },
  {
    date: "02.12.",
    title: "Twitch-Clips",
    text: "Neuer Reiter unter Twitch: die meistgeclippten Momente (nach Zahl der verschiedenen Clipper), Momente, die auf mehreren Streams gleichzeitig geclippt wurden, Streamer nach Clippern und die fleißigsten Clipper – für alle oder einen Streamer.",
    href: "/twitch/clips",
  },
  {
    date: "01.12.",
    title: "Twitch: einzelne Tage öffnen",
    text: "Im Diagramm „Stream-Stunden je Tag“ öffnet ein Klick auf einen Tag seine Stunden und Streams, für alle oder einen Streamer. Zuschauer in Tracker-Lücken werden jetzt aus dem Schnitt des Streamers geschätzt und mit „≈“ bzw. hohlem Punkt gekennzeichnet.",
    href: "/twitch#tw-tage",
  },
  {
    date: "30.11.",
    title: "Bestenlisten nach Quelle, Statistik und Events je Spieler",
    text: "Die Bestenlisten lassen sich nach Server, Twitch und YouTube filtern und haben neue Listen: Stream-Stunden auf dem Server, Zuschauerstunden, geschätzte Einnahmen, YouTube-Aufrufe und CraftAttack-Uploads. Statistik und Events haben eine Spielerauswahl: eigene Verläufe und Rekorde bzw. die Events, bei denen jemand dabei war. Die Kennzahlen auf Twitch und YouTube führen per Klick zur passenden Liste.",
    href: "/bestenlisten?quelle=twitch",
  },
  {
    date: "30.11.",
    title: "Neue Navigation",
    text: "Oben stehen jetzt sechs Bereiche: Chronik (Heute, Ereignisse, Zeitstrahl, Graph), Spieler (mit Bestenlisten und Vergleich) und je einer für Server, Twitch, YouTube und Community – in denselben Farben wie die Abschnitte auf der Spielerseite. Zuschauer und Raids stehen unter Twitch. Alle Adressen bleiben gleich.",
    href: "/",
  },
  {
    date: "30.11.",
    title: "Spielerseite nach Quellen",
    text: "Das Spielerprofil ist jetzt nach Quellen geordnet: Server, Twitch, YouTube und Community, jede mit eigener Farbe und Links auf die passenden Seiten. Oben zeigen vier Kacheln das Wichtigste je Quelle und springen zum Abschnitt; am Ende steht die Chronik mit Sessions, Streams und Ereignissen.",
    href: "/spieler",
  },
  {
    date: "30.11.",
    title: "Twitch",
    text: "Eigene Seite unter „Jetzt“ statt „Live“: wer gerade streamt, Stream-Stunden je Tag auf dem Server und daneben, Ø Zuschauer, wann gestreamt wird, alle Streamer im Vergleich mit Zuschauerstunden, Subs und Einnahmen, die größten Streams mit VOD, Verläufe und Rekorde. Mit Spielerauswahl für die Einzelansicht. Die Statistik zeigt dafür nur noch den Server.",
    href: "/twitch",
  },
  {
    date: "30.11.",
    title: "Abozuwachs auf YouTube",
    text: "Die YouTube-Seite zeigt jetzt, wie viele Abonnenten die Kanäle je Monat dazubekamen: Oktober und November gegen den Schnitt von April bis September, für alle oder je Spieler und Kanal.",
    href: "/youtube/creator#yt-abos",
  },
  {
    date: "30.11.",
    title: "YouTube",
    text: "Eigene Seite unter „Jetzt“: Uploads je Tag neben Twitch, Aufrufe, die meistgesehenen Videos, alle Creator im Vergleich, Formate, wann hochgeladen wird, Länge gegen Aufrufe, wer wen im Titel nennt, ob sich CraftAttack auf YouTube lohnt und die Live-Zeit auf beiden Plattformen. Mit Spielerauswahl für die Einzelansicht.",
    href: "/youtube",
  },
  {
    date: "30.11.",
    title: "Mindestwerte je Art in Verbindungen",
    text: "Unter Filter gibt es jetzt für jede Art einen eigenen Mindestwert: etwa Voicechat erst ab einer Stunde gemeinsam, Raids erst ab dreien oder Chat ab 20 Nachrichten. Was darunter liegt, zählt für das Paar nicht, die anderen Arten schon. Die Mindeststärke steht am Ende und lässt sich feiner einstellen.",
    href: "/verbindungen",
  },
  {
    date: "29.11.",
    title: "Voicechat im Zeitstrahl",
    text: "Der Zeitstrahl hat eine zweite Ansicht: Voicechat. Je Tag, wer wann mit wem in einer Gruppe war, jede Gruppe in ihrer eigenen Farbe, dahinter blass die Zeit auf dem Server. Tooltip zeigt die Gruppe, ein Klick öffnet das VOD an der Stelle. Ein gewählter Spieler bleibt auf Zeitstrahl, Verbindungen und Zuschauer ausgewählt.",
    href: "/zeitstrahl?ansicht=voicechat",
  },
  {
    date: "28.11.",
    title: "Voicechat",
    text: "Wer war mit wem im Voicechat? Aus den Gruppenlisten von Simple Voice Chat in den Stream-Aufnahmen: eigene Seite mit Paaren, Gruppen und Zeiten, Voicechat-Sitzungen und „zum ersten Mal zusammen“ als Ereignisse (mit Sprung ins VOD), ein neuer Abschnitt auf jeder Spielerseite und die gemeinsame Zeit als eigene Art in Verbindungen, Gruppen und im Spielervergleich.",
    href: "/voicechat",
  },
  {
    date: "24.11.",
    title: "YouTube",
    text: "Eigene Ereignisse für YouTube-Videos, -Shorts und YouTube-Livestreams (Live an/aus) zu CraftAttack 14 und auf jeder Spielerseite die YouTube-Zahlen samt Live-Zeit. YouTube-Livestreams springen ein, wo es kein Twitch-VOD (mehr) gibt: roter Balken im Zeitstrahl und Ereignisse mit Sprung an die Stelle im YouTube-Livestream.",
    href: "/ereignisse?g=youtube",
  },
  {
    date: "24.11.",
    title: "Spielervergleich",
    text: "Zwei Spieler Kopf an Kopf: Statistiken, Rhythmus, gemeinsame Freunde, Zuschauer und wer beide verbindet. Im Profil über „Vergleichen“, in Verbindungen und Zuschauern über ⇄.",
    href: "/vergleich",
  },
  {
    date: "22.11.",
    title: "Standard: nur CraftAttack",
    text: "Ereignisse, Profile, Verbindungen, Zuschauer und Raids zeigen Twitch-Daten nur noch aus Streams auf dem Server. „Alles“ zeigt auch den Rest. Fehlen Minecraft-Daten (Tracker-Lücke), zählt ein Stream mit „CraftAttack“ im Titel.",
    href: "/ereignisse",
  },
  {
    date: "17.11.",
    title: "Filter „Nur CraftAttack“",
    text: "Verbindungen, Zuschauer und Raids zählen auf Wunsch nur, was passierte, während einer oder beide auf dem Server waren.",
    href: "/verbindungen?ca=beide",
  },
  {
    date: "15.11.",
    title: "Eigene Seite für jedes Ereignis",
    text: "Ein Ereignis anklicken: Verlauf, Auslöser, Zusammenhänge und wer es noch geschafft hat.",
    href: "/ereignisse",
  },
  {
    date: "15.11.",
    title: "Raids: Wer raidet wen?",
    text: "Wer wen wie oft raidet, mit wie vielen Zuschauern, und wen man hätte raiden können.",
    href: "/raids",
  },
  {
    date: "06.11.",
    title: "Staffel-Rückblick je Spieler",
    text: "Die Staffel eines Spielers in Zahlen, im Profil über „Staffel-Rückblick“.",
    href: "/spieler",
  },
  {
    date: "06.11.",
    title: "Spielertypen",
    text: "Wann jemand spielt (Spielrhythmus) und welchem Typ das entspricht.",
    href: "/spielertypen",
  },
  {
    date: "05.11.",
    title: "Graph: VOD an der Stelle öffnen",
    text: "Im Graphen auf einen Zeitpunkt klicken und das passende VOD öffnen.",
    href: "/graph?metric=viewers",
  },
  {
    date: "05.11.",
    title: "Verbindungen: Netz, Distanz und Gruppen",
    text: "Alles auf einer Seite; wer wem am nächsten steht und wer eine Gruppe bildet.",
    href: "/verbindungen?ansicht=distanz",
  },
  {
    date: "03.11.",
    title: "Zuschauerwanderung",
    text: "Wohin Zuschauer gehen, wenn ein Stream endet oder raidet – je Tag, Staffel und Streamer.",
    href: "/zuschauer",
  },
  {
    date: "03.11.",
    title: "Fortschritte wie im Spiel",
    text: "Im Profil als Baum: geschafft, vermutet und was noch fehlt.",
    href: "/spieler",
  },
  {
    date: "02.11.",
    title: "Gruppen als Gebiete",
    text: "Gruppen im Netz als farbige Flächen, auch im Verlauf der Staffel.",
    href: "/verbindungen?gruppen=1",
  },
  {
    date: "02.11.",
    title: "Graph: Wer steckt dahinter?",
    text: "Klick in den Graphen zeigt, welche Spieler und Ereignisse eine Veränderung ausgelöst haben.",
    href: "/graph?metric=onlineCount&zeit=3d",
  },
  {
    date: "01.11.",
    title: "Top-Clips",
    text: "Die meistgesehenen Clips auf der Übersicht und im Profil.",
    href: "/ereignisse?t=clip",
  },
  {
    date: "31.10.",
    title: "Gruppen mit Anführer, Kern und Rand",
    text: "Wer eine Gruppe anführt, wer zum Kern gehört und warum jemand dazuzählt.",
    href: "/verbindungen?gruppen=1",
  },
  {
    date: "29.10.",
    title: "Twitch-Einnahmen (geschätzt)",
    text: "Aus Abos und Bits auf dem Server, je Spieler und gesamt.",
    href: "/graph?metric=twitchEarnings&zeit=alle",
  },
  {
    date: "27.10.",
    title: "Graph: Tagesverlauf",
    text: "Alle Tage übereinander auf 0–24 Uhr, für jede Kennzahl.",
    href: "/graph?metric=onlineCount&zeit=7d&ansicht=tag",
  },
  {
    date: "25.10.",
    title: "Bits und Cheers",
    text: "Cheers in den Streams als Kennzahl und Bestenliste.",
    href: "/graph?metric=twitchBits&zeit=alle",
  },
  {
    date: "24.10.",
    title: "Verbindungen",
    text: "Netz aus Raids, geteilten Chats, Titeln und Chat-Nachrichten.",
    href: "/verbindungen",
  },
  {
    date: "22.10.",
    title: "Graph-Seite",
    text: "Beliebige Kennzahlen, Ränge und Items für beliebige Spieler vergleichen.",
    href: "/graph",
  },
  {
    date: "22.10.",
    title: "Mehr Bestenlisten",
    text: "Nach Rubriken sortiert, 17 neue Listen und einzelne Blöcke und Mobs.",
    href: "/bestenlisten",
  },
  {
    date: "22.10.",
    title: "Tageshighlights im Profil",
    text: "Die wichtigsten Momente eines Spielers an jedem Tag.",
    href: "/spieler",
  },
  {
    date: "21.10.",
    title: "Rang-Verlauf und Chat im Profil",
    text: "Platz in jeder Bestenliste über die Zeit und mit wem ein Spieler chattet.",
    href: "/spieler",
  },
  {
    date: "12.10.",
    title: "Twitch-Abos",
    text: "Abos, Resubs und Geschenk-Abos aus dem Chat, mit eigener Bestenliste.",
    href: "/bestenlisten?liste=twitchSubs",
  },
  {
    date: "11.10.",
    title: "Zeitstrahl und Zeitraffer",
    text: "Wer wann online war, und ein ganzer Tag zum Abspielen.",
    href: "/zeitstrahl",
  },
];
