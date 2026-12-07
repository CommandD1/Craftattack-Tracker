import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { FigValue } from "@/components/FigValue";
import { getGuestView, listCandidates, listGuests, type GuestView } from "@/lib/guestsView";
import { Candidates } from "./Candidates";
import { ServerScan } from "./ServerScan";
import { duration, num } from "@/lib/format";
import { previewGate } from "@/lib/preview";
import "../../../youtube/youtube.css";

export const metadata: Metadata = { title: "Gast-Streamer" };

const when = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const day = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
const hours = (s: number) => `${(s / 3600).toLocaleString("de-DE", { maximumFractionDigits: 1 })} h`;
const KIND: Record<string, string> = { raid: "Raids in den Kanal", sub: "Abos (neu und verlängert)", gift: "Geschenk-Abos", cheer: "Cheers" };

function CaTag({ ca }: { ca: boolean }) {
  return ca ? <b title="Titel nennt CraftAttack">CA</b> : <span className="muted">–</span>;
}

function Detail({ v, guests }: { v: GuestView; guests: Record<string, string> }) {
  const caVods = v.vods.filter((x) => x.ca);
  const caSec = caVods.reduce((a, x) => a + x.seconds, 0);
  const allSec = v.vods.reduce((a, x) => a + x.seconds, 0);
  const tracked = v.streams.reduce((a, s) => a + s.minutes, 0);
  const caMin = v.streams.filter((s) => s.ca).reduce((a, s) => a + s.minutes, 0);
  const peak = Math.max(0, ...v.streams.map((s) => s.peak));
  const avg = tracked ? v.streams.reduce((a, s) => a + s.avg * s.minutes, 0) / tracked : 0;
  const fGain = v.followers.first && v.followers.last ? v.followers.last.n - v.followers.first.n : null;
  const ircBy = new Map(v.irc.map((r) => [r.kind, r]));
  return (
    <>
      <section className="block">
        <div className="wrap">
          {v.live ? (
            <p className="lead">
              <b>Live</b> seit {when.format(new Date(v.live.since))} Uhr mit {num(v.live.viewers)} Zuschauern · {v.live.game ?? "?"} · „{v.live.title}“ ·{" "}
              <a href={`https://www.twitch.tv/${v.guest.login}`} target="_blank" rel="noopener noreferrer">
                twitch.tv/{v.guest.login}
              </a>
            </p>
          ) : (
            <p className="muted">
              Gerade nicht live ·{" "}
              <a href={`https://www.twitch.tv/${v.guest.login}`} target="_blank" rel="noopener noreferrer">
                twitch.tv/{v.guest.login}
              </a>
            </p>
          )}
          {v.guest.note && <p className="muted">{v.guest.note}</p>}
          <dl className="grid st-figs">
            <div className="box st-fig" data-tone="white">
              <dt>Follower</dt>
              <FigValue>{v.followers.last ? num(v.followers.last.n) : "–"}</FigValue>
            </div>
            <div className="box st-fig" data-tone="white">
              <dt>Follower seit Beginn der Erfassung</dt>
              <FigValue>{fGain == null ? "–" : `${fGain >= 0 ? "+" : "−"}${num(Math.abs(fGain))}`}</FigValue>
            </div>
            <div className="box st-fig" data-tone="white">
              <dt>Stream-Zeit seit Staffelbeginn (VODs)</dt>
              <FigValue>{hours(allSec)}</FigValue>
            </div>
            <div className="box st-fig" data-tone="white">
              <dt>davon mit CraftAttack im Titel</dt>
              <FigValue>{hours(caSec)}</FigValue>
            </div>
            <div className="box st-fig" data-tone="white">
              <dt>live erfasst (minutengenau)</dt>
              <FigValue>{hours(tracked * 60)}</FigValue>
            </div>
            <div className="box st-fig" data-tone="white">
              <dt>Zuschauer Schnitt / Spitze</dt>
              <FigValue>{tracked ? `${num(avg)} / ${num(peak)}` : "–"}</FigValue>
            </div>
            <div className="box st-fig" data-tone="white">
              <dt>Clips seit Staffelbeginn</dt>
              <FigValue>{num(v.clips.total)}</FigValue>
            </div>
            <div className="box st-fig" data-tone="white">
              <dt>Abos / Geschenk-Abos / Bits (erfasst)</dt>
              <FigValue>{`${num(ircBy.get("sub")?.n ?? 0)} / ${num(ircBy.get("gift")?.n ?? 0)} / ${num(ircBy.get("cheer")?.amount ?? 0)}`}</FigValue>
            </div>
          </dl>
          <p className="muted">
            Keine Server-Werte: craftattack.one führt {v.name} nicht in der Spielerliste. CA = Stream-Titel nennt CraftAttack.
            Live-Minuten, Chat, Abos und Raids werden erst seit dem 5.12. erfasst; VODs und Clips reichen bis Staffelbeginn zurück, soweit Twitch sie noch hat. Davon {hours(caMin * 60)}{" "}
            live erfasst mit CA im Titel.
          </p>
        </div>
      </section>

      {v.scan && <ServerScan s={v.scan} names={v.names} guests={guests} />}

      {(v.feed.length > 0 || v.raids.length > 0 || v.costream.length > 0) && (
        <section className="block">
          <div className="wrap">
            <h2 className="t-2">Mit Teilnehmern</h2>
            {v.feed.length > 0 && (
              <>
                <h3>Im Feed von craftattack.one ({num(v.feed.length)})</h3>
                <ul>
                  {v.feed.map((f, i) => (
                    <li key={i}>
                      {when.format(new Date(f.at))} · {f.victim ? <Link href={`/spieler/${encodeURIComponent(f.victim)}`}>{f.message}</Link> : f.message}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {v.raids.length > 0 && (
              <>
                <h3>Raids in den Kanal ({num(v.raids.length)})</h3>
                <ul>
                  {v.raids.map((r, i) => (
                    <li key={i}>
                      {when.format(new Date(r.at))} · {r.player ? <Link href={`/spieler/${encodeURIComponent(r.player)}`}>{r.from}</Link> : r.from} mit {num(r.viewers)} Zuschauern
                    </li>
                  ))}
                </ul>
              </>
            )}
            {v.costream.length > 0 && (
              <>
                <h3>Gemeinsam gestreamt ({num(v.costream.length)})</h3>
                <ul>
                  {v.costream.map((c, i) => (
                    <li key={i}>
                      {when.format(new Date(c.at))}
                      {c.end ? `–${when.format(new Date(c.end))}` : " (läuft)"} · bei {c.host} mit{" "}
                      {c.with.map((w, j) => (
                        <span key={j}>
                          {j > 0 && ", "}
                          {w.player ? <Link href={`/spieler/${encodeURIComponent(w.player)}`}>{w.login}</Link> : w.login}
                        </span>
                      ))}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </section>
      )}

      <section className="block">
        <div className="wrap">
          <h2 className="t-2">Live erfasst</h2>
          {v.streams.length === 0 ? (
            <p className="muted">Noch kein Stream erfasst.</p>
          ) : (
            <div className="yt-scroll">
              <table className="yt-table">
                <thead>
                  <tr>
                    <th>Beginn</th>
                    <th className="num">erfasst</th>
                    <th className="num">Zuschauer Ø</th>
                    <th className="num">Spitze</th>
                    <th className="num">Chat / min</th>
                    <th>CA</th>
                    <th>Titel</th>
                  </tr>
                </thead>
                <tbody>
                  {v.streams.map((s) => (
                    <tr key={s.id}>
                      <td>{when.format(new Date(s.id))}</td>
                      <td className="num">{duration(s.minutes * 60)}</td>
                      <td className="num">{num(s.avg)}</td>
                      <td className="num">{num(s.peak)}</td>
                      <td className="num">{(s.msgs / Math.max(1, s.minutes)).toLocaleString("de-DE", { maximumFractionDigits: 1 })}</td>
                      <td>
                        <CaTag ca={s.ca} />
                      </td>
                      <td>{s.title}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="block">
        <div className="wrap">
          <h2 className="t-2">VODs seit Staffelbeginn ({num(v.vods.length)})</h2>
          <p className="muted">
            {num(caVods.length)} mit CraftAttack im Titel. Twitch behält VODs nur begrenzt (Partner 60 Tage); gespeicherte bleiben hier auch nach dem Löschen.
          </p>
          <div className="yt-scroll">
            <table className="yt-table">
              <thead>
                <tr>
                  <th>Tag</th>
                  <th>Beginn</th>
                  <th className="num">Länge</th>
                  <th className="num">Aufrufe</th>
                  <th>CA</th>
                  <th>Titel</th>
                </tr>
              </thead>
              <tbody>
                {v.vods.map((x) => (
                  <tr key={x.id}>
                    <td>{day.format(new Date(x.at))}</td>
                    <td>
                      <a href={`https://www.twitch.tv/videos/${x.id}`} target="_blank" rel="noopener noreferrer">
                        {when.format(new Date(x.at))}
                      </a>
                    </td>
                    <td className="num">{duration(x.seconds)}</td>
                    <td className="num">{num(x.views)}</td>
                    <td>
                      <CaTag ca={x.ca} />
                    </td>
                    <td>{x.title}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {v.guest.youtube ? (
        <section className="block">
          <div className="wrap">
            <h2 className="t-2">YouTube seit Staffelbeginn ({num(v.youtube.length)})</h2>
            <p className="muted">
              Kanal{" "}
              <a href={`https://www.youtube.com/channel/${v.guest.youtube}`} target="_blank" rel="noopener noreferrer">
                öffnen
              </a>
              . Uploads alle 15 Min abgeglichen, laufende Livestreams alle 2 Min mit Zuschauern (erst seit 6.12.).
            </p>
            {v.youtube.length ? (
              <div className="yt-scroll">
                <table className="yt-table">
                  <thead>
                    <tr>
                      <th>Datum</th>
                      <th>Art</th>
                      <th className="num">Länge</th>
                      <th className="num">Aufrufe</th>
                      <th className="num">Live-Spitze</th>
                      <th>CA</th>
                      <th>Titel</th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.youtube.map((x) => (
                      <tr key={x.id}>
                        <td>
                          <a href={`https://www.youtube.com/watch?v=${x.id}`} target="_blank" rel="noopener noreferrer">
                            {when.format(new Date(x.at))}
                          </a>
                        </td>
                        <td>{x.live ? <b>live</b> : x.format === "livestream" ? "Livestream" : x.format === "short" ? "Short" : "Video"}</td>
                        <td className="num">{x.seconds ? duration(x.seconds) : "–"}</td>
                        <td className="num">{x.views == null ? "–" : num(x.views)}</td>
                        <td className="num">{x.peak == null ? "–" : num(x.peak)}</td>
                        <td>
                          <CaTag ca={x.ca} />
                        </td>
                        <td>{x.title}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">Noch keine Uploads seit Staffelbeginn erfasst.</p>
            )}
          </div>
        </section>
      ) : null}

      <section className="block">
        <div className="wrap">
          <h2 className="t-2">Meistgesehene Clips</h2>
          <p className="muted">
            {num(v.clips.total)} Clips seit Staffelbeginn, zusammen {num(v.clips.views)} Aufrufe.
          </p>
          <ol>
            {v.clips.top.map((c) => (
              <li key={c.id}>
                <a href={c.url} target="_blank" rel="noopener noreferrer">
                  {c.title}
                </a>{" "}
                · {num(c.views)} Aufrufe · {when.format(new Date(c.at))}
                {c.creator ? ` · von ${c.creator}` : ""}
              </li>
            ))}
          </ol>
        </div>
      </section>

      {v.irc.length > 0 && (
        <section className="block">
          <div className="wrap">
            <h2 className="t-2">Aus dem Twitch-Chat</h2>
            <ul>
              {v.irc.map((r) => (
                <li key={r.kind}>
                  {KIND[r.kind] ?? r.kind}: {num(r.n)}
                  {r.kind === "cheer" ? ` (${num(r.amount)} Bits)` : r.kind === "raid" ? ` (${num(r.amount)} Zuschauer)` : ""}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </>
  );
}

async function Inner(props: PageProps<"/vorschau/[key]/gaeste">) {
  const root = await previewGate(props.params);
  const [list, candidates, sp] = await Promise.all([listGuests(), listCandidates(), props.searchParams]);
  const pick = typeof sp.gast === "string" && sp.gast ? sp.gast.toLowerCase() : (list[0]?.guest.login ?? null);
  const view = pick ? await getGuestView(pick) : null;
  return (
    <>
      <section className="block page-head" data-tone="ender">
        <div className="wrap">
          <p className="eyebrow">Vorschau</p>
          <h1>Gast-Streamer{view ? `: ${view.name}` : ""}</h1>
          <p className="lead">
            Streamer, die auf CraftAttack spielen, aber nicht in der offiziellen Spielerliste von craftattack.one stehen. Erfasst wird, was Twitch liefert: jede Minute
            Live-Status, Zuschauer und Titel, stündlich Follower, VODs und Clips seit Staffelbeginn, dazu Raids, Abos und Bits aus dem Chat; außerdem Voicechat und Ingame-Chat aus den Stream-Aufnahmen. Sie zählen in keiner
            Teilnehmer-Statistik mit. Neue Gäste kommen über die Vorschläge unten oder von Hand in <code>guests.json</code>.
          </p>
          <ul className="adv-chips">
            {list.map((g) => (
              <li key={g.guest.login}>
                <a href={`${root}/gaeste?gast=${encodeURIComponent(g.guest.login)}`} aria-current={g.guest.login === pick ? "true" : undefined}>
                  {g.name} {g.liveViewers != null && <b>live {num(g.liveViewers)}</b>}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <section className="block" id="vorschlaege">
        <div className="wrap">
          <h2 className="t-2">Vorschläge ({candidates.length})</h2>
          <p className="muted">
            Stündlich durchsucht der Tracker alle deutschsprachigen Minecraft-Streams auf Twitch nach CraftAttack im Titel. Hier stehen Kanäle, die weder Teilnehmer noch Gast
            sind. „Gast“ nimmt den Kanal in die Erfassung auf (ab der nächsten Minute), „Kein Gast“ blendet ihn dauerhaft aus. Der Titel allein unterscheidet Nachahmer-Server
            nicht sicher, deshalb vorher kurz in den Stream schauen.
          </p>
          <Candidates items={candidates} endpoint={`${root}/gaeste/daten`} />
        </div>
      </section>
      {view ? (
        <Detail v={view} guests={Object.fromEntries(list.map((g) => [g.guest.login, g.name]))} />
      ) : (
        <section className="block">
          <div className="wrap">
            <p>Unbekannter Gast.</p>
          </div>
        </section>
      )}
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/gaeste">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Gast-Streamer" figs={8} />}>
      <Inner {...props} />
    </Suspense>
  );
}
