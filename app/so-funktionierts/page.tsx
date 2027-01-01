import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import Link from "next/link";
import type { Metadata } from "next";
import { EstimateExplainer } from "@/components/Estimates";
import { ESTIMATE } from "@/lib/core/estimateMode";

export const metadata: Metadata = { title: "So funktioniert’s" };

/** Abschnitte der Seite; der Schlüssel ist der Anker, auf den andere Seiten verlinken (/so-funktionierts#…) */
const SECTIONS = [
  { id: "quellen", title: "Woher die Daten kommen" },
  { id: "ereignisse", title: "Ereignisse" },
  { id: "afk", title: "AFK und Farmen" },
  { id: "bestenlisten", title: "Bestenlisten" },
  { id: "profil", title: "Spielerprofil" },
  { id: "twitch", title: "Twitch" },
  { id: "voicechat", title: "Voicechat" },
  { id: "ingame-chat", title: "Ingame-Chat" },
  { id: "treffpunkt", title: "Treffpunkt" },
  { id: "weltkarte", title: "Weltkarte" },
  { id: "zeitstrahl", title: "Zeitstrahl und Statistik" },
  { id: "grenzen", title: "Grenzen" },
] as const;

/** Erklärt, woher die Zahlen kommen und wie sie berechnet werden – statt langer Texte auf jeder Seite. */
export default function HowItWorks() {
  return (
    <>
      <PageHead eyebrow="Hinter den Zahlen" title="So funktioniert’s">
        <p>Woher der Tracker seine Daten hat, wie oft er fragt und wie daraus Ereignisse, Bestenlisten und Graphen werden.</p>
      </PageHead>

      <Section tone="paper" tight>
        <div className="how">
        <nav aria-label="Inhalt">
          <ul className="filters">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a className="tag" data-tone="white" href={`#${s.id}`}>
                  {s.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        {ESTIMATE && <EstimateExplainer />}

        <section className="box how__section" data-tone="white" id="quellen" aria-labelledby="quellen-h">
          <h2 className="t-3" id="quellen-h">
            Woher die Daten kommen
          </h2>
          <dl className="how__facts">
            <dt>Server-Stand</dt>
            <dd>
              <a href="https://craftattack.one/api/stats" target="_blank" rel="noopener">
                craftattack.one/api/stats
              </a>{" "}
              in zufälligen Abständen von 45 bis 75 Sekunden: wer online ist, wer live ist, die offiziellen Top 10 und die Server-Summen.
            </dd>
            <dt>Spielerprofile</dt>
            <dd>
              <code>/api/player/&lt;id&gt;</code> für alle, die gerade online sind oder es beim vorigen Abruf waren: alle Werte mit Rang unter allen Teilnehmenden,
              die eigenen Top 10 an Blöcken, Mobs und Tieren und die letzten Erfolge und Tode. Höchstens 80 Profile pro Abruf mit mindestens einer halben Sekunde
              Abstand; offline ändert sich nichts, deshalb wird dann nicht gefragt.
            </dd>
            <dt>Feed</dt>
            <dd>
              <code>/api/feed</code>: die letzten zehn Erfolge und Tode des ganzen Servers. Was dort zwischen zwei Abrufen herausrutscht, kommt über die
              Spielerprofile trotzdem an.
            </dd>
            <dt>Events</dt>
            <dd>
              Die offiziellen Termine von{" "}
              <a href="https://craftattack.one/events/" target="_blank" rel="noopener">
                craftattack.one/events
              </a>
              , stündlich abgeglichen, samt Teilnehmern.
            </dd>
            <dt>Twitch</dt>
            <dd>Live-Status, Zuschauer, Follower und VODs über die Twitch-API, Chat und Abos über den Twitch-Chat (siehe <a href="#twitch">Twitch</a>).</dd>
            <dt>Voicechat</dt>
            <dd>Gelesen aus den Stream-Aufnahmen: die Gruppenliste von Simple Voice Chat am Bildschirmrand (siehe <a href="#voicechat">Voicechat</a>).</dd>
          </dl>
          <p className="how__note">
            Sperrt Cloudflare den Zugriff (Challenge, HTTP 403/429), pausiert der Tracker mindestens fünf Minuten und verlängert die Pause bei wiederholten Sperren
            bis auf sechs Stunden. Er versucht nie, Schutzmaßnahmen zu umgehen.
          </p>
        </section>

        <section className="box how__section" data-tone="white" id="ereignisse" aria-labelledby="ereignisse-h">
          <h2 className="t-3" id="ereignisse-h">
            Ereignisse
          </h2>
          <p>Bei jedem Abruf vergleicht der Tracker den neuen Stand mit dem alten. Jede Änderung wird ein Ereignis mit Zeitstempel.</p>
          <dl className="how__facts">
            <dt>Join, Leave</dt>
            <dd>Aus der Online-Liste, mit Dauer der Session. „Neu“ heißt: der Spieler taucht zum ersten Mal auf, seit der Tracker läuft.</dd>
            <dt>Zähler</dt>
            <dd>Diabank, Blöcke, Mobs, Strecke, Schaden, Totems, Essen: Anstieg in den Top 10 oder im Spielerprofil. Kleine Schritte bei Essen und Schaden werden ausgeblendet.</dd>
            <dt>Tode</dt>
            <dd>
              Gezählt über den Todeszähler. Nachricht und Mörder kommen aus Feed und Spielerprofil. Ein Tod, den keinem Spieler zugeordnet werden kann, wartet zehn
              Minuten auf die Einzelstatistik; war in der Zeit genau ein Spieler ohne Profil online, bekommt er ihn per Ausschluss.
            </dd>
            <dt>Erfolge</dt>
            <dd>Aus Feed und Spielerprofilen, auch rückwirkend aus der Zeit vor dem Tracker-Start.</dd>
            <dt>Highlights</dt>
            <dd>Meilensteine (z. B. 64 Diamanten auf der Diabank, 10.000 Blöcke), Aufstieg in die Top 3 einer Liste und neue Rekorde (Spieler online, Streams live, Zuschauer).</dd>
          </dl>
        </section>

        <section className="box how__section" data-tone="white" id="afk" aria-labelledby="afk-h">
          <h2 className="t-3" id="afk-h">
            AFK und Farmen
          </h2>
          <p>
            AFK-Zeiten kommen vom Server: Er zählt einen Spieler nach 5 Minuten ohne Bewegung als AFK, rechnet diese 5 Minuten rückwirkend dazu und hält
            solange die Spielzeit an. Der Tracker liest diesen Zähler jede Minute und leitet daraus die AFK-Phasen ab. Nur wo er fehlt (Abfrage
            fehlgeschlagen, ältere Daten), schätzt der Tracker selbst: online, aber die gelaufene Strecke steigt 5 Minuten nicht – gegen den Server-Zähler
            abgeglichen trifft das rund 97 % der AFK-Zeit. Sterben während AFK trotzdem mindestens zehn Mobs oder fallen zehn Blöcke pro Minute, ist dieser
            Teil eine AFK-Farm; sinkt die Rate darunter, ist es wieder normales AFK.
          </p>
        </section>

        <section className="box how__section" data-tone="white" id="bestenlisten" aria-labelledby="bestenlisten-h">
          <h2 className="t-3" id="bestenlisten-h">
            Bestenlisten
          </h2>
          <dl className="how__facts">
            <dt>Hauptlisten</dt>
            <dd>
              Die API zeigt nur zehn Namen pro Liste. Der Tracker merkt sich jeden, der dort oder in einem Profil je aufgetaucht ist, mit seinem letzten bekannten Wert –
              der echte Wert kann inzwischen höher sein.
            </dd>
            <dt>Dauerzocker</dt>
            <dd>Außerhalb der Top 10 „geschätzt“ (letzter API-Wert plus seitdem gemessene Online-Zeit) oder „Tracker“ (seit Tracker-Start gemessene Online-Zeit).</dd>
            <dt>Vom Tracker gemessen</dt>
            <dd>„Dauergäste“ (Online-Zeit), „Standbilder“ (AFK) und die AFK-Farmer – für alle Spieler, seit Tracker-Start.</dd>
            <dt>Weitere Werte</dt>
            <dd>Sprünge, platzierte Blöcke, Handel und alles Weitere aus den Spielerprofilen, für jeden Spieler, den der Tracker schon abgefragt hat.</dd>
            <dt>Einzeln</dt>
            <dd>Einzelne Blöcke, Mobs und Tiere aus den eigenen Top 10 der Spieler – wer etwas nicht in seinen Top 10 hat, fehlt in dieser Liste.</dd>
            <dt>Vielfalt</dt>
            <dd>Gesamtwert ohne die eigenen Top 10: wer viel Verschiedenes abbaut, baut oder erledigt.</dd>
            <dt>▲▼</dt>
            <dd>Bewegung gegenüber dem gewählten Zeitpunkt, berechnet aus dem gespeicherten Verlauf. „neu“ heißt: damals noch nicht in der Liste.</dd>
          </dl>
        </section>

        <section className="box how__section" data-tone="white" id="profil" aria-labelledby="profil-h">
          <h2 className="t-3" id="profil-h">
            Spielerprofil
          </h2>
          <dl className="how__facts">
            <dt>Werte und Ränge</dt>
            <dd>
              Aus dem Spielerprofil der API: solange der Spieler online ist, jede Minute neu, sonst höchstens alle 15 Minuten. „Platz“ und #-Zahlen sind der Rang
              laut API unter allen Teilnehmenden (Gold: Top 3); ein Klick öffnet die Bestenliste. Schaden steht in Herzen (Rohwert ÷ 20).
            </dd>
            <dt>Verlauf</dt>
            <dd>Hauptwerte bei jedem Abruf, weitere Werte alle fünf Minuten, die Top-Listen bei jeder Änderung. Der Rang-Verlauf wird alle 30 Minuten neu berechnet.</dd>
            <dt>Pro Online-Stunde</dt>
            <dd>Zuwachs seit Tracker-Start geteilt durch die gemessene Online-Zeit, daneben der Durchschnitt des Servers.</dd>
            <dt>Tageshighlights</dt>
            <dd>
              Die Momente, die der Spieler selbst erzählen würde: schwere Erfolge, andere Spieler erledigt oder von ihnen erledigt, Führung in einer Liste, Rekorde,
              große Einzahlungen auf die Diabank, Raids. Normale Zähler sind nie Highlights, sie stehen in der Tagesbilanz.
            </dd>
          </dl>
        </section>

        <section className="box how__section" data-tone="white" id="twitch" aria-labelledby="twitch-h">
          <h2 className="t-3" id="twitch-h">
            Twitch
          </h2>
          <dl className="how__facts">
            <dt>Live</dt>
            <dd>Live-Status und Zuschauer aller bekannten Kanäle direkt von Twitch. Startet ein Stream neu, während der Tracker nicht hinsieht, erkennt er es am neuen Startzeitpunkt.</dd>
            <dt>Fanmagnet</dt>
            <dd>Neue Follower zählen nur zwischen zwei aufeinanderfolgenden Messungen (jede Minute), bei denen der Streamer auf dem Server war. Mehr als 20 pro Minute werden ein Ereignis.</dd>
            <dt>Subs</dt>
            <dd>Aus dem Twitch-Chat, nur wenn der Streamer beim Eingang auf dem Server online war (AFK zählt mit), seit Beginn der Chat-Erfassung.</dd>
            <dt>Chat</dt>
            <dd>Nachrichten eines Spielers im Chat eines anderen, höchstens die letzten 10.000. Im geteilten Chat (Stream Together) zählt jede Nachricht einmal.</dd>
            <dt>VODs</dt>
            <dd>Tode, Streams und Chat-Nachrichten während eines Streams verlinken die Stelle im VOD – sobald Twitch das VOD kennt.</dd>
            <dt id="werbung">Werbung</dt>
            <dd>
              Nicht messbar, nur grob geschätzt aus den Zuschauerstunden auf dem Server: 3 Minuten Werbung je Stunde, 50–75 % der Zuschauer sehen sie,
              1,50–4 € je 1.000 Spots für den Streamer. Daher die breite Spanne; Sonderverträge und Sponsoren fehlen.
            </dd>
          </dl>
        </section>

        <section className="box how__section" data-tone="white" id="voicechat" aria-labelledby="voicechat-h">
          <h2 className="t-3" id="voicechat-h">
            Voicechat
          </h2>
          <p>
            Die API verrät nicht, wer mit wem spricht. Viele Streamer zeigen aber die Gruppenliste von Simple Voice Chat im Bild: Köpfe der Spieler in ihrer
            Gruppe. Diese Liste wird aus den Twitch-VODs gelesen, ein Bild alle 10 Sekunden, nur solange der Streamer auf dem Server und nicht AFK war.
          </p>
          <dl className="how__facts">
            <dt>Köpfe</dt>
            <dd>
              Jeder Kopf wird mit den Skins der Spieler verglichen. Wer nicht sicher passt, wird über die Reihenfolge gefolgert: Alle in einer Gruppe sehen dieselben
              Spieler, also hilft die Liste eines anderen Streamers zur selben Zeit. Widersprechen sich Streamer, entscheidet die Mehrheit; bleibt es unklar, zählt
              die Stelle nicht.
            </dd>
            <dt>Zeiten</dt>
            <dd>
              Eine Gruppe, die mehrere Streamer gleichzeitig zeigen, zählt nur einmal. Zu sehen ist nur, was ein gescannter Streamer im Bild hatte: Gruppen ohne
              Streamer, Zeiten mit ausgeblendeter Liste und Streams ohne VOD fehlen. Die echten Zeiten sind also eher länger.
            </dd>
            <dt>Sitzungen</dt>
            <dd>
              Ein Spieler, der ohne Pause von mehr als drei Minuten in einer Gruppe ist, mindestens zehn Minuten lang. Mitspieler sind alle, die mindestens drei
              Minuten und 15 % der Sitzung dabei waren. „Zum ersten Mal zusammen“ gibt es für Paare ab einer Stunde gemeinsamer Zeit.
            </dd>
            <dt>Zeitstrahl, Ansicht Voicechat</dt>
            <dd>
              Je Minute bilden die Listen, die sich mehr gleichen als unterscheiden, eine Gruppe. Eine Gruppe behält ihre Farbe, solange sie ungefähr dieselbe bleibt
              oder sich nach einer Pause von höchstens 30 Minuten fast gleich neu bildet; erst eine neue Gruppe bekommt die nächste Farbe. Strittige Minuten fehlen. Der Tag
              läuft wie im übrigen Zeitstrahl von 0 bis 24 Uhr; blass im Hintergrund steht die Zeit auf dem Server. Wer in einer Gruppe ist,
              muss auf dem Server sein: Listen aus Streams, deren Streamer gerade nicht auf CraftAttack war (z. B. auf einem anderen Server mit
              Simple Voice Chat), zählen nicht, ein Kopf darf nur Spielern zugeordnet werden, die da online waren, und gezeigt wird nur Zeit
              innerhalb einer Sitzung. Ausnahme sind Tracker-Aussetzer (schraffiert), in denen keine Serverdaten vorliegen.
            </dd>
            <dt>Spricht</dt>
            <dd>Anteil der Bilder mit weißem Rahmen um den Kopf (Mikro aktiv), „hört nicht zu“: durchgestrichener Lautsprecher am Kopf.</dd>
            <dt>Verbindungen</dt>
            <dd>
              Die gemeinsame Zeit ist eine eigene Art im <Link href="/verbindungen">Netz</Link>: 1 Stunde zusammen in einer Gruppe = 0,12 Punkte, für beide gleich,
              per Regler anders gewichtbar.
            </dd>
          </dl>
          <p className="how__note">
            Neue VODs werden täglich gelesen, die Auswertung stündlich aktualisiert. Einzelne Köpfe können falsch erkannt sein, vor allem bei ähnlichen Skins.
          </p>
        </section>

        <section className="box how__section" data-tone="white" id="ingame-chat" aria-labelledby="ingame-chat-h">
          <h2 className="t-3" id="ingame-chat-h">
            Ingame-Chat
          </h2>
          <p>
            Der Minecraft-Chat ist für alle auf dem Server gleich, steht also in vielen Streams zugleich im Bild. Er wird aus denselben VOD-Bildern gelesen wie der
            Voicechat, mit einer eigenen Texterkennung für die Minecraft-Schrift.
          </p>
          <dl className="how__facts">
            <dt>Zusammenfassen</dt>
            <dd>
              Lesungen derselben Zeile aus verschiedenen Streams werden zu einer Nachricht zusammengefasst; der Text ist die Lesung, die den anderen am meisten gleicht.
              Steht eine alte Zeile lange im Bild (offener Chat), zählt sie nur einmal.
            </dd>
            <dt>Was gezeigt wird</dt>
            <dd>
              Nur Nachrichten, die mindestens zweimal gelesen wurden, deren Absender sicher ist und deren Wörter zu mindestens 80 % auch sonst im Chat vorkommen. Ohne
              Beleidigungen, Links, Kontaktdaten und Koordinaten. Tode und Fortschritte kommen vom Server-Feed, fehlende aus dem Chat.
            </dd>
            <dt>„liege wie“</dt>
            <dd>
              Die Bitte im Chat, sich ins Bett zu legen, damit die Nacht übersprungen werden kann. Gezählt mit allen Lesefehlern („liege uie“, „leige wie“) und „lay like“. Eine Welle sind Nachrichten mit höchstens drei Minuten Abstand. Abgänge kommen
              vom Tracker.
            </dd>
            <dt>VOD-Links</dt>
            <dd>Zuerst der Stream des Absenders, sonst ein anderer. Twitch löscht Aufnahmen nach etwa 60 Tagen; dann fällt der Link weg.</dd>
          </dl>
          <p className="how__note">Fehlt eine Nachricht, war sie in keinem gelesenen Stream zu sehen oder zu schlecht lesbar. Falsch gelesene lassen sich mit der Fahne melden.</p>
        </section>

        <section className="box how__section" data-tone="white" id="treffpunkt" aria-labelledby="treffpunkt-h">
          <h2 className="t-3" id="treffpunkt-h">
            Treffpunkt
          </h2>
          <p>
            Ein Tag von 0 bis 24 Uhr als Animation. Online-Zeiten kommen vom Tracker, die Gruppen aus der <a href="#voicechat">Voicechat</a>-Auswertung (dieselben
            Gruppen und Farben wie im Zeitstrahl), live und AFK wie im <a href="#zeitstrahl">Zeitstrahl</a>.
          </p>
          <dl className="how__facts">
            <dt>Wege</dt>
            <dd>
              Der ganze Tag wird beim Öffnen im Browser vorausberechnet: Jeder Kopf weiß, wann seine nächste Gruppe beginnt, und macht sich rechtzeitig auf den Weg.
              Kurze Lücken in einer Gruppe (bis 30 Minuten) werden überbrückt, damit Blasen nicht flackern. Wo ein Kopf steht, hat sonst keine Bedeutung.
            </dd>
            <dt>Twitch-Chat</dt>
            <dd>
              Schreibt ein Spieler im Twitch-Chat eines anderen Spielers, läuft sein Kopf hinüber und zeigt die Nachricht. Nur Nachrichten von Spielern, nie von anderen
              Zuschauern; Erwähnungen von Zuschauern werden entfernt, Raid- und Abo-Meldungen, Befehle, Links und Beleidigungen fallen weg. Zu sehen nur, wenn beide
              gerade auf dem Server sind. Quelle sind die Chat-Aufzeichnungen der VODs, neue Tage kommen täglich dazu.
            </dd>
            <dt>Ingame-Chat</dt>
            <dd>
              Grüne Blase über dem Kopf: dieselben Nachrichten wie unter <a href="/ingame-chat">Ingame-Chat</a>, aus den Streams gelesen. Höchstens fünf Blasen zugleich.
            </dd>
            <dt>Raids</dt>
            <dd>
              Raidet ein Streamer einen Spieler, der gerade online ist, fliegen lila Punkte zu dessen Kopf (mehr Zuschauer, mehr Punkte). Ist der Raidende selbst auf dem
              Server, läuft er mit; streamt er woanders, kommen die Punkte von seinem Platz auf dem äußeren Ring, sonst vom Rand.
            </dd>
            <dt>Äußerer Ring</dt>
            <dd>
              Spieler, die live sind (Twitch oder YouTube), aber gerade nicht auf dem Server: kleiner Kopf mit lila bzw. rotem Rahmen. Er steht dort, wo er den Server verlassen hat (oder später betritt), und wandert vor einem Raid auf dem Ring zu dem, den er raidet.
              Lücken unter vier Minuten, etwa beim Neuverbinden, zählen nicht.
            </dd>
            <dt>Höhepunkte</dt>
            <dd>
              Die Marken unter der Zeitleiste zeigen nur das Wichtigste: größte Runde im Voicechat, meiste Spieler online, die größten Raids und die längsten Gespräche
              im Twitch-Chat. Ein Klick springt kurz davor. Angehalten steht der Moment (Tag, Uhrzeit, gewählter Spieler) in der Adresszeile und lässt sich so teilen.
            </dd>
            <dt>Leisten im Fokus</dt>
            <dd>Oben die Gruppen des Spielers (schraffiert = AFK), darunter seine Live-Zeit; ein Klick öffnet das VOD an dieser Stelle, sonst den YouTube-Livestream.</dd>
          </dl>
        </section>

        <section className="box how__section" data-tone="white" id="weltkarte" aria-labelledby="weltkarte-h">
          <h2 className="t-3" id="weltkarte-h">
            Weltkarte
          </h2>
          <p>
            Viele Streamer blenden unter der Minimap ihre Koordinaten ein. Die werden etwa einmal pro Minute aus den VODs gelesen; jeder Punkt ist eine Position eines
            Spielers zu einem Zeitpunkt.
          </p>
          <dl className="how__facts">
            <dt>Lesefehler</dt>
            <dd>Ein einzelner Punkt, der unerreichbar weit von seinem Vorgänger und Nachfolger liegt, ist ein Lesefehler und fällt weg, ebenso unmögliche Werte.</dd>
            <dt>Dimension</dt>
            <dd>
              Aus der Farbe der Minimap (Netherstein, die Leere des End), der Höhe und Portal-Sprüngen (Nether-Koordinaten = Oberwelt ÷ 8), über den ganzen Stream
              hinweg geglättet. Einzelne Punkte können in der falschen Dimension landen.
            </dd>
            <dt>Tode</dt>
            <dd>
              Ort eines Tods = die letzte gelesene Position des Spielers höchstens zweieinhalb Minuten davor. Nur Tode, bei denen die Koordinaten kurz vorher im
              Stream zu sehen waren; Tode aus der Statistik ohne Nachricht fallen weg, wenn es denselben Tod mit Nachricht gibt.
            </dd>
            <dt>Basen</dt>
            <dd>
              Zuerst zählt der Marker auf EinfachGustafs Karte aus seiner Servertour (Video vom 12.11.), wenn klar ist, wem er gehört. Sonst das 64 × 64 Blöcke
              große Feld der Oberwelt, in dem ein Spieler an den meisten Tagen war (mindestens drei Tage und eine Stunde), ohne Spawn und andere
              Orte, an denen viele Spieler sind. Gezählt wird nur Zeit, in der er live war.
            </dd>
            <dt>Landschaft</dt>
            <dd>
              Die Oberwelt ist aus den Minimap-Bildern zusammengesetzt: Jedes Bild wird anhand der Koordinaten und der Drehung der Karte an seine Stelle gelegt,
              je Block zählen die jüngsten Aufnahmen. Waypoints, der Kartenrand, Höhlenansicht und Nachtbilder werden herausgefiltert; an Nahtstellen sieht man
              trotzdem Kanten.
            </dd>
            <dt>Waypoints</dt>
            <dd>
              Die farbigen Kästchen auf den Minimaps werden erkannt und je Spieler zu festen Punkten zusammengefasst. Gezeigt wird nur, was in vielen Bildern
              an derselben Stelle auftaucht; der Buchstabe im Kästchen wird nicht gelesen.
            </dd>
            <dt>Verzögerung</dt>
            <dd>Positionen, Landschaft und Waypoints waren im Stream zu sehen und erscheinen ohne Verzögerung, sobald die Aufnahmen ausgewertet sind.</dd>
          </dl>
        </section>

        <section className="box how__section" data-tone="white" id="zeitstrahl" aria-labelledby="zeitstrahl-h">
          <h2 className="t-3" id="zeitstrahl-h">
            Zeitstrahl und Statistik
          </h2>
          <p>
            Sessions entstehen aus den Join- und Leave-Ereignissen, Streams aus Stream-an und Stream-aus. Hellblau heißt auf dem Server, grau AFK, grün AFK an einer
            Mob-Farm, gelb AFK beim Blöcke-Abbau, lila live auf Twitch. Server-Summen in der Statistik zählen jeden Spieler mit seinem letzten bekannten Stand,
            deshalb kann eine Kurve springen, wenn neue Spieler dazukommen. Fehlen Daten, weil der Tracker nicht lief, bleibt der Graph dort leer. Rekorde
            „am Stück“ heißen: innerhalb eines Abfrage-Intervalls (etwa eine Minute).
          </p>
        </section>

        <section className="box how__section" data-tone="white" id="grenzen" aria-labelledby="grenzen-h">
          <h2 className="t-3" id="grenzen-h">
            Grenzen
          </h2>
          <p>
            Inoffiziell und ohne Gewähr. Koordinaten liefert die API nicht, „wo“ heißt also nur Server oder Twitch. Alles, was zwischen zwei Abrufen passiert und
            sich wieder aufhebt, bleibt unsichtbar. Geteilte Twitch-Chats fehlen vom 15.12., 15:49 Uhr, bis 16.12., 12:40 Uhr (Fehler im Tracker); sie lassen sich nicht nachtragen, gemeinsames Streamen ist davon nicht betroffen. Die Rohdaten gibt es als <Link href="/api/tracker">JSON-API</Link>; der Quellcode liegt auf{" "}
            <a href="https://github.com/CommandD1/Craftattack-Tracker" target="_blank" rel="noopener">
              GitHub
            </a>
            .
          </p>
        </section>
        </div>
      </Section>
    </>
  );
}
