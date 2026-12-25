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
import { getLiveChat, WHERE, type Counts, type LiveChatChannel, type Where } from "@/lib/preview/liveChat";
import { previewGate } from "@/lib/preview/preview";
import { num } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";
import "../abos/abos.css";

export const metadata: Metadata = { title: "Live-Chat" };

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : "–");
const dec = (v: number | null) => (v == null || !Number.isFinite(v) ? "–" : v.toLocaleString("de-DE", { maximumFractionDigits: 1 }));
const per1k = (a: number, b: number) => (b ? (a / b) * 1000 : null);
const COLOR: Record<Where, string> = { server: "rgb(140 90 255)", stream: "#9ad0ff", offline: "color-mix(in srgb, var(--ink) 30%, transparent)" };
const LABEL: Record<Where, string> = { server: "auf dem Server", stream: "live, nicht auf dem Server", offline: "Kanal offline" };

function sumBy(chs: LiveChatChannel[], w: Where, k: keyof Counts) {
  return chs.reduce((s, c) => s + c.by[w][k], 0);
}
const all = (c: LiveChatChannel, k: keyof Counts) => WHERE.reduce((s, w) => s + c.by[w][k], 0);

function Key() {
  return (
    <p className="abos-key">
      {WHERE.map((w) => <span key={w}><i style={{ background: COLOR[w] }} />{LABEL[w]}</span>)}
    </p>
  );
}

function Fx({ f }: { f: number | null }) {
  if (f == null || !Number.isFinite(f) || f <= 0) return null;
  const l = Math.max(-3, Math.min(3, Math.log2(f)));
  return (
    <span className="abos-fx" title="Mitte = gleich, rechts = mehr auf dem Server (log. Skala, bis 8×)">
      <i className={l < 0 ? "neg" : undefined} style={l < 0 ? { right: "50%", width: `${(-l / 3) * 50}%` } : { left: "50%", width: `${(l / 3) * 50}%` }} />
    </span>
  );
}

async function Inner({ params }: PageProps<"/vorschau/[key]/live-chat">) {
  await previewGate(params);
  const [data, { state }] = await Promise.all([getLiveChat(), loadTracker()]);
  const name = (id: string) => state.players[id]?.name ?? id;
  const chs = data.channels.filter((c) => all(c, "msgs") > 0).sort((a, b) => all(b, "msgs") - all(a, "msgs"));
  const msgs = chs.reduce((s, c) => s + all(c, "msgs"), 0);
  const first = chs.reduce((s, c) => s + all(c, "first"), 0);
  const off = sumBy(chs, "offline", "msgs");
  const streaks = data.channels.reduce((s, c) => s + c.streaks.n, 0);
  const paidN = data.paid.reduce((s, p) => s + p.n, 0);
  const sinceFmt = data.since ? new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }).format(data.since) : null;

  const rate = (w: Where, k: keyof Counts) => per1k(sumBy(chs, w, k), sumBy(chs, w, "msgs"));
  const MIN = 300;
  const neu = chs
    .filter((c) => c.by.server.msgs >= MIN && c.by.stream.msgs >= MIN)
    .map((c) => {
      const rs = per1k(c.by.server.first, c.by.server.msgs)!, ro = per1k(c.by.stream.first, c.by.stream.msgs)!;
      return { c, rs, ro, f: ro > 0 ? rs / ro : null };
    })
    .sort((a, b) => (b.f ?? 0) - (a.f ?? 0));
  const neuUp = neu.filter((x) => (x.f ?? 0) > 1).length;
  const offRows = chs.filter((c) => all(c, "msgs") >= MIN).map((c) => ({ c, s: c.by.offline.msgs / all(c, "msgs") })).sort((a, b) => b.s - a.s);
  const hmax = Math.max(1, ...data.hours.map((h) => WHERE.reduce((s, w) => s + h[w][1], 0)));
  const shMax = Math.max(1, ...data.streakHist.map((b) => b.n));
  const stRows = data.channels.filter((c) => c.streaks.n > 0).sort((a, b) => b.streaks.n - a.streaks.n);
  const modeRows = data.channels
    .filter((c) => c.modes.fo + c.modes.so + c.modes.emote + c.modes.slow > 0 || all(c, "fo") > 0)
    .sort((a, b) => b.modes.fo - a.modes.fo || b.modes.so - a.modes.so);
  const fo = chs.reduce((s, c) => s + all(c, "fo"), 0), foSub = chs.reduce((s, c) => s + all(c, "foSub"), 0);

  return (
    <>
      <PageHead eyebrow="Vorschau" title="Live-Chat">
        <p className="lead">
          Neue Chatter, Rückkehrer, Offline-Chat, Watch-Streaks, Hype Chat und Chat-Modi in allen Spieler-Kanälen.{" "}
          <Explain label="Woher die Zahlen kommen">
            Aus den Merkmalen, die Twitch jeder Live-Nachricht mitgibt: „erste Nachricht in diesem Kanal“, „kehrt nach Pause zurück“, Abo-, Mod- und
            VIP-Abzeichen, Kanalpunkte-Hervorhebung und Power-ups. Dazu Watch-Streak-Meldungen, bezahlte angeheftete Nachrichten (Hype Chat) und jede
            Änderung der Chat-Modi. Gezählt wird je Kanal und Stunde, getrennt nach Server, anderem Stream und Offline-Chat. Gesammelt seit
            {sinceFmt ? ` ${sinceFmt}` : " jetzt"}; nur Summen, keine Namen.
          </Explain>
        </p>
      </PageHead>
      {!data.since ? (
        <Section tight><p>Wird ab jetzt aus dem Live-Chat gesammelt.</p></Section>
      ) : (
        <>
          <Section tone="ink" tight>
            <dl className="grid st-figs">
              <Fig tone="white" label="Nachrichten" hint={`seit ${sinceFmt}`}>{num(msgs)}</Fig>
              <Fig tone="white" label="Erste Nachricht im Kanal" hint={`${dec(per1k(first, msgs))} je 1.000 Nachrichten`}>{num(first)}</Fig>
              <Fig tone="white" label="Offline-Chat" hint="Anteil der Nachrichten, während der Kanal nicht live war">{pct(off, msgs)}</Fig>
              <Fig tone="white" label="Watch-Streaks" hint={paidN ? `${num(paidN)} Hype-Chat-Nachrichten` : "geteilte Serien („X Streams in Folge“)"}>{num(streaks)}</Fig>
            </dl>
          </Section>

          <Section title="Bringt Craft Attack neue Chatter?" tight>
            <p className="abos-key">
              {WHERE.map((w) => <span key={w}><i style={{ background: COLOR[w] }} />{LABEL[w]}: {dec(rate(w, "first"))} Erst-Nachrichten je 1.000</span>)}
            </p>
            {neu.length > 0 && <p className="abos-key"><span>{neuUp} von {neu.length} Kanälen hatten auf dem Server mehr neue Chatter je 1.000 Nachrichten</span></p>}
            <ShowMore label="Kanäle" height={560}>
              <DataTable head={["Kanal", { label: "Nachr. Server", num: true }, { label: "Neu/1.000 Server", num: true, hint: "erste Nachricht in diesem Kanal je 1.000 Nachrichten, auf dem Server" }, { label: "Neu/1.000 sonst", num: true, hint: "live, nicht auf dem Server" }, { label: "Faktor", num: true }, "", { label: "Schon Abo", num: true, hint: "Anteil der Erst-Schreiber, die bereits abonniert sind" }, { label: "Rückkehrer/1.000", num: true, hint: "Server ÷ sonst: Twitch markiert Leute, die nach längerer Pause wieder schreiben" }]}>
                {neu.map(({ c, rs, ro, f }) => (
                  <tr key={c.id}>
                    <td><Link href={playerHref(c.id)}>{name(c.id)}</Link></td>
                    <td className="yt-num">{num(c.by.server.msgs)}</td>
                    <td className="yt-num">{dec(rs)}</td>
                    <td className="yt-num">{dec(ro)}</td>
                    <td className="yt-num">{f == null ? "–" : `${dec(f)}×`}</td>
                    <td><Fx f={f} /></td>
                    <td className="yt-num">{pct(all(c, "firstSub"), all(c, "first"))}</td>
                    <td className="yt-num">{dec(per1k(c.by.server.returning, c.by.server.msgs))} / {dec(per1k(c.by.stream.returning, c.by.stream.msgs))}</td>
                  </tr>
                ))}
              </DataTable>
            </ShowMore>
          </Section>

          <Section title="Erste Nachrichten nach Uhrzeit" tight>
            <Key />
            <div className="abos-hours">
              {data.hours.map((h, i) => (
                <div key={i} title={`${i}–${i + 1} Uhr: ${WHERE.map((w) => `${LABEL[w]} ${num(h[w][1])}`).join(" · ")}`}>
                  {WHERE.map((w) => <span key={w} style={{ height: `${(h[w][1] / hmax) * 100}%`, background: COLOR[w] }} />)}
                  <em>{i % 3 === 0 ? i : ""}</em>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Offline-Chat" tight>
            <p className="abos-key"><span>Anteil der Nachrichten, während der Kanal nicht live war (ab {num(MIN)} Nachrichten)</span></p>
            <ShowMore label="Kanäle" height={420}>
              <div className="abos-hist">
                {offRows.map(({ c, s }) => (
                  <div key={c.id} style={{ display: "contents" }}>
                    <span>{name(c.id)}</span>
                    <span className="abos-hist__bar" title={`${num(c.by.offline.msgs)} von ${num(all(c, "msgs"))} Nachrichten offline`}><i style={{ width: `${s * 100}%` }} /></span>
                    <span className="abos-hist__n">{pct(c.by.offline.msgs, all(c, "msgs"))}</span>
                  </div>
                ))}
              </div>
            </ShowMore>
          </Section>

          <Section title="Wer schreibt?" tight>
            <ShowMore label="Kanäle">
              <DataTable head={["Kanal", { label: "Nachrichten", num: true }, { label: "Abo", num: true, hint: "Anteil der Nachrichten mit Abo-Abzeichen" }, { label: "Abo Server", num: true }, { label: "Mods", num: true }, { label: "VIPs", num: true }, { label: "Hervorgehoben", num: true, hint: "mit Kanalpunkten hervorgehobene Nachrichten" }, { label: "Power-ups", num: true, hint: "animierte oder gigantische Emotes (mit Bits bezahlt)" }]}>
                {chs.map((c) => (
                  <tr key={c.id}>
                    <td><Link href={playerHref(c.id)}>{name(c.id)}</Link></td>
                    <td className="yt-num">{num(all(c, "msgs"))}</td>
                    <td className="yt-num">{pct(all(c, "sub"), all(c, "msgs"))}</td>
                    <td className="yt-num">{pct(c.by.server.sub, c.by.server.msgs)}</td>
                    <td className="yt-num">{pct(all(c, "mod"), all(c, "msgs"))}</td>
                    <td className="yt-num">{pct(all(c, "vip"), all(c, "msgs"))}</td>
                    <td className="yt-num">{num(all(c, "highlights"))}</td>
                    <td className="yt-num">{num(all(c, "powerups"))}</td>
                  </tr>
                ))}
              </DataTable>
            </ShowMore>
          </Section>

          <Section title="Watch-Streaks" tight>
            {streaks === 0 ? <p>Noch keine geteilte Serie.</p> : (
              <>
                <div className="abos-hist">
                  {data.streakHist.map((b) => (
                    <div key={b.label} style={{ display: "contents" }}>
                      <span>{b.label} Streams</span>
                      <span className="abos-hist__bar" title={`${num(b.n)} Meldungen (${pct(b.n, streaks)})`}><i style={{ width: `${(b.n / shMax) * 100}%` }} /></span>
                      <span className="abos-hist__n">{num(b.n)}</span>
                    </div>
                  ))}
                </div>
                <ShowMore label="Kanäle">
                  <DataTable head={["Kanal", { label: "Meldungen", num: true }, { label: "Ø Streams in Folge", num: true }, { label: "Längste", num: true }, { label: "Auf dem Server", num: true }]}>
                    {stRows.map((c) => (
                      <tr key={c.id}>
                        <td><Link href={playerHref(c.id)}>{name(c.id)}</Link></td>
                        <td className="yt-num">{num(c.streaks.n)}</td>
                        <td className="yt-num">{dec(c.streaks.avg)}</td>
                        <td className="yt-num">{num(c.streaks.max)}</td>
                        <td className="yt-num">{pct(c.streaks.server, c.streaks.n)}</td>
                      </tr>
                    ))}
                  </DataTable>
                </ShowMore>
              </>
            )}
          </Section>

          <Section title="Hype Chat" tight>
            {data.paid.length === 0 ? <p>Noch keine bezahlte angeheftete Nachricht.</p> : (
              <DataTable head={["Währung", { label: "Nachrichten", num: true }, { label: "Summe", num: true }, { label: "Auf dem Server", num: true }]}>
                {data.paid.map((p) => (
                  <tr key={p.currency}>
                    <td>{p.currency}</td>
                    <td className="yt-num">{num(p.n)}</td>
                    <td className="yt-num">{dec(p.sum)}</td>
                    <td className="yt-num">{pct(p.server, p.sum)}</td>
                  </tr>
                ))}
              </DataTable>
            )}
          </Section>

          <Section title="Chat-Modi" tight>
            <p className="abos-key">
              <span>Im Nur-Follower-Modus: {num(fo)} Nachrichten, davon {pct(foSub, fo)} von Abonnenten</span>
              <Explain label="Was das über Follower sagt">
                Im Nur-Follower-Modus können außer Streamer, Mods und VIPs nur Follower schreiben. Wer dann schreibt, folgt also dem Kanal. Ob jemand
                außerhalb dieses Modus folgt, verrät Twitch im Chat nicht.
              </Explain>
            </p>
            {modeRows.length === 0 ? <p>Kein Kanal mit aktivem Modus seit Beginn der Aufzeichnung.</p> : (
              <ShowMore label="Kanäle">
                <DataTable head={["Kanal", { label: "Nur Follower", num: true, hint: "Anteil der Zeit seit Beginn der Aufzeichnung" }, { label: "Mindestdauer", num: true, hint: "aktuell nötige Follow-Dauer in Minuten" }, { label: "Nur Abo", num: true }, { label: "Nur Emotes", num: true }, { label: "Langsam", num: true }, { label: "Nachr. im Follower-Modus", num: true }]}>
                  {modeRows.map((c) => (
                    <tr key={c.id}>
                      <td><Link href={playerHref(c.id)}>{name(c.id)}</Link></td>
                      <td className="yt-num">{pct(c.modes.fo, 1)}</td>
                      <td className="yt-num">{c.modes.foMin == null ? "–" : num(c.modes.foMin)}</td>
                      <td className="yt-num">{pct(c.modes.so, 1)}</td>
                      <td className="yt-num">{pct(c.modes.emote, 1)}</td>
                      <td className="yt-num">{pct(c.modes.slow, 1)}</td>
                      <td className="yt-num">{num(all(c, "fo"))}</td>
                    </tr>
                  ))}
                </DataTable>
              </ShowMore>
            )}
          </Section>
        </>
      )}
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/live-chat">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Live-Chat" figs={4} />}>
      <Inner {...props} />
    </Suspense>
  );
}
