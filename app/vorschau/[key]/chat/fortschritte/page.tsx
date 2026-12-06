import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { FigValue } from "@/components/FigValue";
import { ADVANCEMENTS } from "@/lib/advancements";
import { loadChatAdvancements, type AdvExample, type AdvStreamer } from "@/lib/chatAdvancements";
import { getDb } from "@/lib/db";
import { loadTracker } from "@/lib/data";
import { PlayerAdvancements } from "./PlayerAdvancements";
import { num } from "@/lib/format";
import { previewGate } from "@/lib/preview";
import "../../../../youtube/youtube.css";

export const metadata: Metadata = { title: "Fortschritte im Chat" };

const pct = (v: number | null | undefined) => (v == null ? "–" : `${v.toLocaleString("de-DE", { maximumFractionDigits: 1 })} %`);
const share = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : null);
const when = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const advTitle = new Map(ADVANCEMENTS.map((a) => [a.id, a.title]));
const adv = (id: string | null | undefined) => (id ? (advTitle.get(id) ?? id.replace(/^minecraft:/, "")) : "–");
const FRAME: Record<string, string> = { task: "Fortschritt", goal: "Ziel", challenge: "Aufgabe" };
const secs = (s: number | null) => (s == null ? "–" : `${s < 0 ? "−" : "+"}${Math.abs(s) >= 60 ? `${Math.round(Math.abs(s) / 6) / 10} min` : `${Math.abs(s)} s`}`);

function Examples({ items, name, extra }: { items: AdvExample[]; name: (id: string | null | undefined) => string; extra?: (e: AdvExample) => React.ReactNode }) {
  if (!items.length) return <p className="muted">Keine.</p>;
  return (
    <div className="yt-scroll">
      <table className="yt-table">
        <thead>
          <tr>
            <th>Gelesen</th>
            <th>Spieler</th>
            {extra && <th>Deutung</th>}
            <th>VOD von</th>
            <th>Zeit</th>
          </tr>
        </thead>
        <tbody>
          {items.map((e, i) => (
            <tr key={i}>
              <td>
                <code>{e.name ? `${e.name} ` : ""}{e.text}</code>
              </td>
              <td>{e.player ? name(e.player) : <span className="muted">?</span>}</td>
              {extra && <td>{extra(e)}</td>}
              <td>{name(e.source)}</td>
              <td>
                <a href={e.url} target="_blank" rel="noopener noreferrer">
                  {when.format(new Date(e.at))}
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function Inner(props: PageProps<"/vorschau/[key]/chat/fortschritte">) {
  const root = await previewGate(props.params);
  const [data, people, tracker, sp] = await Promise.all([
    loadChatAdvancements(),
    getDb().then((db) => db.query<{ id: string; name: string }>(`SELECT id, name FROM players`)),
    loadTracker(),
    props.searchParams,
  ]);
  const player = typeof sp.spieler === "string" && sp.spieler ? sp.spieler : null;
  const names = new Map(people.rows.map((p) => [p.id, p.name]));
  const name = (id: string | null | undefined) => (id ? (names.get(id) ?? id) : "?");
  if (!data) {
    return (
      <section className="block">
        <div className="wrap">
          <p>Noch keine Auswertung (scripts/chat/advancements.mjs).</p>
        </div>
      </section>
    );
  }
  const s = data.summary;
  const st = data.streamers;
  const noPlayer = s.lines - s.player;
  const recall = share(s.feedCoveredFound, s.feedCovered);
  const worstCut = [...st].filter((x) => x.lines >= 50).sort((a, b) => (b.cut ?? 0) - (a.cut ?? 0)).slice(0, 6);
  const worstRecall = [...st]
    .filter((x) => x.feedSeen >= 100)
    .sort((a, b) => a.feedLine / a.feedSeen - b.feedLine / b.feedSeen)
    .slice(0, 6);
  const suggested = data.names.filter((n) => n.sugg);
  const suggestedN = suggested.reduce((a, n) => a + n.n, 0);
  const deStreamers = st.filter((x) => x.de > x.en).map((x) => x.name);

  // Schwerpunkte nach Größe (Zeilen, die dadurch fehlen)
  const focus = [
    {
      n: s.cut - s.cutResolved,
      title: "Umbrochene Zeilen: der Titel steht in der nächsten Chatzeile",
      text: (
        <>
          Bei schmalem Chat bricht „X has made the advancement“ vor oder mitten im Titel um. Die zweite Zeile („[Cover Me with Diamonds]“) hat der Scan gelesen, bis 4.12.
          aber verworfen (Rauschzeichen „||“ vor der Klammer, geringe Sicherheit). Seit 4.12. hängt der Chat-Parser sie an, auch nachträglich für gespeicherte Zeilen. {num(s.cutBefore)} Zeilen waren abgeschnitten, {num(s.joined)} davon hat diese Auswertung aus den
          Rohzeilen zusammengesetzt ({num(s.joinedResolved)} danach erkannt). Übrig: {num(s.cut)} ohne vollständigen Titel, davon {num(s.cutResolved)} am Anfang des Titels
          trotzdem eindeutig, {num(s.cut - s.cutResolved)} nicht – meist wurde die zweite Zeile gar nicht gelesen oder das
          „]“ als „l“ verlesen. Am stärksten betroffen: {worstCut.map((x) => `${x.name} ${pct(x.cut)}`).join(", ")}.
        </>
      ),
    },
    {
      n: noPlayer,
      title: "Spieler nicht erkannt",
      text: (
        <>
          {num(noPlayer)} Zeilen ({pct(share(noPlayer, s.lines))}) ohne Spieler. Typische Lesefehler im Namen („R“ als „Fi“ wie Fiotpilz, „W“ als „Ll“/„Li“/„H“ wie
          Llichtiger) dreht der Chat-Parser seit 4.12. selbst zurück. Übrig sind vor allem abgeschnittene Namen (Maximal, TheF) und stärker verlesene. Für {num(suggested.length)} der häufigsten Namen gibt es einen
          Vorschlag ({num(suggestedN)} Zeilen), Liste unten. Zuordnen lassen sie sich auf <Link href={`${root}/chat?art=fortschritt`}>Ingame-Chat aufräumen (nur Fortschritte)</Link>; fehlende Ingame-Namen (wenn der Feed von craftattack.one sie nicht kennt) auf <Link href={`${root}/namen`}>Namen und Spitznamen</Link>.
        </>
      ),
    },
    {
      n: Object.entries(s.why).reduce((a, [w, n]) => a + (w === "zu kurz" ? 0 : n), 0),
      title: "Titel verlesen",
      text: (
        <>
          {Object.entries(s.why)
            .map(([w, n]) => `${w}: ${num(n)}`)
            .join(" · ")}
          . Verlesene Titel kommen vor allem von schlechter Bildqualität und farbigen Zeichen, die die Schrifterkennung nicht kennt („Ac~uire Hardware“, unbekanntes Zeichen
          zählt hier als Joker). Beispiele unten.
        </>
      ),
    },
    {
      n: s.feedCovered - s.feedCoveredFound,
      title: "Im Bild, aber nicht gelesen",
      text: (
        <>
          Von {num(s.feedCovered)} Fortschritten aus dem Feed von craftattack.one, zu deren Zeitpunkt mindestens ein VOD-Bild gelesen wurde, fand der Chat {num(s.feedCoveredFound)}{" "}
          ({pct(recall)}). Je VOD ist die Quote viel niedriger, weil viele Streamer den Chat zu der Zeit nicht offen hatten (Menü, Vollbild, Chat ausgeblendet). Niedrigste Quote
          je Streamer: {worstRecall.map((x) => `${x.name} ${pct(share(x.feedLine, x.feedSeen))}`).join(", ")}.
        </>
      ),
    },
    {
      n: s.otherPlayer,
      title: "Widerspruch zum Feed",
      text: (
        <>
          {num(s.otherPlayer)} Ereignisse, bei denen der Feed denselben Fortschritt zur selben Zeit (±2 min) für jemand anderen meldet: entweder falscher Name im Chat oder
          beide haben ihn fast gleichzeitig bekommen (häufig bei „Steinzeit“, „Technischer Fortschritt“ in den ersten Stunden). {num(s.otherTime)} weitere: gleicher Spieler
          und Fortschritt, aber mehr als 15 min Zeitunterschied.
        </>
      ),
    },
  ].sort((a, b) => b.n - a.n);

  return (
    <>
      <section className="block page-head" data-tone="ender">
        <div className="wrap">
          <p className="eyebrow">
            Vorschau · <Link href={`${root}/chat`}>Ingame-Chat</Link> · <Link href={`${root}/chat/qualitaet`}>Chat-Qualität</Link>
          </p>
          <h1>Fortschritte im Chat</h1>
          <p className="lead">
            Alle Chatzeilen „… has made the advancement […]“ / „… hat den Fortschritt […] erzielt“ aus dem VOD-Scan: Titel erkannt, Spieler zugeordnet und mit dem Feed von
            craftattack.one verglichen. Die Sprache der Meldung hängt vom Client des Streamers ab, nicht vom Spieler: dieselbe Meldung steht bei einem Streamer englisch,
            beim nächsten deutsch. Titel werden deshalb gegen beide Sprachen (Minecraft 26.3) geprüft, die Art (Fortschritt, Ziel, Aufgabe) muss zum Titel passen. Stand{" "}
            {when.format(new Date(s.made))} Uhr (wird täglich gegen 5:30 Uhr neu berechnet).
          </p>
        </div>
      </section>

      <section className="block">
        <div className="wrap">
          <dl className="grid st-figs">
            <div className="box st-fig" data-tone="white">
              <dt>Zeilen</dt>
              <FigValue>{num(s.lines)}</FigValue>
            </div>
            <div className="box st-fig" data-tone="white">
              <dt>englisch / deutsch</dt>
              <FigValue>{`${pct(share(s.en, s.lines))} / ${pct(share(s.de, s.lines))}`}</FigValue>
            </div>
            <div className="box st-fig" data-tone="white">
              <dt>Titel erkannt</dt>
              <FigValue>{pct(share(s.title, s.lines))}</FigValue>
            </div>
            <div className="box st-fig" data-tone="white">
              <dt>Spieler erkannt</dt>
              <FigValue>{pct(share(s.player, s.lines))}</FigValue>
            </div>
            <div className="box st-fig" data-tone="white">
              <dt>beides</dt>
              <FigValue>{pct(share(s.both, s.lines))}</FigValue>
            </div>
            <div className="box st-fig" data-tone="white">
              <dt title="gleiche Meldung in mehreren VODs zusammengefasst">Ereignisse</dt>
              <FigValue>{num(s.events)}</FigValue>
            </div>
            <div className="box st-fig" data-tone="white">
              <dt title="Feed-Fortschritte, zu deren Zeit mindestens ein VOD-Bild gelesen wurde">Feed gefunden</dt>
              <FigValue>{pct(recall)}</FigValue>
            </div>
            <div className="box st-fig" data-tone="white">
              <dt title="Chat-Zeit minus Feed-Zeit, Median (10–90 %)">Zeitversatz</dt>
              <FigValue>{secs(s.offsetMedian)}</FigValue>
            </div>
          </dl>
          <p className="muted" style={{ marginTop: 8 }}>
            Deutsch spielen (Client): {deStreamers.join(", ") || "–"}. {num(s.events)} Ereignisse aus dem Chat, davon {num(s.feedMatch)} Lesungen-Gruppen auch im Feed; {num(s.notInFeed)}{" "}
            nur im Chat (der Feed von craftattack.one ist lückenhaft: {num(s.feed)} Einträge seit Staffelbeginn). Zeitversatz Chat − Feed: {secs(s.offsetP10)} bis {secs(s.offsetP90)}{" "}
            (Feed-Zeit = Abfragezeit des Trackers, daher meist später).
          </p>
        </div>
      </section>

      <PlayerAdvancements data={data} players={tracker.state.players} player={player} base={`${root}/chat/fortschritte`} name={name} />

      <section className="block" data-tone="paper">
        <div className="wrap">
          <h2 className="t-2">Worauf wir uns konzentrieren sollten</h2>
          <ol className="adv-focus">
            {focus.map((f) => (
              <li key={f.title}>
                <h3 className="t-3">
                  {f.title} <small className="muted">· {num(f.n)}</small>
                </h3>
                <p>{f.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="block">
        <div className="wrap">
          <h2 className="t-2">Je Streamer (VOD)</h2>
          <p className="muted">Sprache = Client des Streamers. „Feed im Bild“: Feed-Fortschritte, während Bilder dieses VODs gelesen wurden; „gefunden“: Zeile mit Spieler und Titel.</p>
          <div className="yt-scroll">
            <table className="yt-table">
              <thead>
                <tr>
                  <th>Streamer</th>
                  <th>Sprache</th>
                  <th className="yt-num">Zeilen</th>
                  <th className="yt-num">Titel</th>
                  <th className="yt-num">Spieler</th>
                  <th className="yt-num">beides</th>
                  <th className="yt-num" title="ohne vollständigen Titel, nach dem Zusammensetzen">abgeschnitten</th>
                  <th className="yt-num">Feed im Bild</th>
                  <th className="yt-num">gefunden</th>
                </tr>
              </thead>
              <tbody>
                {st.map((x: AdvStreamer) => (
                  <tr key={x.id}>
                    <td>{x.name}</td>
                    <td>{x.de > x.en ? "deutsch" : x.en ? "englisch" : "–"}</td>
                    <td className="yt-num">{num(x.lines)}</td>
                    <td className="yt-num">{pct(x.title)}</td>
                    <td className="yt-num">{pct(x.player)}</td>
                    <td className="yt-num">{pct(x.both)}</td>
                    <td className="yt-num">{pct(x.cut)}</td>
                    <td className="yt-num">{num(x.feedSeen)}</td>
                    <td className="yt-num">{x.feedSeen ? pct(share(x.feedFound, x.feedSeen)) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="block" data-tone="paper">
        <div className="wrap">
          <h2 className="t-2">Nicht zugeordnete Namen</h2>
          <p className="muted">
            Häufigste gelesene Namen ohne Spieler, mit Vorschlag (typische Lesefehler zurückgedreht). Zuordnen auf <Link href={`${root}/chat?art=fortschritt`}>Ingame-Chat aufräumen (nur Fortschritte)</Link>.
          </p>
          <div className="yt-scroll">
            <table className="yt-table">
              <thead>
                <tr>
                  <th>Gelesen</th>
                  <th className="yt-num">Zeilen</th>
                  <th>Vorschlag</th>
                </tr>
              </thead>
              <tbody>
                {data.names.slice(0, 40).map((n) => (
                  <tr key={n.name}>
                    <td>
                      <code>{n.name}</code>
                    </td>
                    <td className="yt-num">{num(n.n)}</td>
                    <td>{n.sugg ? `${name(n.sugg.player)} (${n.sugg.mc})` : <span className="muted">–</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="block">
        <div className="wrap adv-ex">
          <h2 className="t-2">Beispiele</h2>
          <details>
            <summary>
              <b>Titel nicht erkannt</b> ({num(s.why["Titel unbekannt"] ?? 0)})
            </summary>
            <Examples items={data.examples.titleUnknown} name={name} extra={(e) => <>„{e.title}“ · am nächsten: {adv(e.guess)}</>} />
          </details>
          <details>
            <summary>
              <b>Abgeschnitten oder mehrdeutig</b> ({num((s.why["abgeschnitten, mehrdeutig"] ?? 0) + (s.why["mehrdeutig"] ?? 0))})
            </summary>
            <Examples items={data.examples.ambiguous} name={name} extra={(e) => <>„{e.title}“: {adv(e.guess)} oder {adv(e.rival)}</>} />
          </details>
          <details>
            <summary>
              <b>Ohne Spieler</b> ({num(noPlayer)})
            </summary>
            <Examples items={data.examples.noPlayer} name={name} extra={(e) => adv(e.adv)} />
          </details>
          <details>
            <summary>
              <b>Art passt nicht zum Titel</b> ({num(data.examples.frameBad.length)} Beispiele)
            </summary>
            <Examples items={data.examples.frameBad} name={name} extra={(e) => <>{adv(e.adv)} · gelesen als {FRAME[e.frame ?? ""] ?? e.frame}</>} />
          </details>
          <details>
            <summary>
              <b>Feed meldet zur selben Zeit jemand anderen</b> ({num(s.otherPlayer)})
            </summary>
            <Examples items={data.examples.otherPlayer} name={name} extra={(e) => <>{adv(e.adv)} · Feed: {name(e.feedPlayer)}</>} />
          </details>
          <details>
            <summary>
              <b>Nur im Chat, nicht im Feed</b> ({num(s.notInFeed)})
            </summary>
            <Examples items={data.examples.notInFeed} name={name} extra={(e) => <>{adv(e.adv)} · in {e.vods} VODs</>} />
          </details>
          <details>
            <summary>
              <b>Im Feed, im Bild, aber keine Chatzeile</b>
            </summary>
            <div className="yt-scroll">
              <table className="yt-table">
                <thead>
                  <tr>
                    <th>Spieler</th>
                    <th>Fortschritt</th>
                    <th>VOD von</th>
                    <th>Zeit</th>
                  </tr>
                </thead>
                <tbody>
                  {data.examples.missed.map((m, i) => (
                    <tr key={i}>
                      <td>{name(m.player)}</td>
                      <td>{adv(m.adv)}</td>
                      <td>{name(m.source)}</td>
                      <td>
                        <a href={m.url} target="_blank" rel="noopener noreferrer">
                          {when.format(new Date(m.at))}
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      </section>

      <section className="block" data-tone="paper">
        <div className="wrap">
          <h2 className="t-2">Je Fortschritt</h2>
          <p className="muted">Zeilen mit diesem Titel, Ereignisse (zusammengefasst), Einträge im Feed und unsichere Lesungen, die am ehesten dieser Titel wären.</p>
          <div className="yt-scroll">
            <table className="yt-table">
              <thead>
                <tr>
                  <th>Fortschritt</th>
                  <th>englisch</th>
                  <th>Art</th>
                  <th className="yt-num">Zeilen</th>
                  <th className="yt-num">Ereignisse</th>
                  <th className="yt-num">Feed</th>
                  <th className="yt-num">unsicher</th>
                </tr>
              </thead>
              <tbody>
                {[...data.perAdv]
                  .sort((a, b) => b.lines - a.lines)
                  .map((a) => (
                    <tr key={a.id}>
                      <td>{a.de}</td>
                      <td className="muted">{a.en}</td>
                      <td>{FRAME[a.frame] ?? a.frame}</td>
                      <td className="yt-num">{num(a.lines)}</td>
                      <td className="yt-num">{num(a.events)}</td>
                      <td className="yt-num">{num(a.feed)}</td>
                      <td className="yt-num">{a.unsure ? num(a.unsure) : ""}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/chat/fortschritte">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Fortschritte im Chat" figs={8} />}>
      <Inner {...props} />
    </Suspense>
  );
}
