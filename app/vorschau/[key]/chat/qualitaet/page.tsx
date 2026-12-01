import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { FigValue } from "@/components/FigValue";
import { previewGate } from "@/lib/preview";
import { loadChatQuality, type QualityAgg } from "@/lib/chatQuality";
import { num } from "@/lib/format";
import { loadTracker } from "@/lib/data";
import "../../../../youtube/youtube.css";

export const metadata: Metadata = { title: "Chat-Qualität" };

const KIND: Record<string, string> = { chat: "Nachrichten", advancement: "Erfolge", join: "Beitritte", leave: "Abgänge", death: "Tode", waypoint: "Wegpunkte" };
const RAW: Record<string, string> = { line: "als Zeile gedeutet", cont: "an Zeile davor angehängt", dup: "doppelt", ungenutzt: "nicht gedeutet" };
const pct = (v: number | null | undefined) => (v == null ? "–" : `${v.toLocaleString("de-DE", { maximumFractionDigits: 1 })} %`);
const when = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const dayFmt = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;

function Bar({ v, max = 100, tone }: { v: number; max?: number; tone?: "good" | "bad" }) {
  return (
    <span className="yt-bar" data-tone={tone}>
      <i style={{ width: `${max > 0 ? Math.max(0.5, Math.min(100, (v / max) * 100)) : 0}%` }} />
    </span>
  );
}

/** Tabelle der Qualitätsmaße je Gruppe */
function AggTable({ rows, label, keyOf }: { rows: QualityAgg[]; label: string; keyOf: (r: QualityAgg) => string }) {
  return (
    <div className="yt-scroll">
      <table className="yt-table">
        <thead>
          <tr>
            <th>{label}</th>
            <th className="yt-num">Zeilen</th>
            <th className="yt-num" title="Spieler erkannt, mind. 80 % bekannte Wörter, kein Zeichenmüll">zeigbar</th>
            <th aria-hidden="true" />
            <th className="yt-num">Name erkannt</th>
            <th className="yt-num" title="Wörter, die in Zeilen aus mindestens 3 VODs vorkommen">bekannte Wörter</th>
            <th className="yt-num" title="Zeichen außerhalb normaler Schrift, typische Texterkennungs-Reste">Müll</th>
            <th className="yt-num" title="Zeichenfehler gegen den Mehrheitstext, nur bei Nachrichten mit mindestens 3 Lesungen">Fehler je Zeichen</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={keyOf(r)}>
              <td>{keyOf(r)}</td>
              <td className="yt-num">{num(r.n)}</td>
              <td className="yt-num">
                <strong>{pct(r.good)}</strong>
              </td>
              <td className="yt-barcell">
                <Bar v={r.good} />
              </td>
              <td className="yt-num">{pct(r.name)}</td>
              <td className="yt-num">{pct(r.words)}</td>
              <td className="yt-num">{pct(r.junk)}</td>
              <td className="yt-num">{r.cer == null ? "–" : `${pct(r.cer)} (${num(r.cerN)})`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Insider „liege wie“ (= geh schlafen) im Ingame-Chat */
function LiegeWie({ l, name }: { l: NonNullable<Awaited<ReturnType<typeof loadChatQuality>>>["liege"] & object; name: (id: string) => string }) {
  const maxDay = Math.max(1, ...l.byDay.map((d) => d.share));
  const maxHour = Math.max(1, ...l.byHour.map((h) => h.share ?? 0));
  const peakHour = [...l.byHour].sort((a, b) => (b.share ?? 0) - (a.share ?? 0))[0];
  const ratio = (a: number, b: number) => (b > 0 ? (a / b).toLocaleString("de-DE", { maximumFractionDigits: 2, minimumFractionDigits: 2 }) : "–");
  const f = l.first[0];
  return (
    <section className="block cq-liege" data-tone="paper" aria-labelledby="cq-liege">
      <div className="wrap">
        <h2 className="t-2" id="cq-liege">
          „liege wie“
        </h2>
        <p className="yt-lead">
          Der Insider heißt „geh schlafen“. Gezählt sind alle Lesarten der Texterkennung („liege wie“, „liege uie“, „liege wis“, „liege …“). Zuerst{" "}
          {f ? (
            <>
              von <b>{name(f.player)}</b> am {when.format(new Date(f.at))} Uhr, eine halbe Stunde nach Staffelstart
            </>
          ) : null}
          ; die nächsten folgten innerhalb von Minuten.
        </p>
        <dl className="grid st-figs" style={{ marginTop: 16 }}>
          <div className="box st-fig" data-tone="white">
            <dt>Mal geschrieben</dt>
            <FigValue>{num(l.n)}</FigValue>
          </div>
          <div className="box st-fig" data-tone="white">
            <dt>von Spielern</dt>
            <FigValue>{num(l.players)}</FigValue>
          </div>
          <div className="box st-fig" data-tone="white">
            <dt>aller Nachrichten</dt>
            <FigValue>{pct(l.share)}</FigValue>
          </div>
          <div className="box st-fig" data-tone="white">
            <dt title="Nachrichten im Abstand von höchstens 3 Minuten">Wellen (≥ 3 Spieler)</dt>
            <FigValue>{`${num(l.waves)} (${num(l.bigWaves)})`}</FigValue>
          </div>
        </dl>

        <div className="cq-liege__grid">
          <div>
            <h3 className="t-3">Wer am meisten</h3>
            <div className="yt-scroll">
              <table className="yt-table">
                <thead>
                  <tr>
                    <th>Spieler</th>
                    <th className="yt-num">Mal</th>
                    <th className="yt-num" title="Anteil an seinen eigenen Chatnachrichten">seiner Nachrichten</th>
                    <th aria-hidden="true" />
                  </tr>
                </thead>
                <tbody>
                  {l.top.map((t) => (
                    <tr key={t.player}>
                      <td>{name(t.player)}</td>
                      <td className="yt-num">{num(t.n)}</td>
                      <td className="yt-num">
                        <strong>{pct(t.share)}</strong>
                      </td>
                      <td className="yt-barcell">
                        <Bar v={t.share} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <h3 className="t-3">Größte Wellen</h3>
            <ul className="cq-liege__waves">
              {l.biggest.map((w) => (
                <li key={w.at}>
                  <b>{when.format(new Date(w.at))}</b> · {w.players.length} Spieler, {num(w.n)} Nachrichten in {w.min} Min.
                  <br />
                  <small className="muted">{w.players.map(name).join(", ")}</small>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <h3 className="t-3" style={{ marginTop: 32 }}>
          Über die Staffel
        </h3>
        <p className="muted">Anteil an allen gelesenen Nachrichten des Tages (nur Tage mit mindestens 50 Nachrichten).</p>
        <div className="cq-cols" role="img" aria-label="Anteil von liege wie je Tag">
          {l.byDay.map((d) => (
            <span key={d.day} title={`${dayFmt(d.day)}: ${pct(d.share)} (${num(d.n)}×)`} style={{ "--h": d.share / maxDay } as React.CSSProperties} data-death={d.day === "2026-11-01" ? "" : undefined}>
              <small>{dayFmt(d.day)}</small>
            </span>
          ))}
        </div>

        <h3 className="t-3" style={{ marginTop: 32 }}>
          Über den Tag
        </h3>
        <p className="muted">
          Anteil an allen Nachrichten je Stunde (deutsche Zeit). Am höchsten um {peakHour.hour} Uhr ({pct(peakHour.share)}) – nicht spät abends.
        </p>
        <div className="cq-cols cq-cols--hours" role="img" aria-label="Anteil von liege wie je Stunde">
          {l.byHour.map((h) => (
            <span key={h.hour} title={`${h.hour}–${h.hour + 1} Uhr: ${pct(h.share)} (${num(h.n)}×)`} style={{ "--h": (h.share ?? 0) / maxHour } as React.CSSProperties}>
              <small>{h.hour % 3 === 0 ? h.hour : ""}</small>
            </span>
          ))}
        </div>

        <h3 className="t-3" style={{ marginTop: 32 }}>
          Schickt es wirklich jemanden schlafen?
        </h3>
        <p className="yt-lead">
          Eher nicht: In den 10 Minuten nach Beginn einer Welle gehen nicht mehr Spieler offline als in den 10 Minuten davor – {num(l.leaves.after)} zu{" "}
          {num(l.leaves.before)} Abgängen (Verhältnis {ratio(l.leaves.after, l.leaves.before)}), bei Wellen mit mindestens 3 Spielern {num(l.leaves.bigAfter)} zu{" "}
          {num(l.leaves.bigBefore)} ({ratio(l.leaves.bigAfter, l.leaves.bigBefore)}). Zusammen mit dem Höhepunkt am Nachmittag: ein Running Gag, den man den ganzen Tag
          schreibt.
        </p>
      </div>
    </section>
  );
}

async function Inner(props: PageProps<"/vorschau/[key]/chat/qualitaet">) {
  const root = await previewGate(props.params);
  const [q, { state }] = await Promise.all([loadChatQuality(), loadTracker()]);
  const name = (id: string) => state.players[id]?.name ?? id;
  if (!q)
    return (
      <section className="block">
        <div className="wrap">
          <p>Noch keine Auswertung (scripts/chat/chat-quality.mjs im Scan-Projekt).</p>
        </div>
      </section>
    );
  const showable = q.eventsShowable;
  const multi = showable["≥2 Lesungen"];
  const maxDay = Math.max(1, ...(q.byDay ?? []).map((d) => d.ocr));
  const rawTotal = (q.raw ?? []).reduce((s, r) => s + r.n, 0);
  return (
    <div className="cq">
      <section className="block page-head" data-tone="ender">
        <div className="wrap">
          <p className="eyebrow">
            Vorschau · <Link href={`${root}/chat`}>Ingame-Chat</Link>
          </p>
          <h1>Wie gut liest der Scan den Chat?</h1>
          <p className="lead">
            Der VOD-Scan liest den Ingame-Chat per Texterkennung aus Stream-Aufnahmen; dieselbe Zeile steht in mehreren Streams und wird so mehrfach gelesen. Hier alle
            Messungen auf einen Blick, Stand {when.format(new Date(q.made))} Uhr.
          </p>
        </div>
      </section>

      <section className="block block--tight" data-tone="ink">
        <div className="wrap">
          <dl className="grid st-figs">
            <div className="box st-fig" data-tone="white">
              <dt>Gelesene Chatzeilen</dt>
              <FigValue>{num(q.total.n)}</FigValue>
            </div>
            <div className="box st-fig" data-tone="white">
              <dt title="Spieler erkannt, mind. 80 % bekannte Wörter, kein Zeichenmüll">davon zeigbar</dt>
              <FigValue>{pct(q.total.good)}</FigValue>
            </div>
            <div className="box st-fig" data-tone="white">
              <dt>Name erkannt</dt>
              <FigValue>{pct(q.total.name)}</FigValue>
            </div>
            <div className="box st-fig" data-tone="white">
              <dt title="gegen den Mehrheitstext derselben Nachricht">Fehler je Zeichen</dt>
              <FigValue>{pct(q.total.cer)}</FigValue>
            </div>
          </dl>
          <p className="cq-note">
            Nachrichten (zusammengefasste Lesungen): {num(showable.alle.n)}, davon {pct(showable.alle.pct)} zeigbar. Mit mindestens 2 Lesungen {pct(multi?.pct)}, mit nur
            einer {pct(showable["1 Lesung"]?.pct)}.
          </p>
        </div>
      </section>

      {q.kinds && (
        <section className="block" data-tone="paper">
          <div className="wrap">
            <h2 className="t-2">Ereignisse nach Art</h2>
            <p className="yt-lead">
              Aus allen Lesungen zusammengefasst. „Sicher“ = Spieler automatisch oder per Regel aus der Handprüfung zugeordnet; „offen“ = Name unklar, „fremd“ = kein
              Teilnehmer.
            </p>
            <div className="yt-scroll">
              <table className="yt-table">
                <thead>
                  <tr>
                    <th>Art</th>
                    <th className="yt-num">Ereignisse</th>
                    <th className="yt-num">sicher</th>
                    <th aria-hidden="true" />
                    <th className="yt-num">≥ 2 Lesungen</th>
                    <th className="yt-num">offen</th>
                    <th className="yt-num">fremd</th>
                  </tr>
                </thead>
                <tbody>
                  {q.kinds.map((k) => (
                    <tr key={k.kind}>
                      <td>{KIND[k.kind] ?? k.kind}</td>
                      <td className="yt-num">{num(k.n)}</td>
                      <td className="yt-num">
                        <strong>{pct((100 * k.ok) / Math.max(1, k.n))}</strong>
                      </td>
                      <td className="yt-barcell">
                        <Bar v={k.ok} max={k.n} />
                      </td>
                      <td className="yt-num">{pct((100 * k.multi) / Math.max(1, k.n))}</td>
                      <td className="yt-num">{num(k.open)}</td>
                      <td className="yt-num">{num(k.foreign)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {q.tracker && (
        <section className="block" data-tone="paper">
          <div className="wrap">
            <h2 className="t-2">Abgleich mit dem Tracker</h2>
            <p className="yt-lead">
              Beitritte, Abgänge und Tode kennt auch der Tracker (craftattack.one, etwa jede Minute). Treffer = derselbe Spieler hat beim anderen ein gleiches Ereignis
              innerhalb von ±3 Minuten. Links: Wie viele Chat-Ereignisse der Tracker bestätigt (ohne Tracker-Lücken). Rechts: Wie viele Tracker-Ereignisse der Chat
              kennt – nur in Minuten, in denen überhaupt ein Stream gelesen wurde. Der Tracker übersieht kurze Neuverbindungen (Abgang und Beitritt zwischen zwei
              Abfragen), deshalb liegt die linke Seite niedriger, als die Lesequalität ist.
            </p>
            <div className="yt-scroll">
              <table className="yt-table">
                <thead>
                  <tr>
                    <th>Art</th>
                    <th className="yt-num">im Chat</th>
                    <th className="yt-num">vom Tracker bestätigt</th>
                    <th aria-hidden="true" />
                    <th className="yt-num">im Tracker (gelesene Zeit)</th>
                    <th className="yt-num">im Chat gefunden</th>
                    <th aria-hidden="true" />
                  </tr>
                </thead>
                <tbody>
                  {q.tracker.map((t) => (
                    <tr key={t.kind}>
                      <td>{KIND[t.kind] ?? t.kind}</td>
                      <td className="yt-num">{num(t.chat)}</td>
                      <td className="yt-num">
                        <strong>{pct(t.precision)}</strong>
                      </td>
                      <td className="yt-barcell">
                        <Bar v={t.precision} />
                      </td>
                      <td className="yt-num">{num(t.tracker)}</td>
                      <td className="yt-num">
                        <strong>{pct(t.recall)}</strong>
                      </td>
                      <td className="yt-barcell">
                        <Bar v={t.recall} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {q.byDay && (
        <section className="block" data-tone="paper">
          <div className="wrap">
            <h2 className="t-2">Abdeckung je Tag</h2>
            <p className="yt-lead">Gelesene Bilder mit Chat-Texterkennung je Tag, dazu die sicheren Ereignisse und wie viele Spieler darin vorkommen.</p>
            <div className="yt-scroll">
              <table className="yt-table">
                <thead>
                  <tr>
                    <th>Tag</th>
                    <th className="yt-num">Bilder</th>
                    <th className="yt-num">mit Texterkennung</th>
                    <th aria-hidden="true" />
                    <th className="yt-num">mit Chatzeilen</th>
                    <th className="yt-num">Ereignisse</th>
                    <th className="yt-num">Nachrichten</th>
                    <th className="yt-num">Spieler</th>
                  </tr>
                </thead>
                <tbody>
                  {q.byDay.map((d) => (
                    <tr key={d.d}>
                      <td>{dayFmt(d.d)}</td>
                      <td className="yt-num">{num(d.frames)}</td>
                      <td className="yt-num">{num(d.ocr)}</td>
                      <td className="yt-barcell">
                        <Bar v={d.ocr} max={maxDay} />
                      </td>
                      <td className="yt-num">{num(d.with_lines)}</td>
                      <td className="yt-num">{num(d.events)}</td>
                      <td className="yt-num">{num(d.chat)}</td>
                      <td className="yt-num">{num(d.players)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      <section className="block" data-tone="paper">
        <div className="wrap stack" style={{ "--stack": "32px" } as React.CSSProperties}>
          <div>
            <h2 className="t-2">Wovon die Qualität abhängt</h2>
            <p className="yt-lead">Nachrichtenzeilen, aufgeschlüsselt. GUI-Skala = Bildpunkte je Schriftpixel (größer = besser lesbar); „?“ = ohne erkannte Hotbar.</p>
          </div>
          <AggTable rows={q.byWeek} label="Woche ab" keyOf={(r) => dayFmt(`2026-${(r as typeof q.byWeek[number]).week}`)} />
          <AggTable rows={q.byHud} label="GUI-Skala" keyOf={(r) => (r as typeof q.byHud[number]).hud} />
          <AggTable rows={q.byHeight} label="Bildhöhe" keyOf={(r) => (r as typeof q.byHeight[number]).h} />
          <AggTable rows={q.byWorker} label="Rechner" keyOf={(r) => (r as typeof q.byWorker[number]).worker} />
          <div>
            <h3 className="t-3">Streams, schlechteste zuerst</h3>
            <AggTable rows={q.bySource} label="Stream" keyOf={(r) => (r as typeof q.bySource[number]).source} />
          </div>
        </div>
      </section>

      {q.raw && (
        <section className="block" data-tone="paper">
          <div className="wrap">
            <h2 className="t-2">Rohzeilen der Texterkennung</h2>
            <p className="yt-lead">
              Alles, was die Texterkennung im Chatbereich gelesen hat. „Nicht gedeutet“ ist überwiegend kein Chat (Spielwelt, Overlays, leere Bereiche) – Beispiele
              unten.
            </p>
            <ul className="cq-raw">
              {q.raw.map((r) => (
                <li key={r.used}>
                  <span>{RAW[r.used] ?? r.used}</span>
                  <Bar v={r.n} max={rawTotal} />
                  <span className="num">
                    {num(r.n)} ({pct((100 * r.n) / Math.max(1, rawTotal))})
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {q.liege && <LiegeWie l={q.liege} name={name} />}

      {q.samples && (
        <section className="block" data-tone="paper">
          <div className="wrap cq-samples">
            <div>
              <h3 className="t-3">Zufällige Nachrichten mit ≥ 2 Lesungen</h3>
              <ul>
                {q.samples.gut.map((m, i) => (
                  <li key={i}>
                    <small className="muted">{when.format(new Date(m.at))}</small> <b>{m.player}</b>: {m.text} <small className="muted">({m.reads}×)</small>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="t-3">Zufällige Nachrichten mit nur einer Lesung</h3>
              <ul>
                {q.samples.eineLesung.map((m, i) => (
                  <li key={i}>
                    <small className="muted">{when.format(new Date(m.at))}</small> <b>{m.player}</b>: {m.text}
                  </li>
                ))}
              </ul>
            </div>
            {q.samples.haeufig && (
              <div>
                <h3 className="t-3">Häufigste Nachrichten</h3>
                <p className="muted">Derselbe Text von vielen Spielern ist oft eine abgeschnittene Zeile (Symbol oder Gegenstand am Ende, das die Texterkennung nicht liest).</p>
                <ul>
                  {q.samples.haeufig.map((m) => (
                    <li key={m.text}>
                      „{m.text}“ <small className="muted">({num(m.n)}× von {num(m.players)} Spielern)</small>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div>
              <h3 className="t-3">Häufigste unklare Namen</h3>
              <p className="muted">Zuordnen auf der Seite <Link href={`${root}/chat`}>Ingame-Chat aufräumen</Link>.</p>
              <ul>
                {q.samples.offen.map((m) => (
                  <li key={m.name}>
                    <b>{m.name}</b> <small className="muted">({m.n}×)</small> {m.text ? `„${m.text.slice(0, 60)}“` : ""}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="t-3">Zufällige nicht gedeutete Rohzeilen</h3>
              <ul className="cq-mono">
                {q.samples.ungenutzt.map((m, i) => (
                  <li key={i}>
                    {m.text.replace(/\s+/g, " ").slice(0, 90)} <small className="muted">(Sicherheit {m.conf})</small>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/chat/qualitaet">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Chat-Qualität" figs={4} />}>
      <Inner {...props} />
    </Suspense>
  );
}
