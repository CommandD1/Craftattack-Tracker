import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { DataTable } from "@/components/DataTable";
import { Explain } from "@/components/Explain";
import { Fig } from "@/components/Fig";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { SegLinks } from "@/components/Seg";
import { ShowMore } from "@/components/ShowMore";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { previewGate } from "@/lib/preview/preview";
import { BUCKETS, getSubLengths, type SubChannel, type SubDay } from "@/lib/preview/subLengths";
import { getViewerTides } from "@/lib/preview/viewerTides";
import { num } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";
import "./abos.css";

export const metadata: Metadata = { title: "Abos" };

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : "–");
const mon = (v: number | null) => (v == null ? "–" : v.toLocaleString("de-DE", { maximumFractionDigits: 1 }));
const C_NEU = "#9ad0ff", C_RE = "var(--ink)", C_GIFT = "rgb(140 90 255)";

function Hist({ rows, total }: { rows: [number, number][]; total: number }) {
  const max = Math.max(1, ...rows.map((r) => r[0]));
  return (
    <div className="abos-hist">
      {rows.map(([n, s], i) => (
        <div key={i} style={{ display: "contents" }}>
          <span>{BUCKETS[i].label} M.</span>
          <span className="abos-hist__bar" title={`${num(n)} Meldungen (${pct(n, total)}), davon ${num(s)} während der Streamer auf dem Server war`}>
            <i style={{ width: `${(n / max) * 100}%` }} />
            <b style={{ width: `${(s / max) * 100}%` }} />
          </span>
          <span className="abos-hist__n">{num(n)}</span>
        </div>
      ))}
    </div>
  );
}

function Days({ days }: { days: SubDay[] }) {
  const W = 1000, H = 220, P = 26;
  const max = Math.max(1, ...days.map((d) => d.neu + d.re + d.gift));
  const amax = Math.max(1, ...days.map((d) => d.avg ?? 0));
  const bw = (W - P) / Math.max(1, days.length);
  const y = (v: number) => H - P - (v / max) * (H - 2 * P);
  const ya = (v: number) => H - P - (v / amax) * (H - 2 * P);
  const line = days.map((d, i) => (d.avg == null ? null : `${P + i * bw + bw / 2},${ya(d.avg).toFixed(1)}`)).filter(Boolean).join(" ");
  return (
    <svg className="abos-days" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Abo-Meldungen je Tag">
      {days.map((d, i) => {
        const x = P + i * bw;
        const a = y(d.neu), b = y(d.neu + d.re), c = y(d.neu + d.re + d.gift);
        return (
          <g key={d.day}>
            <title>{`${d.day.slice(8)}.${d.day.slice(5, 7)}.: ${num(d.neu)} neu · ${num(d.re)} verlängert (Ø ${mon(d.avg)} Monate) · ${num(d.gift)} verschenkt`}</title>
            <rect x={x} y={a} width={bw * 0.85} height={H - P - a} fill={C_NEU} />
            <rect x={x} y={b} width={bw * 0.85} height={a - b} fill={C_RE} />
            <rect x={x} y={c} width={bw * 0.85} height={b - c} fill={C_GIFT} />
            {(d.day.endsWith("-01") || d.day.endsWith("-15") || i === 0) && (
              <text x={x} y={H - 8}>{`${d.day.slice(8)}.${d.day.slice(5, 7)}.`}</text>
            )}
          </g>
        );
      })}
      <polyline points={line} fill="none" stroke="#ff7a3d" strokeWidth={2} />
      <text x={P} y={14}>{num(max)} / Tag</text>
      <text x={W - 4} y={14} textAnchor="end" fill="#ff7a3d">Ø Monate (bis {mon(amax)})</text>
    </svg>
  );
}


function Scatter({ ch, name }: { ch: SubChannel[]; name: (id: string) => string }) {
  const W = 900, H = 400, P = 44;
  const pts = ch.filter((c) => c.re >= 100 && c.avg != null);
  const ymax = Math.ceil(Math.max(12, ...pts.map((c) => c.avg ?? 0)) / 12) * 12;
  const tmax = Math.max(1, ...pts.map((c) => c.neu + c.re + c.gift));
  const xs = (v: number) => P + v * (W - 2 * P);
  const ys = (v: number) => H - P - (v / ymax) * (H - 2 * P);
  return (
    <svg className="abos-days" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Neue Abos gegen Abo-Dauer">
      {[0, 0.25, 0.5, 0.75, 1].map((v) => (
        <g key={v}><line x1={xs(v)} x2={xs(v)} y1={P} y2={H - P} stroke="#0001" /><text x={xs(v)} y={H - P + 16} textAnchor="middle">{`${v * 100} %`}</text></g>
      ))}
      {Array.from({ length: ymax / 12 + 1 }, (_, i) => i * 12).map((v) => (
        <g key={v}><line x1={P} x2={W - P} y1={ys(v)} y2={ys(v)} stroke="#0001" /><text x={P - 6} y={ys(v) + 4} textAnchor="end">{v}</text></g>
      ))}
      <text x={W - P} y={H - 6} textAnchor="end">Anteil neuer Abos (statt Verlängerung) →</text>
      <text x={P} y={16}>↑ Ø Monate bei Verlängerung</text>
      {pts.map((c) => {
        const t = c.neu + c.re + c.gift, x = xs(c.neu / (c.neu + c.re)), y = ys(c.avg ?? 0), r = 3 + 14 * Math.sqrt(t / tmax);
        return (
          <g key={c.id}>
            <title>{`${name(c.id)}: ${num(t)} Meldungen, ${pct(c.neu, c.neu + c.re)} neu, Ø ${mon(c.avg)} Monate, ${pct(c.gift, t)} verschenkt`}</title>
            <circle cx={x} cy={y} r={r} fill="rgb(140 90 255 / 0.35)" stroke="rgb(90 50 200)" />
            {t >= tmax * 0.12 && <text x={x + r + 3} y={y + 4}>{name(c.id)}</text>}
          </g>
        );
      })}
    </svg>
  );
}

function Hours({ hours }: { hours: [number, number][] }) {
  const max = Math.max(1, ...hours.map(([a, b]) => a + b));
  return (
    <div className="abos-hours">
      {hours.map(([on, off], h) => (
        <div key={h} title={`${h}–${h + 1} Uhr: ${num(on + off)} Meldungen, ${pct(on, on + off)} während der Streamer auf dem Server war`}>
          <span style={{ height: `${(off / max) * 100}%`, background: "color-mix(in srgb, var(--ink) 30%, transparent)" }} />
          <span style={{ height: `${(on / max) * 100}%`, background: C_GIFT }} />
          <em>{h % 3 === 0 ? h : ""}</em>
        </div>
      ))}
    </div>
  );
}

async function Inner({ params, searchParams }: PageProps<"/vorschau/[key]/abos">) {
  const base = await previewGate(params);
  const sp = await searchParams;
  const server = sp.nur === "server";
  const [data, { state }, tides] = await Promise.all([getSubLengths(server), loadTracker(), getViewerTides()]);
  const name = (id: string) => state.players[id]?.name ?? id;
  const ch = data.channels.filter((c) => c.neu + c.re + c.gift > 0).sort((a, b) => b.neu + b.re + b.gift - (a.neu + a.re + a.gift));
  const sum = (f: (c: (typeof ch)[number]) => number) => ch.reduce((s, c) => s + f(c), 0);
  const neu = sum((c) => c.neu), re = sum((c) => c.re), gift = sum((c) => c.gift), prime = sum((c) => c.prime), y2 = sum((c) => c.y2);
  const reAvg = re ? sum((c) => (c.avg ?? 0) * c.re) / re : null;
  const loyal = ch.filter((c) => c.re >= 200).sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0))[0];
  const histTotal = data.hist.reduce((s, r) => s + r[0], 0);
  const chat = data.chat;
  const cc = [...chat.channels].sort((a, b) => b.chatters - a.chatters);

  // Bringt der Server Abos? Abo-Meldungen je Stream-Stunde mit und ohne Server (ungefiltert)
  const fx = data.channels
    .map((c) => {
      const p = state.players[c.id];
      const hOn = (p?.streamOnServerSeconds ?? 0) / 3600, hOff = (p?.streamOffServerSeconds ?? 0) / 3600;
      const rOn = c.allOn / Math.max(1e-9, hOn), rOff = c.allOff / Math.max(1e-9, hOff);
      return { c, hOn, hOff, rOn, rOff, f: rOn / Math.max(1e-9, rOff) };
    })
    .filter((x) => x.hOn >= 5 && x.hOff >= 5 && x.c.allOn + x.c.allOff >= 50)
    .sort((a, b) => b.f - a.f);
  const fxOn = fx.reduce((s, x) => s + x.c.allOn, 0) / Math.max(1, fx.reduce((s, x) => s + x.hOn, 0));
  const fxOff = fx.reduce((s, x) => s + x.c.allOff, 0) / Math.max(1, fx.reduce((s, x) => s + x.hOff, 0));
  const fxUp = fx.filter((x) => x.f > 1).length;
  // Abos je 1.000 Zuschauerstunden auf dem Server
  const conv = data.channels
    .map((c) => ({ c, vh: tides?.totals[c.id] ?? 0 }))
    .filter((x) => x.vh >= 2000)
    .map((x) => ({ ...x, r: (x.c.allOn / x.vh) * 1000 }))
    .sort((a, b) => b.r - a.r);
  const cmax = Math.max(1, ...conv.map((x) => x.r));
  const g = data.gifts;
  const sinceFmt = chat.since ? new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }).format(chat.since) : null;
  return (
    <>
      <PageHead eyebrow="Vorschau" title="Abos">
        <p className="lead">
          Wie lange die Zuschauer der Spieler schon abonniert sind.{" "}
          <Explain label="Woher die Zahlen kommen">
            Abo-Meldungen im Live-Chat aller Spieler-Kanäle seit Staffelbeginn: neue Abos, Verlängerungen (mit Monaten insgesamt, so wie Twitch sie im Chat
            zeigt) und verschenkte Abos. Verlängerungen erscheinen nur, wenn der Zuschauer sie teilt. Seit 25.12. zusätzlich die genaue Abo-Dauer jedes
            Chatters aus seinen Nachrichten (badge-info) – auch ohne geteilte Verlängerung. Nur Summen, keine Namen.
          </Explain>{" "}
          <Link href={`${base}/live-chat`}>Live-Chat</Link> · <Link href={`${base}/chatter`}>Gemeinsame Chatter</Link>
        </p>
      </PageHead>
      <Section tight>
        <SegLinks label="Daten" caption="Abos" items={[{ key: "alle", label: "Alle Streams" }, { key: "server", label: "Nur auf dem Server", hint: "Nur Meldungen, während der Streamer auf dem CraftAttack-Server war" }]} value={server ? "server" : "alle"} href={(k) => `${base}/abos${k === "server" ? "?nur=server" : ""}`} scroll={false} />
      </Section>
      <Section tone="ink" tight>
        <dl className="grid st-figs">
          <Fig tone="white" label="Abo-Meldungen" hint={`${num(neu)} neu · ${num(re)} verlängert · ${num(gift)} verschenkt`}>{num(neu + re + gift)}</Fig>
          <Fig tone="white" label="Ø bei Verlängerung" unit="Monate" hint={`${pct(y2, re)} der Verlängerungen ab 2 Jahren`}>{mon(reAvg)}</Fig>
          <Fig tone="white" label="Prime" hint="Anteil an neuen Abos und Verlängerungen">{pct(prime, neu + re)}</Fig>
          {loyal && <Fig tone="white" label="Treueste Abonnenten" hint={`Ø ${mon(loyal.avg)} Monate bei ${num(loyal.re)} Verlängerungen (ab 200)`}>{name(loyal.id)}</Fig>}
        </dl>
      </Section>
      <Section title="Wie lange schon?" tight>
        <Hist rows={data.hist} total={histTotal} />
        <p className="abos-key"><span><i style={{ background: C_RE }} />alle Meldungen</span><span><i style={{ background: C_GIFT }} />während der Streamer auf dem Server war</span></p>
      </Section>
      <Section title="Je Tag" tight>
        <p className="abos-key"><span><i style={{ background: C_NEU }} />neu</span><span><i style={{ background: C_RE }} />verlängert</span><span><i style={{ background: C_GIFT }} />verschenkt</span><span><i style={{ background: "#ff7a3d" }} />Ø Monate bei Verlängerung</span></p>
        <Days days={data.days} />
      </Section>
      <Section title="Bringt Craft Attack Abos?" tight>
        <p className="abos-key">
          <span>Abo-Meldungen je Stream-Stunde: auf dem Server {mon(fxOn)}, sonst {mon(fxOff)}</span>
          <span>{fxUp} von {fx.length} Streamern bekamen auf dem Server mehr Abos pro Stunde</span>
          <Explain label="Wie gerechnet">
            Alle Abo-Meldungen (neu, verlängert, verschenkt) je gemessener Stream-Stunde, getrennt danach, ob der Streamer gerade auf dem Server war. Nur
            Streamer mit je mindestens 5 Stunden. Große Sonder-Streams außerhalb (GTA 6 am 18.11., Winterevent 20.12.) heben die Werte ohne Server.
          </Explain>
        </p>
        <ShowMore label="Streamer" height={620}>
          <DataTable head={["Streamer", { label: "h Server", num: true }, { label: "h sonst", num: true }, { label: "Abos/h Server", num: true }, { label: "Abos/h sonst", num: true }, { label: "Faktor", num: true, hint: "Abos/h auf dem Server ÷ sonst" }, ""]}>
            {fx.map(({ c, hOn, hOff, rOn, rOff, f }) => {
              const l = Math.max(-3, Math.min(3, Math.log2(f)));
              return (
                <tr key={c.id}>
                  <td><Link href={playerHref(c.id)}>{name(c.id)}</Link></td>
                  <td className="yt-num">{num(Math.round(hOn))}</td>
                  <td className="yt-num">{num(Math.round(hOff))}</td>
                  <td className="yt-num">{mon(rOn)}</td>
                  <td className="yt-num">{mon(rOff)}</td>
                  <td className="yt-num">{mon(f)}×</td>
                  <td>
                    <span className="abos-fx" title="Mitte = gleich, rechts = mehr auf dem Server (log. Skala, bis 8×)">
                      <i className={l < 0 ? "neg" : undefined} style={l < 0 ? { right: "50%", width: `${(-l / 3) * 50}%` } : { left: "50%", width: `${(l / 3) * 50}%` }} />
                    </span>
                  </td>
                </tr>
              );
            })}
          </DataTable>
        </ShowMore>
      </Section>
      <Section title="Abos pro Zuschauer" tight>
        <p className="abos-key"><span>Abo-Meldungen auf dem Server je 1.000 Zuschauerstunden auf dem Server (ab 2.000 Zuschauerstunden)</span></p>
        <ShowMore label="Streamer" height={520}>
          <div className="abos-hist">
            {conv.map(({ c, vh, r }) => (
              <div key={c.id} style={{ display: "contents" }}>
                <span>{name(c.id)}</span>
                <span className="abos-hist__bar" title={`${num(c.allOn)} Abo-Meldungen bei ${num(vh)} Zuschauerstunden`}>
                  <i style={{ width: `${(r / cmax) * 100}%` }} />
                </span>
                <span className="abos-hist__n">{mon(r)}</span>
              </div>
            ))}
          </div>
        </ShowMore>
      </Section>
      <Section title="Wachstum oder Treue?" tight>
        <Scatter ch={data.channels} name={name} />
      </Section>
      <Section title="Uhrzeit" tight>
        <p className="abos-key"><span><i style={{ background: C_GIFT }} />auf dem Server</span><span><i style={{ background: "color-mix(in srgb, var(--ink) 30%, transparent)" }} />sonst</span></p>
        <Hours hours={data.hours} />
      </Section>
      <Section title="Geschenk-Abos" tight>
        <dl className="grid st-figs">
          <Fig label="Verschenkt" hint={`${num(g.mass)} Sammel-Geschenke (mehrere auf einmal)`}>{num(g.total)}</Fig>
          <Fig label="Schenkende" hint="verschiedene Accounts, ohne anonyme">{num(g.gifters)}</Fig>
          <Fig label="Top 10 Schenkende" hint="Anteil an allen Geschenk-Abos">{pct(g.top10, g.total)}</Fig>
          <Fig label="Oberstes 1 %" hint={`Anteil der ${num(Math.max(1, Math.floor(g.gifters / 100)))} größten Schenkenden; anonym: ${pct(g.anon, g.total)}`}>{pct(g.top1pct, g.total)}</Fig>
        </dl>
      </Section>
      <Section title="Je Kanal" tight>
        <ShowMore label="Kanäle">
          <DataTable head={["Kanal", { label: "Neu", num: true }, { label: "Verlängert", num: true }, { label: "Verschenkt", num: true }, { label: "Ø Monate", num: true, hint: "bei Verlängerungen" }, { label: "Median", num: true }, { label: "≥ 1 J.", num: true, hint: "Anteil der Verlängerungen ab 12 Monaten" }, { label: "≥ 2 J.", num: true }, { label: "Längstes", num: true, hint: "Monate" }, { label: "Prime", num: true }, { label: "Auf dem Server", num: true, hint: "Anteil der Meldungen, während der Streamer auf dem Server war" }, { label: "Schenkende", num: true }, { label: "Größter", num: true, hint: "Anteil des größten einzelnen Schenkenden an den Geschenk-Abos" }]}>
            {ch.map((c) => (
              <tr key={c.id}>
                <td><Link href={playerHref(c.id)}>{name(c.id)}</Link></td>
                <td className="yt-num">{num(c.neu)}</td>
                <td className="yt-num">{num(c.re)}</td>
                <td className="yt-num">{num(c.gift)}</td>
                <td className="yt-num">{mon(c.avg)}</td>
                <td className="yt-num">{mon(c.median)}</td>
                <td className="yt-num">{pct(c.y1, c.re)}</td>
                <td className="yt-num">{pct(c.y2, c.re)}</td>
                <td className="yt-num">{mon(c.max)}</td>
                <td className="yt-num">{pct(c.prime, c.neu + c.re)}</td>
                <td className="yt-num">{pct(c.onServer, c.neu + c.re + c.gift)}</td>
                <td className="yt-num">{num(c.gifters)}</td>
                <td className="yt-num">{pct(c.topGifter, c.gift)}</td>
              </tr>
            ))}
          </DataTable>
        </ShowMore>
      </Section>
      <Section title="Abonnenten im Chat" tight>
        {chat.total === 0 ? (
          <p>Wird ab jetzt aus jeder Chat-Nachricht gesammelt.</p>
        ) : (
          <>
            <p className="abos-key">
              <span>{num(chat.total)} abonnierte Chatter je Kanal seit {sinceFmt}</span>
            </p>
            <Hist rows={chat.hist.map((n) => [n, 0])} total={chat.total} />
            <ShowMore label="Kanäle">
              <DataTable head={["Kanal", { label: "Abonnierte Chatter", num: true }, { label: "Ø Monate", num: true }, { label: "Median", num: true }, { label: "≥ 1 J.", num: true }, { label: "Founder", num: true }]}>
                {cc.map((c) => (
                  <tr key={c.id}>
                    <td><Link href={playerHref(c.id)}>{name(c.id)}</Link></td>
                    <td className="yt-num">{num(c.chatters)}</td>
                    <td className="yt-num">{mon(c.avg)}</td>
                    <td className="yt-num">{mon(c.median)}</td>
                    <td className="yt-num">{pct(c.y1, c.chatters)}</td>
                    <td className="yt-num">{num(c.founder)}</td>
                  </tr>
                ))}
              </DataTable>
            </ShowMore>
          </>
        )}
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/abos">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Abos" figs={4} />}>
      <Inner {...props} />
    </Suspense>
  );
}
