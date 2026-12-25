import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { DataTable } from "@/components/DataTable";
import { Explain } from "@/components/Explain";
import { Fig } from "@/components/Fig";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { ShowMore } from "@/components/ShowMore";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { previewGate } from "@/lib/preview/preview";
import { BUCKETS, getSubLengths, type SubDay } from "@/lib/preview/subLengths";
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

async function Inner({ params }: PageProps<"/vorschau/[key]/abos">) {
  await previewGate(params);
  const [data, { state }] = await Promise.all([getSubLengths(), loadTracker()]);
  const name = (id: string) => state.players[id]?.name ?? id;
  const ch = data.channels.filter((c) => c.neu + c.re + c.gift > 0).sort((a, b) => b.neu + b.re + b.gift - (a.neu + a.re + a.gift));
  const sum = (f: (c: (typeof ch)[number]) => number) => ch.reduce((s, c) => s + f(c), 0);
  const neu = sum((c) => c.neu), re = sum((c) => c.re), gift = sum((c) => c.gift), prime = sum((c) => c.prime), y2 = sum((c) => c.y2);
  const reAvg = re ? sum((c) => (c.avg ?? 0) * c.re) / re : null;
  const loyal = ch.filter((c) => c.re >= 200).sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0))[0];
  const histTotal = data.hist.reduce((s, r) => s + r[0], 0);
  const chat = data.chat;
  const cc = [...chat.channels].sort((a, b) => b.chatters - a.chatters);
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
          </Explain>
        </p>
      </PageHead>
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
      <Section title="Je Kanal" tight>
        <ShowMore label="Kanäle">
          <DataTable head={["Kanal", { label: "Neu", num: true }, { label: "Verlängert", num: true }, { label: "Verschenkt", num: true }, { label: "Ø Monate", num: true, hint: "bei Verlängerungen" }, { label: "Median", num: true }, { label: "≥ 1 J.", num: true, hint: "Anteil der Verlängerungen ab 12 Monaten" }, { label: "≥ 2 J.", num: true }, { label: "Längstes", num: true, hint: "Monate" }, { label: "Prime", num: true }, { label: "Auf dem Server", num: true, hint: "Anteil der Meldungen, während der Streamer auf dem Server war" }]}>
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
