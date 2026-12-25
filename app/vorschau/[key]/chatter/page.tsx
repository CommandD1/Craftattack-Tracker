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
import { loadChatterOverlap, type OverlapPair } from "@/lib/preview/chatterOverlap";
import { num } from "@/lib/ui/format";
import { Zeit } from "./Zeit";
import "./chatter.css";

export const metadata: Metadata = { title: "Gemeinsame Chatter" };

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : "–");
const pct1 = (a: number, b: number) => (b ? `${((a / b) * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 })} %` : "–");
const dec = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 1 });
const MATRIX = 30;
const SPLIT = ["rgb(140 90 255)", "#ff7a3d", "#3dbb8a", "#3d8bff", "#e0c03a"];
type Art = "chatter" | "subs";

async function Inner(props: PageProps<"/vorschau/[key]/chatter">) {
  await previewGate(props.params);
  const [data, { state }, sp, { key }] = await Promise.all([loadChatterOverlap(), loadTracker(), props.searchParams, props.params]);
  const head = (
    <PageHead eyebrow="Vorschau" title="Gemeinsame Chatter">
      <p className="lead">
        Wer in welchen Spieler-Chats schreibt – und wer dort abonniert ist.{" "}
        <Explain label="Woher die Zahlen kommen">
          Alle Nachrichten aus den VOD-Chats der Spieler-Kanäle (Zuschauerchat-Archiv), nur Summen. Abonnent heißt: mindestens eine Nachricht mit
          Sub-Abzeichen in diesem Kanal. Bots zählen nicht. Ob jemand folgt, steht nicht im Chat – Twitch zeigt das nur dem Kanal selbst (mit
          Moderatorrechten). Follower ohne Abo und Abonnenten ohne Follow lassen sich deshalb nicht erkennen. Geteilter Chat (Stream Together)
          steht im Archiv in jedem beteiligten VOD; solche Nachrichten zählen nur einmal, beim Kanal, in dem der Absender sonst schreibt (siehe
          „Geteilter Chat“).
        </Explain>
      </p>
    </PageHead>
  );
  if (!data)
    return (
      <>
        {head}
        <Section tight>
          <p>Noch keine Daten.</p>
        </Section>
      </>
    );
  const name = (id: string) => state.players[id]?.name ?? id;
  const art: Art = sp.art === "subs" ? "subs" : "chatter";
  const ch = data.channels;
  const byId = new Map(ch.map((c) => [c.id, c]));
  const pk = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const pairs = new Map<string, OverlapPair>(data.pairs.map((p) => [pk(p.a, p.b), p]));
  const T = data.total.chatters;
  const kanal = typeof sp.kanal === "string" && byId.has(sp.kanal) ? sp.kanal : ch[0]?.id;
  const q = (o: { art?: Art; kanal?: string }) => {
    const p = new URLSearchParams();
    const a = o.art ?? art, k = o.kanal ?? kanal;
    if (a !== "chatter") p.set("art", a);
    if (k && k !== ch[0]?.id) p.set("kanal", k);
    const s = p.toString();
    return `/vorschau/${key}/chatter${s ? `?${s}` : ""}`;
  };

  // Kennzahlen
  const subMsgs = ch.reduce((s, c) => s + c.sub_msgs, 0);
  const allMsgs = ch.reduce((s, c) => s + c.msgs, 0);
  const one = data.dist.find((d) => d.b === "1");
  const r = data.shared?.rules ?? {};
  const multi = data.subDist.filter((d) => d.b !== "1").reduce((s, d) => s + d.n, 0);

  // Matrix: Anteil des kleineren Kanals, der auch im anderen schreibt (bzw. abonniert ist)
  const top = ch.slice(0, MATRIX);
  const cell = (a: string, b: string) => {
    const p = pairs.get(pk(a, b));
    const A = byId.get(a)!, B = byId.get(b)!;
    if (art === "subs") {
      const v = p?.shared_subs ?? 0;
      return { v: v / Math.max(1, Math.min(A.subs, B.subs)), n: v };
    }
    const v = p?.shared ?? 0;
    return { v: v / Math.max(1, Math.min(A.chatters, B.chatters)), n: v };
  };
  let vmax = 0;
  for (const a of top) for (const b of top) if (a.id !== b.id) vmax = Math.max(vmax, cell(a.id, b.id).v);

  // Nachbarn des gewählten Kanals; Lift = gemeinsame / bei Zufall erwartete Chatter
  const me = kanal ? byId.get(kanal) : undefined;
  const neigh = me
    ? data.pairs
        .filter((p) => p.a === me.id || p.b === me.id)
        .map((p) => {
          const o = byId.get(p.a === me.id ? p.b : p.a)!;
          const meSubOnly = p.a === me.id ? p.a_sub_only : p.b_sub_only;
          const oSubOnly = p.a === me.id ? p.b_sub_only : p.a_sub_only;
          return { o, p, share: p.shared / me.chatters, back: p.shared / o.chatters, lift: p.shared / ((me.chatters * o.chatters) / T), meSubOnly, oSubOnly };
        })
        .sort((x, y) => y.share - x.share)
    : [];

  // Auffällige Paare: höchster Lift bei mindestens 1.000 gemeinsamen Chattern
  const lifted = data.pairs
    .filter((p) => p.shared >= 1000 && byId.has(p.a) && byId.has(p.b))
    .map((p) => ({ p, lift: p.shared / ((byId.get(p.a)!.chatters * byId.get(p.b)!.chatters) / T), jac: p.shared / (byId.get(p.a)!.chatters + byId.get(p.b)!.chatters - p.shared) }))
    .sort((x, y) => y.lift - x.lift)
    .slice(0, 15);
  const subPairs = [...data.pairs].sort((x, y) => y.shared_subs - x.shared_subs).slice(0, 15);

  // Streudiagramm: Abo-Anteil gegen „nur hier“
  const W = 900, H = 420, P = 44;
  const big = ch.filter((c) => c.chatters >= 2000);
  const xs = (v: number) => P + v * (W - 2 * P) * 2.5;
  const ys = (v: number) => H - P - v * (H - 2 * P);
  const rmax = Math.max(...big.map((c) => c.chatters));

  const act = (sub: boolean) => {
    const rows = data.activity.filter((a) => a.sub === sub);
    const c = rows.reduce((s, r) => s + r.chatters, 0), m = rows.reduce((s, r) => s + r.msgs, 0);
    return { c, m, avg: m / Math.max(1, c), heavy: rows.filter((r) => r.b === "100+").reduce((s, r) => s + r.msgs, 0) / Math.max(1, m) };
  };
  const as = act(true), an = act(false);
  const order = ["1", "2", "3–5", "6–10", "11–20", "21+"];
  const dist = order.map((b) => data.dist.find((d) => d.b === b) ?? { b, chatters: 0, msgs: 0 });
  const dmax = Math.max(...dist.map((d) => d.chatters));
  const fmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", timeZone: "Europe/Berlin" });

  return (
    <>
      {head}
      <Section tone="ink" tight>
        <dl className="grid st-figs">
          <Fig tone="white" label="Chatter" hint={`${fmt.format(new Date(data.range.from))}–${fmt.format(new Date(data.range.to))}, ${num(data.range.vods)} VODs, ${num(data.total.msgs)} Nachrichten`}>{num(T)}</Fig>
          <Fig tone="white" label="mit Abo" hint={`${num(data.total.subs)} Chatter mit Sub-Abzeichen in mindestens einem Spieler-Kanal; ${num(multi)} davon in mehreren`}>{pct(data.total.subs, T)}</Fig>
          <Fig tone="white" label="Nachrichten von Abonnenten" hint="Anteil aller Nachrichten in Kanälen, in denen der Schreiber abonniert ist">{pct(subMsgs, allMsgs)}</Fig>
          <Fig tone="white" label="Nur ein Kanal" hint={`${num(one?.chatters ?? 0)} Chatter schreiben nur bei einem Spieler`}>{pct(one?.chatters ?? 0, T)}</Fig>
        </dl>
      </Section>

      <Section title="Wer schreibt, ohne zu abonnieren?" tight>
        <p className="ov-key">
          <span>Abonnenten: Ø {dec(as.avg)} Nachrichten je Kanal, {pct(as.heavy, 1)} davon von Vielschreibern (100+)</span>
          <span>Ohne Abo: Ø {dec(an.avg)}, {pct(an.heavy, 1)} von Vielschreibern</span>
        </p>
        <p className="ov-key"><span><i style={{ background: "rgb(140 90 255)" }} />Anteil Abonnenten an den Chattern</span><span><i style={{ background: "var(--ink)" }} />Anteil ihrer Nachrichten</span></p>
        <ShowMore label="Kanäle">
          <DataTable head={["Kanal", { label: "Chatter", num: true }, "", { label: "Abo", num: true, hint: "Anteil der Chatter mit Sub-Abzeichen" }, { label: "Nachr. Abo", num: true, hint: "Anteil der Nachrichten von Abonnenten" }, { label: "Woanders Abo", num: true, hint: "Ohne Abo hier, aber in einem anderen Spieler-Kanal abonniert (Anteil der Chatter)" }, { label: "Mehrfach-Abo", num: true, hint: "Abonnenten hier, die noch einen weiteren Spieler abonniert haben" }, { label: "Nur hier", num: true, hint: "Schreibt bei keinem anderen Spieler" }, { label: "Ø Kanäle", num: true, hint: "In wie vielen Spieler-Chats die Chatter im Schnitt schreiben" }, { label: "1 Nachricht", num: true, hint: "Chatter mit genau einer Nachricht" }, { label: "Median", num: true, hint: "Nachrichten je Chatter" }]}>
            {ch.map((c) => (
              <tr key={c.id}>
                <td><Link href={q({ kanal: c.id })} scroll={false}>{name(c.id)}</Link></td>
                <td className="yt-num">{num(c.chatters)}</td>
                <td>
                  <div className="ov-bar" title={`${pct1(c.subs, c.chatters)} der Chatter, ${pct1(c.sub_msgs, c.msgs)} der Nachrichten`}>
                    <i style={{ width: `${(c.subs / c.chatters) * 100}%` }} />
                    <b style={{ width: `${Math.max(0, (c.sub_msgs / c.msgs - c.subs / c.chatters) * 100)}%` }} />
                  </div>
                </td>
                <td className="yt-num">{pct(c.subs, c.chatters)}</td>
                <td className="yt-num">{pct(c.sub_msgs, c.msgs)}</td>
                <td className="yt-num">{pct(c.sub_elsewhere, c.chatters)}</td>
                <td className="yt-num">{pct(c.sub_multi, c.subs)}</td>
                <td className="yt-num">{pct(c.exclusive, c.chatters)}</td>
                <td className="yt-num">{dec(c.avg_channels)}</td>
                <td className="yt-num">{pct(c.one_msg, c.chatters)}</td>
                <td className="yt-num">{num(c.median_msgs)}</td>
              </tr>
            ))}
          </DataTable>
        </ShowMore>
      </Section>

      <Section title="Eigene Community oder geteiltes Publikum?" tight>
        <svg className="ov-scatter" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Abo-Anteil gegen Anteil, der nur hier schreibt">
          {[0, 0.1, 0.2, 0.3].map((v) => (
            <g key={`x${v}`}>
              <line x1={xs(v)} x2={xs(v)} y1={P} y2={H - P} stroke="#0001" />
              <text x={xs(v)} y={H - P + 16} textAnchor="middle">{`${v * 100} %`}</text>
            </g>
          ))}
          {[0, 0.25, 0.5, 0.75].map((v) => (
            <g key={`y${v}`}>
              <line x1={P} x2={W - P} y1={ys(v)} y2={ys(v)} stroke="#0001" />
              <text x={P - 6} y={ys(v) + 4} textAnchor="end">{`${v * 100} %`}</text>
            </g>
          ))}
          <text x={W - P} y={H - 8} textAnchor="end">Abonnenten unter den Chattern →</text>
          <text x={P} y={16}>↑ schreiben nur hier</text>
          {big.map((c) => {
            const x = xs(Math.min(0.36, c.subs / c.chatters)), y = ys(c.exclusive / c.chatters), r = 3 + 12 * Math.sqrt(c.chatters / rmax);
            return (
              <g key={c.id}>
                <title>{`${name(c.id)}: ${num(c.chatters)} Chatter, ${pct(c.subs, c.chatters)} Abo, ${pct(c.exclusive, c.chatters)} nur hier, Ø ${dec(c.avg_channels)} Kanäle`}</title>
                <circle cx={x} cy={y} r={r} fill="rgb(140 90 255 / 0.35)" stroke="rgb(90 50 200)" />
                {c.chatters >= 25000 && <text x={x + r + 3} y={y + 4}>{name(c.id)}</text>}
              </g>
            );
          })}
        </svg>
      </Section>

      <Section title="In wie vielen Spieler-Chats?" tight>
        <div className="ov-rows">
          {dist.map((d) => (
            <div key={d.b} style={{ display: "contents" }}>
              <span>{d.b} {d.b === "1" ? "Kanal" : "Kanäle"}</span>
              <span className="ov-bar" title={`${num(d.chatters)} Chatter (${pct(d.chatters, T)}) schreiben ${pct(d.msgs, data.total.msgs)} der Nachrichten`}>
                <i style={{ width: `${(d.chatters / dmax) * 100}%` }} />
              </span>
              <span>{num(d.chatters)} · {pct(d.msgs, data.total.msgs)} der Nachr.</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Überschneidungen" tight>
        <SegLinks label="Art" caption="Zählen" items={[{ key: "chatter", label: "Chatter" }, { key: "subs", label: "Abonnenten", hint: "In beiden Kanälen abonniert" }]} value={art} href={(k) => q({ art: k })} scroll={false} />
        <div className="ov-matrix">
          <table>
            <thead>
              <tr>
                <th />
                {top.map((c) => <th key={c.id} scope="col">{name(c.id)}</th>)}
              </tr>
            </thead>
            <tbody>
              {top.map((a) => (
                <tr key={a.id}>
                  <th scope="row"><Link href={q({ kanal: a.id })} scroll={false}>{name(a.id)}</Link></th>
                  {top.map((b) => {
                    if (a.id === b.id) return <td key={b.id} className="ov-self" />;
                    const { v, n } = cell(a.id, b.id);
                    const t = Math.min(1, v / Math.max(1e-9, vmax));
                    return (
                      <td key={b.id} style={{ background: `rgb(140 90 255 / ${(0.04 + 0.96 * t).toFixed(2)})` }} title={`${name(a.id)} ↔ ${name(b.id)}: ${num(n)} gemeinsame ${art === "subs" ? "Abonnenten" : "Chatter"} (${pct(v, 1)} des kleineren Kanals)`}>
                        {Math.round(v * 100)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      {me && (
        <Section title={`Nachbarn von ${name(me.id)}`} tight>
          <p className="ov-key">
            <span>{num(me.chatters)} Chatter, {pct(me.subs, me.chatters)} mit Abo, {pct(me.exclusive, me.chatters)} nur hier</span>
          </p>
          <ShowMore label="Kanäle" height={560}>
            <DataTable head={["Kanal", { label: "Gemeinsam", num: true }, { label: `von ${name(me.id)}`, num: true, hint: `Anteil der Chatter von ${name(me.id)}, die auch dort schreiben` }, { label: "umgekehrt", num: true, hint: "Anteil der Chatter des anderen Kanals, die auch hier schreiben" }, { label: "Lift", num: true, hint: "Wie viel öfter als bei Zufall (bezogen auf alle Chatter)" }, { label: "Beide Abo", num: true }, { label: "Abo nur hier", num: true, hint: `Abonnent bei ${name(me.id)}, chattet dort ohne Abo` }, { label: "Abo nur dort", num: true }]}>
              {neigh.map(({ o, p, share, back, lift, meSubOnly, oSubOnly }) => (
                <tr key={o.id}>
                  <td><Link href={q({ kanal: o.id })} scroll={false}>{name(o.id)}</Link></td>
                  <td className="yt-num">{num(p.shared)}</td>
                  <td className="yt-num">{pct1(share, 1)}</td>
                  <td className="yt-num">{pct1(back, 1)}</td>
                  <td className="yt-num">{dec(lift)}×</td>
                  <td className="yt-num">{num(p.shared_subs)}</td>
                  <td className="yt-num">{num(meSubOnly)}</td>
                  <td className="yt-num">{num(oSubOnly)}</td>
                </tr>
              ))}
            </DataTable>
          </ShowMore>
        </Section>
      )}

      {data.time && data.time.weeks.length > 1 && <Zeit t={data.time} names={Object.fromEntries(Object.values(state.players).map((p) => [p.id, p.name]))} />}

      {data.shared && data.shared.groups > 0 && (
        <Section title="Geteilter Chat" tight>
          <p className="ov-key">
            <span>{num(data.shared.groups)} Nachrichten standen in mehreren VODs ({num(data.shared.copies)} Kopien), zählen hier einmal</span>
            <span>offen: {pct(data.shared.rules.offen ?? 0, data.shared.groups)}</span>
            <Explain label="Wie zugeordnet">
              Twitch legt jede Nachricht einer gemeinsamen Chat-Sitzung in jedes beteiligte VOD, mit gleichem Absender und Zeitstempel. Die Abzeichen
              zeigen den Status im jeweiligen Kanal. Streamer zählen nicht als Zuschauer. Entschieden wird, sobald ein Kanal allein vorn liegt: höchste
              Abo-Stufe, Tier vor Monaten ({num(r.abo ?? 0)}) → Sub-Gifter ({num(r.gifter ?? 0)}) → Mod ({num(r.mod ?? 0)}) → VIP ({num(r.vip ?? 0)}) →
              sonst dort geschrieben, ab ⅔ ({num(r.solo ?? 0)}) → am selben Tag dort geschrieben, ab ⅔ ({num(r.tag ?? 0)}); sonst offen.
              {data.shared.check && data.shared.check.n > 0 && (
                <>
                  {" "}
                  Gegenprobe mit der Live-Herkunft von {num(data.shared.check.n)} Spieler-Nachrichten: {pct(data.shared.check.ok, data.shared.check.n)} richtig,{" "}
                  {pct(data.shared.check.open, data.shared.check.n)} offen
                  {data.shared.check.in_group ? <> ({pct(data.shared.check.ok, data.shared.check.in_group)} richtig, wo das VOD des Ursprungskanals im Archiv ist)</> : null}.
                </>
              )}
            </Explain>
          </p>
          <ShowMore label="Sitzungen" height={520}>
            <DataTable head={["Kanäle", "Zeitraum", { label: "Nachrichten", num: true }, { label: "Chatter", num: true }, "Zugeordnet"]}>
              {data.shared.combos.map((c) => {
                const fmt = (d: string) => new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", timeZone: "Europe/Berlin" }).format(new Date(d));
                const a = fmt(c.from), b = fmt(c.to);
                return (
                  <tr key={c.channels.join("+")}>
                    <td>{c.channels.map(name).join(" + ")}</td>
                    <td>{a === b ? a : `${a}–${b}`}</td>
                    <td className="yt-num">{num(c.msgs)}</td>
                    <td className="yt-num">{num(c.chatters)}</td>
                    <td>
                      <span className="ov-split">
                        {c.channels.map((id, i) => (
                          <i key={id} style={{ width: `${((c.split[id] ?? 0) / c.msgs) * 100}%`, background: SPLIT[i % SPLIT.length] }} title={`${name(id)}: ${num(c.split[id] ?? 0)} (${pct(c.split[id] ?? 0, c.msgs)})`} />
                        ))}
                        <i style={{ width: `${(c.open / c.msgs) * 100}%` }} className="ov-split__open" title={`offen: ${num(c.open)} (${pct(c.open, c.msgs)})`} />
                      </span>
                      <small className="ov-split__names">
                        {c.channels.map((id, i) => <span key={id}><i style={{ background: SPLIT[i % SPLIT.length] }} />{name(id)} {pct(c.split[id] ?? 0, c.msgs)}</span>)}
                      </small>
                    </td>
                  </tr>
                );
              })}
            </DataTable>
          </ShowMore>
        </Section>
      )}

      <Section title="Auffällig enge Paare" tight>
        <DataTable head={["Paar", { label: "Gemeinsam", num: true }, { label: "Lift", num: true, hint: "Wie viel öfter als bei Zufall" }, { label: "Jaccard", num: true, hint: "Gemeinsame ÷ alle Chatter beider Kanäle" }, { label: "Beide Abo", num: true }]}>
          {lifted.map(({ p, lift, jac }) => (
            <tr key={pk(p.a, p.b)}>
              <td>{name(p.a)} ↔ {name(p.b)}</td>
              <td className="yt-num">{num(p.shared)}</td>
              <td className="yt-num">{dec(lift)}×</td>
              <td className="yt-num">{pct1(jac, 1)}</td>
              <td className="yt-num">{num(p.shared_subs)}</td>
            </tr>
          ))}
        </DataTable>
      </Section>

      <Section title="Die meisten gemeinsamen Abonnenten" tight>
        <DataTable head={["Paar", { label: "Beide Abo", num: true }, { label: "Anteil", num: true, hint: "der Abonnenten des kleineren Kanals" }, { label: "Gemeinsame Chatter", num: true }]}>
          {subPairs.map((p) => (
            <tr key={pk(p.a, p.b)}>
              <td>{name(p.a)} ↔ {name(p.b)}</td>
              <td className="yt-num">{num(p.shared_subs)}</td>
              <td className="yt-num">{pct1(p.shared_subs, Math.min(byId.get(p.a)?.subs ?? 0, byId.get(p.b)?.subs ?? 0))}</td>
              <td className="yt-num">{num(p.shared)}</td>
            </tr>
          ))}
        </DataTable>
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/chatter">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Gemeinsame Chatter" figs={4} />}>
      <Inner {...props} />
    </Suspense>
  );
}
