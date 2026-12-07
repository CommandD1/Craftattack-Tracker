import { Fig } from "@/components/Fig";
import { DataTable } from "@/components/DataTable";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { dmTimeFmt } from "@/lib/ui/dateFormats";
import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { previewGate } from "@/lib/preview/preview";
import { loadChatQuality, type QualityAgg } from "@/lib/preview/chatQuality";
import { num, percentText } from "@/lib/ui/format";
import { loadTracker } from "@/lib/core/data";
import "../../../../youtube/youtube.css";

export const metadata: Metadata = { title: "Chat-Qualität" };

const KIND: Record<string, string> = { chat: "Nachrichten", advancement: "Erfolge", join: "Beitritte", leave: "Abgänge", death: "Tode", waypoint: "Wegpunkte" };
const RAW: Record<string, string> = { line: "als Zeile gedeutet", cont: "an Zeile davor angehängt", dup: "doppelt", ungenutzt: "nicht gedeutet" };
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
    <DataTable
      head={[
        label,
        { label: "Zeilen", num: true },
        { label: "zeigbar", num: true, hint: "Spieler erkannt, mind. 80 % bekannte Wörter, kein Zeichenmüll" },
        "",
        { label: "Name erkannt", num: true },
        { label: "bekannte Wörter", num: true, hint: "Wörter, die in Zeilen aus mindestens 3 VODs vorkommen" },
        { label: "Müll", num: true, hint: "Zeichen außerhalb normaler Schrift, typische Texterkennungs-Reste" },
        { label: "Fehler je Zeichen", num: true, hint: "Zeichenfehler gegen den Mehrheitstext, nur bei Nachrichten mit mindestens 3 Lesungen" },
      ]}
    >
      {rows.map((r) => (
        <tr key={keyOf(r)}>
          <td>{keyOf(r)}</td>
          <td className="yt-num">{num(r.n)}</td>
          <td className="yt-num">
            <strong>{percentText(r.good)}</strong>
          </td>
          <td className="yt-barcell">
            <Bar v={r.good} />
          </td>
          <td className="yt-num">{percentText(r.name)}</td>
          <td className="yt-num">{percentText(r.words)}</td>
          <td className="yt-num">{percentText(r.junk)}</td>
          <td className="yt-num">{r.cer == null ? "–" : `${percentText(r.cer)} (${num(r.cerN)})`}</td>
        </tr>
      ))}
    </DataTable>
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
    <Section id="cq-liege" title="„liege wie“" tone="paper" className="cq-liege">
      <p className="yt-lead">
        Der Insider heißt „geh schlafen“. Gezählt sind alle Lesarten der Texterkennung („liege wie“, „liege uie“, „liege wis“, „liege …“). Zuerst{" "}
        {f ? (
          <>
            von <b>{name(f.player)}</b> am {dmTimeFmt.format(new Date(f.at))} Uhr, eine halbe Stunde nach Staffelstart
          </>
        ) : null}
        ; die nächsten folgten innerhalb von Minuten.
      </p>
      <dl className="grid st-figs" style={{ marginTop: 16 }}>
        <Fig tone="white" label="Mal geschrieben">{num(l.n)}</Fig>
        <Fig tone="white" label="von Spielern">{num(l.players)}</Fig>
        <Fig tone="white" label="aller Nachrichten">{percentText(l.share)}</Fig>
        <Fig tone="white" label="Wellen (≥ 3 Spieler)" hint="Nachrichten im Abstand von höchstens 3 Minuten">{`${num(l.waves)} (${num(l.bigWaves)})`}</Fig>
      </dl>

      <div className="cq-liege__grid">
        <div>
          <h3 className="t-3">Wer am meisten</h3>
          <DataTable
            head={[
              "Spieler",
              { label: "Mal", num: true },
              { label: "seiner Nachrichten", num: true, hint: "Anteil an seinen eigenen Chatnachrichten" },
              "",
            ]}
          >
            {l.top.map((t) => (
              <tr key={t.player}>
                <td>{name(t.player)}</td>
                <td className="yt-num">{num(t.n)}</td>
                <td className="yt-num">
                  <strong>{percentText(t.share)}</strong>
                </td>
                <td className="yt-barcell">
                  <Bar v={t.share} />
                </td>
              </tr>
            ))}
          </DataTable>
        </div>
        <div>
          <h3 className="t-3">Größte Wellen</h3>
          <ul className="cq-liege__waves">
            {l.biggest.map((w) => (
              <li key={w.at}>
                <b>{dmTimeFmt.format(new Date(w.at))}</b> · {w.players.length} Spieler, {num(w.n)} Nachrichten in {w.min} Min.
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
          <span key={d.day} title={`${dayFmt(d.day)}: ${percentText(d.share)} (${num(d.n)}×)`} style={{ "--h": d.share / maxDay } as React.CSSProperties} data-death={d.day === "2026-11-01" ? "" : undefined}>
            <small>{dayFmt(d.day)}</small>
          </span>
        ))}
      </div>

      <h3 className="t-3" style={{ marginTop: 32 }}>
        Über den Tag
      </h3>
      <p className="muted">
        Anteil an allen Nachrichten je Stunde (deutsche Zeit). Am höchsten um {peakHour.hour} Uhr ({percentText(peakHour.share)}) – nicht spät abends.
      </p>
      <div className="cq-cols cq-cols--hours" role="img" aria-label="Anteil von liege wie je Stunde">
        {l.byHour.map((h) => (
          <span key={h.hour} title={`${h.hour}–${h.hour + 1} Uhr: ${percentText(h.share)} (${num(h.n)}×)`} style={{ "--h": (h.share ?? 0) / maxHour } as React.CSSProperties}>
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
    </Section>
  );
}

async function Inner(props: PageProps<"/vorschau/[key]/chat/qualitaet">) {
  const root = await previewGate(props.params);
  const [q, { state }] = await Promise.all([loadChatQuality(), loadTracker()]);
  const name = (id: string) => state.players[id]?.name ?? id;
  if (!q)
    return (
      <Section>
        <p>Noch keine Auswertung (scripts/chat/chat-quality.mjs im Scan-Projekt).</p>
      </Section>
    );
  const showable = q.eventsShowable;
  const multi = showable["≥2 Lesungen"];
  const maxDay = Math.max(1, ...(q.byDay ?? []).map((d) => d.ocr));
  const rawTotal = (q.raw ?? []).reduce((s, r) => s + r.n, 0);
  return (
    <div className="cq">
      <PageHead eyebrow={<>Vorschau · <Link href={`${root}/chat`}>Ingame-Chat</Link></>} title="Wie gut liest der Scan den Chat?">
        <p className="lead">
          Der VOD-Scan liest den Ingame-Chat per Texterkennung aus Stream-Aufnahmen; dieselbe Zeile steht in mehreren Streams und wird so mehrfach gelesen. Hier alle
          Messungen auf einen Blick, Stand {dmTimeFmt.format(new Date(q.made))} Uhr.
        </p>
      </PageHead>

      <Section tone="ink" tight>
        <dl className="grid st-figs">
          <Fig tone="white" label="Gelesene Chatzeilen">{num(q.total.n)}</Fig>
          <Fig tone="white" label="davon zeigbar" hint="Spieler erkannt, mind. 80 % bekannte Wörter, kein Zeichenmüll">{percentText(q.total.good)}</Fig>
          <Fig tone="white" label="Name erkannt">{percentText(q.total.name)}</Fig>
          <Fig tone="white" label="Fehler je Zeichen" hint="gegen den Mehrheitstext derselben Nachricht">{percentText(q.total.cer)}</Fig>
        </dl>
        <p className="cq-note">
          Nachrichten (zusammengefasste Lesungen): {num(showable.alle.n)}, davon {percentText(showable.alle.pct)} zeigbar. Mit mindestens 2 Lesungen {percentText(multi?.pct)}, mit nur
          einer {percentText(showable["1 Lesung"]?.pct)}.
        </p>
      </Section>

      {q.kinds && (
        <Section title="Ereignisse nach Art" tone="paper">
          <p className="yt-lead">
            Aus allen Lesungen zusammengefasst. „Sicher“ = Spieler automatisch oder per Regel aus der Handprüfung zugeordnet; „offen“ = Name unklar, „fremd“ = kein
            Teilnehmer.
          </p>
          <DataTable
            head={[
              "Art",
              { label: "Ereignisse", num: true },
              { label: "sicher", num: true },
              "",
              { label: "≥ 2 Lesungen", num: true },
              { label: "offen", num: true },
              { label: "fremd", num: true },
            ]}
          >
            {q.kinds.map((k) => (
              <tr key={k.kind}>
                <td>{KIND[k.kind] ?? k.kind}</td>
                <td className="yt-num">{num(k.n)}</td>
                <td className="yt-num">
                  <strong>{percentText((100 * k.ok) / Math.max(1, k.n))}</strong>
                </td>
                <td className="yt-barcell">
                  <Bar v={k.ok} max={k.n} />
                </td>
                <td className="yt-num">{percentText((100 * k.multi) / Math.max(1, k.n))}</td>
                <td className="yt-num">{num(k.open)}</td>
                <td className="yt-num">{num(k.foreign)}</td>
              </tr>
            ))}
          </DataTable>
        </Section>
      )}

      {q.tracker && (
        <Section title="Abgleich mit dem Tracker" tone="paper">
          <p className="yt-lead">
            Beitritte, Abgänge und Tode kennt auch der Tracker (craftattack.one, etwa jede Minute). Treffer = derselbe Spieler hat beim anderen ein gleiches Ereignis
            innerhalb von ±3 Minuten. Links: Wie viele Chat-Ereignisse der Tracker bestätigt (ohne Tracker-Lücken). Rechts: Wie viele Tracker-Ereignisse der Chat
            kennt – nur in Minuten, in denen überhaupt ein Stream gelesen wurde. Der Tracker übersieht kurze Neuverbindungen (Abgang und Beitritt zwischen zwei
            Abfragen), deshalb liegt die linke Seite niedriger, als die Lesequalität ist.
          </p>
          <DataTable
            head={[
              "Art",
              { label: "im Chat", num: true },
              { label: "vom Tracker bestätigt", num: true },
              "",
              { label: "im Tracker (gelesene Zeit)", num: true },
              { label: "im Chat gefunden", num: true },
              "",
            ]}
          >
            {q.tracker.map((t) => (
              <tr key={t.kind}>
                <td>{KIND[t.kind] ?? t.kind}</td>
                <td className="yt-num">{num(t.chat)}</td>
                <td className="yt-num">
                  <strong>{percentText(t.precision)}</strong>
                </td>
                <td className="yt-barcell">
                  <Bar v={t.precision} />
                </td>
                <td className="yt-num">{num(t.tracker)}</td>
                <td className="yt-num">
                  <strong>{percentText(t.recall)}</strong>
                </td>
                <td className="yt-barcell">
                  <Bar v={t.recall} />
                </td>
              </tr>
            ))}
          </DataTable>
        </Section>
      )}

      {q.byDay && (
        <Section title="Abdeckung je Tag" tone="paper">
          <p className="yt-lead">Gelesene Bilder mit Chat-Texterkennung je Tag, dazu die sicheren Ereignisse und wie viele Spieler darin vorkommen.</p>
          <DataTable
            head={[
              "Tag",
              { label: "Bilder", num: true },
              { label: "mit Texterkennung", num: true },
              "",
              { label: "mit Chatzeilen", num: true },
              { label: "Ereignisse", num: true },
              { label: "Nachrichten", num: true },
              { label: "Spieler", num: true },
            ]}
          >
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
          </DataTable>
        </Section>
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
        <Section title="Rohzeilen der Texterkennung" tone="paper">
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
                  {num(r.n)} ({percentText((100 * r.n) / Math.max(1, rawTotal))})
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {q.liege && <LiegeWie l={q.liege} name={name} />}

      {q.samples && (
        <Section tone="paper" wrap="cq-samples">
          <div>
            <h3 className="t-3">Zufällige Nachrichten mit ≥ 2 Lesungen</h3>
            <ul>
              {q.samples.gut.map((m, i) => (
                <li key={i}>
                  <small className="muted">{dmTimeFmt.format(new Date(m.at))}</small> <b>{m.player}</b>: {m.text} <small className="muted">({m.reads}×)</small>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="t-3">Zufällige Nachrichten mit nur einer Lesung</h3>
            <ul>
              {q.samples.eineLesung.map((m, i) => (
                <li key={i}>
                  <small className="muted">{dmTimeFmt.format(new Date(m.at))}</small> <b>{m.player}</b>: {m.text}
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
        </Section>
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
