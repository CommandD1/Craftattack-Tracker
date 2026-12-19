import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { Fig } from "@/components/Fig";
import { PageSkeleton } from "@/components/Skeletons";
import { previewGate } from "@/lib/preview/preview";
import { getCostreamEstimate, type EstSpan } from "@/lib/twitch/costreamEstimate";
import { loadTracker } from "@/lib/core/data";
import { headUrl, num } from "@/lib/ui/format";
import "./st.css";

export const metadata: Metadata = { title: "Gemeinsam gestreamt (Clips)" };

const TZ = "Europe/Berlin";
/** Abstand Berlin–UTC (Sommerzeit bis 25.10.2026, ab 28.3.2027 wieder): schnell, ohne Intl je Aufruf */
const off = (t: number) => (t < Date.UTC(2026, 9, 25, 1) || t >= Date.UTC(2027, 2, 28, 1) ? 7_200_000 : 3_600_000);
const dayOf = (t: number) => new Date(t + off(t)).toISOString().slice(0, 10);
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" });
const hrs = (ms: number) => (ms / 3600_000).toLocaleString("de-DE", { maximumFractionDigits: 1 });
/** Minuten seit Mitternacht (Berlin) */
const minOfDay = (t: number) => {
  const d = new Date(t + off(t));
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
const clock = (t: number) => new Date(t).toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
/** Nächste Mitternacht (Berlin) nach t */
const nextMidnight = (t: number) => {
  const d = new Date(t + off(t));
  const m = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return m - off(m - 3_600_000);
};

/** Abschnitt auf Tage (Berlin) aufteilen */
function splitDays(s: EstSpan): { day: string; from: number; to: number }[] {
  const out: { day: string; from: number; to: number }[] = [];
  for (let a = s.from; a < s.to; ) {
    const b = Math.min(s.to, nextMidnight(a));
    out.push({ day: dayOf(a), from: a, to: b });
    a = b;
  }
  return out;
}

async function Inner(props: PageProps<"/vorschau/[key]/stream-together">) {
  const root = await previewGate(props.params);
  const sp = await props.searchParams;
  const [{ spans, sessions, clips, liveFrom, offServer }, { state }] = await Promise.all([getCostreamEstimate(), loadTracker()]);
  const P = (id: string) => state.players[id];
  const name = (id: string) => P(id)?.name ?? id;

  const ms = (k: EstSpan["kind"]) => spans.filter((s) => s.kind === k).reduce((x, s) => x + s.to - s.from, 0);
  const pairKey = (s: EstSpan) => `${s.a}|${s.b}`;
  const pairs = new Map<string, { a: string; b: string; live: number; clip: number; clips: number; days: Set<string> }>();
  for (const s of spans) {
    const e = pairs.get(pairKey(s)) ?? pairs.set(pairKey(s), { a: s.a, b: s.b, live: 0, clip: 0, clips: 0, days: new Set() }).get(pairKey(s))!;
    e[s.kind] += s.to - s.from;
    e.clips += s.clips;
    e.days.add(dayOf(s.from));
  }
  const onlyClip = [...pairs.values()].filter((p) => p.live === 0).length;

  // Tage
  const days = new Map<string, { live: number; clip: number }>();
  const pieces = spans.flatMap((s) => splitDays(s).map((p) => ({ ...p, s })));
  for (const p of pieces) {
    const d = days.get(p.day) ?? days.set(p.day, { live: 0, clip: 0 }).get(p.day)!;
    d[p.s.kind] += p.to - p.from;
  }
  const dayList = [...days.keys()].sort();
  const first = dayList[0] ?? "2026-10-10";
  const last = dayList[dayList.length - 1] ?? first;
  const all: string[] = [];
  for (let t = new Date(`${first}T12:00:00Z`).getTime(); dayOf(t) <= last; t += 86_400_000) all.push(dayOf(t));
  const maxDay = Math.max(1, ...[...days.values()].map((d) => d.live + d.clip));
  const pick =
    typeof sp.tag === "string" && days.has(sp.tag)
      ? sp.tag
      : ([...days].filter(([d]) => d < dayOf(liveFrom)).sort((x, y) => y[1].clip - x[1].clip)[0]?.[0] ?? dayList[dayList.length - 1]);

  // Gewählter Tag: Zeilen je Paar
  const rows = new Map<string, { a: string; b: string; bars: { from: number; to: number; kind: EstSpan["kind"]; clips: number }[] }>();
  for (const p of pieces.filter((p) => p.day === pick)) {
    const r = rows.get(pairKey(p.s)) ?? rows.set(pairKey(p.s), { a: p.s.a, b: p.s.b, bars: [] }).get(pairKey(p.s))!;
    r.bars.push({ from: p.from, to: p.to, kind: p.s.kind, clips: p.s.clips });
  }
  const rowList = [...rows.values()].sort((x, y) => x.bars[0].from - y.bars[0].from);

  const W = 960, H = 150, bw = W / all.length;
  const liveDay = dayOf(liveFrom);
  return (
    <>
      <PageHead eyebrow="Vorschau · Gemeinsam gestreamt" title="Stream Together aus Clips" tone="twitch">
        <p>Live erfasst seit {dayLabel(liveDay)}, davor aus Clips geschätzt.</p>
      </PageHead>
      <Section tone="paper" tight>
        <dl className="grid st-figs st-figs--6">
          <Fig label="Live erfasst" tone="twitch" unit="h" hint="Minutengenau seit 13.11.">{hrs(ms("live"))}</Fig>
          <Fig label="Aus Clips geschätzt" tone="amethyst" unit="h" hint="Nur wo die Live-Erfassung nichts hat">{hrs(ms("clip"))}</Fig>
          <Fig label="Paare" tone="grass" hint="Alle Paare, live erfasst oder geschätzt">{num(pairs.size)}</Fig>
          <Fig label="Nur aus Clips" tone="amethyst" hint="Paare, die die Live-Erfassung nie gesehen hat">{num(onlyClip)}</Fig>
          <Fig label="Runden aus Clips" tone="gold" hint="Stream-Together-Runden mit mindestens zwei Spielern">{num(sessions)}</Fig>
          <Fig label="Clips mit Gästen" tone="diamond">{num(clips)}</Fig>
          <Fig label="Ohne CraftAttack" tone="redstone" hint="Clips, bei denen niemand auf dem Clip gerade auf CraftAttack online war: zählen nicht">{num(offServer)}</Fig>
        </dl>
      </Section>

      <Section title="Je Tag" id="tage" tone="white">
        <ul className="stt-legend">
          <li><i className="is-live" /> live erfasst</li>
          <li title="Nur solange beide live waren. Kein Clip: nicht zusammen. Ein Clip: sein Zustand gilt für den ganzen Zeitraum. Mehrere: erster ab Beginn, letzter bis Ende, Wechsel in der Mitte zwischen zwei Clips">
            <i className="is-clip" /> aus Clips geschätzt
          </li>
        </ul>
        <svg className="stt-days" viewBox={`0 0 ${W} ${H + 18}`} role="img" aria-label="Stunden gemeinsam gestreamt je Tag">
          {all.map((d, i) => {
            const v = days.get(d) ?? { live: 0, clip: 0 };
            const hl = (v.live / maxDay) * H, hc = (v.clip / maxDay) * H;
            return (
              <a key={d} href={`${root}/stream-together?tag=${d}#tag`}>
                <title>{`${dayLabel(d)}: ${hrs(v.live)} h live, ${hrs(v.clip)} h geschätzt`}</title>
                <rect x={i * bw} y={0} width={bw} height={H} className={`stt-hit${d === pick ? " is-pick" : ""}`} />
                <rect x={i * bw + 1} y={H - hl - hc} width={Math.max(1, bw - 2)} height={hc} className="stt-bar is-clip" />
                <rect x={i * bw + 1} y={H - hl} width={Math.max(1, bw - 2)} height={hl} className="stt-bar is-live" />
                {(d.endsWith("-01") || d.endsWith("-15") || i === 0) && (
                  <text x={i * bw} y={H + 14} className="stt-tick">
                    {dayLabel(d).replace(/^\w+\.?,? /, "")}
                  </text>
                )}
              </a>
            );
          })}
          <line x1={all.indexOf(liveDay) * bw} x2={all.indexOf(liveDay) * bw} y1={0} y2={H} className="stt-livefrom" />
        </svg>
      </Section>

      <Section title={`${dayLabel(pick)}: wer mit wem`} id="tag" tone="paper">
        <div className="stt-day">
          <div className="stt-axis" aria-hidden>
            {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => (
              <span key={h} style={{ left: `${(h / 24) * 100}%` }}>{h}</span>
            ))}
          </div>
          {rowList.length === 0 && <p>An diesem Tag nichts.</p>}
          {rowList.map((r) => (
            <div key={`${r.a}|${r.b}`} className="stt-row">
              <span className="stt-pair">
                {[r.a, r.b].map((id) => (
                  <Link key={id} href={`/spieler/${id}`} title={name(id)}>
                    <img src={headUrl(P(id)?.uuid, 32, id)} alt="" width={20} height={20} /> {name(id)}
                  </Link>
                ))}
              </span>
              <span className="stt-track">
                {r.bars.map((b, i) => {
                  const x = minOfDay(b.from) / 1440, w = Math.max(0.004, (b.to - b.from) / 86_400_000);
                  return (
                    <i
                      key={i}
                      className={`stt-span is-${b.kind}`}
                      style={{ left: `${x * 100}%`, width: `${Math.min(w, 1 - x) * 100}%` }}
                      title={`${clock(b.from)}–${clock(b.to)} · ${b.kind === "live" ? "live erfasst" : `aus ${num(b.clips)} Clips geschätzt`}`}
                    />
                  );
                })}
              </span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Paare" id="paare" tone="white">
        <table className="stt-table">
          <thead>
            <tr>
              <th>Paar</th>
              <th title="Live erfasst">live h</th>
              <th title="Aus Clips geschätzt">geschätzt h</th>
              <th>Clips</th>
              <th>Tage</th>
            </tr>
          </thead>
          <tbody>
            {[...pairs.values()]
              .sort((x, y) => y.live + y.clip - (x.live + x.clip))
              .slice(0, 60)
              .map((p) => (
                <tr key={`${p.a}|${p.b}`} className={p.live ? "" : "is-new"}>
                  <td>
                    <Link href={`/spieler/${p.a}`}>{name(p.a)}</Link> &amp; <Link href={`/spieler/${p.b}`}>{name(p.b)}</Link>
                  </td>
                  <td>{p.live ? hrs(p.live) : "–"}</td>
                  <td>{p.clip ? hrs(p.clip) : "–"}</td>
                  <td>{num(p.clips)}</td>
                  <td>{num(p.days.size)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/stream-together">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Stream Together aus Clips" />}>
      <Inner {...props} />
    </Suspense>
  );
}
