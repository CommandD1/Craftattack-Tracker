import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { CalendarDays, Handshake, Users } from "lucide-react";
import { pageTab, PageTabs } from "@/components/PageTabs";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { Fig } from "@/components/Fig";
import { Explain } from "@/components/Explain";
import { CaFilter } from "@/components/CaFilter";
import { RevealRows } from "@/components/RevealRows";
import { PageSkeleton } from "@/components/Skeletons";
import { connection } from "next/server";
import { getCostreamView, type EstSpan } from "@/lib/twitch/costreamEstimate";
import { caModeOf, caParam, type CaMode } from "@/lib/players/onlineSpans";
import { loadTracker } from "@/lib/core/data";
import { headUrl, num } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";
import "./st.css";

/** Zeilen von „Alle Paare“, die gleich aufgebaut werden */
const PAIRS_FIRST = 20;

const TABS = [
  { key: "tage", label: "Tage", icon: CalendarDays, hint: "Je Tag, und an einem Tag wer mit wem", anchors: ["tage", "tag"] },
  { key: "paare", label: "Paare", icon: Handshake, hint: "Wer am längsten zusammen live war", anchors: ["paare", "alle"] },
  { key: "spieler", label: "Spieler", icon: Users, hint: "Wer mit den meisten anderen live war", anchors: ["spieler"] },
] as const;

export const metadata: Metadata = {
  title: "Gemeinsam gestreamt",
  description: "Wer mit wem über „Gemeinsam streamen“ auf Twitch live war: seit 13.11. live erfasst, davor aus Clips geschätzt.",
};

const MODES: CaMode[] = ["einer", "alle"];
const TZ = "Europe/Berlin";
/** Abstand Berlin–UTC (Sommerzeit bis 25.10.2026, ab 28.3.2027 wieder): schnell, ohne Intl je Aufruf */
const off = (t: number) => (t < Date.UTC(2026, 9, 25, 1) || t >= Date.UTC(2027, 2, 28, 1) ? 7_200_000 : 3_600_000);
const dayOf = (t: number) => new Date(t + off(t)).toISOString().slice(0, 10);
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" });
const shortDay = (d: string) => `${Number(d.slice(8))}.${Number(d.slice(5, 7))}.`;
const hrs = (ms: number) => (ms / 3600_000).toLocaleString("de-DE", { maximumFractionDigits: ms >= 36_000_000 ? 0 : 1 });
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
function splitDays(s: { from: number; to: number }): { day: string; from: number; to: number }[] {
  const out: { day: string; from: number; to: number }[] = [];
  for (let a = s.from; a < s.to; ) {
    const b = Math.min(s.to, nextMidnight(a));
    out.push({ day: dayOf(a), from: a, to: b });
    a = b;
  }
  return out;
}

/** „Schöne“ Rasterweite in Stunden für die Tagesbalken */
const niceStep = (maxH: number) => [1, 2, 5, 10, 20, 25, 50, 100].find((s) => maxH / s <= 5) ?? 200;

async function Inner(props: PageProps<"/twitch/gemeinsam">) {
  await connection();
  const sp = await props.searchParams;
  const tab = pageTab(TABS, sp.ansicht);
  const mode = caModeOf(sp) === "alle" ? "alle" : "einer";
  const [{ spans, sessions, clips, liveFrom, offServer, gaps }, { state }] = await Promise.all([getCostreamView(mode), loadTracker()]);
  const P = (id: string) => state.players[id];
  const name = (id: string) => P(id)?.name ?? id;
  const q = (extra: Record<string, string>) => {
    const u = new URLSearchParams(extra);
    if (caParam(mode)) u.set("ca", caParam(mode));
    return `/twitch/gemeinsam?${u}`;
  };

  const ms = (k: EstSpan["kind"]) => spans.filter((s) => s.kind === k).reduce((x, s) => x + s.to - s.from, 0);
  const total = ms("live") + ms("clip");
  const pairKey = (s: EstSpan) => `${s.a}|${s.b}`;
  const pairs = new Map<string, { a: string; b: string; live: number; clip: number; clips: number; days: Set<string> }>();
  for (const s of spans) {
    const e = pairs.get(pairKey(s)) ?? pairs.set(pairKey(s), { a: s.a, b: s.b, live: 0, clip: 0, clips: 0, days: new Set() }).get(pairKey(s))!;
    e[s.kind] += s.to - s.from;
    e.clips += s.clips;
    e.days.add(dayOf(s.from));
  }
  const pairList = [...pairs.values()].sort((x, y) => y.live + y.clip - (x.live + x.clip));
  const onlyClip = pairList.filter((p) => p.live === 0).length;
  // Je Spieler: Partner und Stunden
  const per = new Map<string, { partners: Set<string>; ms: number }>();
  for (const p of pairList)
    for (const [me, other] of [[p.a, p.b], [p.b, p.a]]) {
      const e = per.get(me) ?? per.set(me, { partners: new Set(), ms: 0 }).get(me)!;
      e.partners.add(other);
      e.ms += p.live + p.clip;
    }
  const social = [...per].filter(([id]) => P(id)).sort((x, y) => y[1].partners.size - x[1].partners.size || y[1].ms - x[1].ms);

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
  // Tracker-Lücken je Tag (nur im Filter CraftAttack von Belang: dort gilt niemand als online)
  const gapDay = new Map<string, number>();
  if (mode !== "alle") for (const g of gaps) for (const p of splitDays(g)) gapDay.set(p.day, (gapDay.get(p.day) ?? 0) + p.to - p.from);
  const maxH = Math.max(1, ...[...days.values()].map((d) => (d.live + d.clip) / 3600_000));
  const step = niceStep(maxH);
  const top = Math.ceil(maxH / step) * step;
  const pick =
    typeof sp.tag === "string" && days.has(sp.tag)
      ? sp.tag
      : ([...days].sort((x, y) => y[1].live + y[1].clip - (x[1].live + x[1].clip))[0]?.[0] ?? last);

  // Gewählter Tag: Zeilen je Paar
  const rows = new Map<string, { a: string; b: string; ms: number; bars: { from: number; to: number; kind: EstSpan["kind"]; clips: number }[] }>();
  for (const p of pieces.filter((p) => p.day === pick)) {
    const r = rows.get(pairKey(p.s)) ?? rows.set(pairKey(p.s), { a: p.s.a, b: p.s.b, ms: 0, bars: [] }).get(pairKey(p.s))!;
    r.bars.push({ from: p.from, to: p.to, kind: p.s.kind, clips: p.s.clips });
    r.ms += p.to - p.from;
  }
  const rowList = [...rows.values()].sort((x, y) => x.bars[0].from - y.bars[0].from);
  const pickI = dayList.indexOf(pick);

  const W = 960, H = 170, L = 34, bw = (W - L) / Math.max(1, all.length);
  const y = (h: number) => H - (h / top) * H;
  const liveDay = dayOf(liveFrom);
  const liveX = L + all.indexOf(liveDay) * bw;
  const head = (id: string, size = 20) => <img src={headUrl(P(id)?.uuid, 32, id)} alt="" width={size} height={size} className="stt-head" />;
  const topPairs = pairList.slice(0, 12);
  const pairMax = Math.max(1, ...topPairs.map((p) => p.live + p.clip));
  const pairRow = (p: (typeof pairList)[number]) => (
    <tr key={`${p.a}|${p.b}`} className={p.live ? "" : "is-new"}>
      <td>
        <Link href={playerHref(p.a)}>{name(p.a)}</Link> &amp; <Link href={playerHref(p.b)}>{name(p.b)}</Link>
      </td>
      <td>{p.live ? hrs(p.live) : "–"}</td>
      <td>{p.clip ? hrs(p.clip) : "–"}</td>
      <td>{num(p.clips)}</td>
      <td>{num(p.days.size)}</td>
    </tr>
  );

  return (
    <>
      <PageHead eyebrow="Twitch" title="Gemeinsam gestreamt" tone="twitch">
        <p>
          Wer mit wem über „Gemeinsam streamen“ live war.{" "}
          <Explain>
            Seit {dayLabel(liveDay)} minutengenau live erfasst. Davor aus Clips geschätzt: nur solange beide live waren; ein Clip mit beiden gilt bis zum nächsten Clip
            ohne einen von beiden, der Wechsel liegt in der Mitte. Im Filter „CraftAttack“ zählen nur Clips, auf denen gerade jemand auf CraftAttack war, und auch live
            nur die Zeit, in der mindestens einer der beiden auf dem Server war (in Tracker-Lücken gilt niemand als online). „Alles“ nimmt alle Clips und alle Spiele.
          </Explain>
        </p>
        <CaFilter path="/twitch/gemeinsam" sp={sp} mode={mode} modes={MODES} />
      </PageHead>

      <Section tone="ink" tight>
        <dl className="grid st-figs">
          <Fig tone="white" label="Stunden gemeinsam" unit="h" note={`${hrs(ms("clip"))} h davon geschätzt`} noteHint="Vor der Live-Erfassung aus Clips geschätzt">
            {hrs(total)}
          </Fig>
          <Fig tone="white" label="Paare" note={`${num(onlyClip)} nur aus Clips`} noteHint="Paare, die die Live-Erfassung nie gesehen hat" href="#paare">
            {num(pairs.size)}
          </Fig>
          <Fig tone="white" label="Spieler dabei" hint="Mit mindestens einem anderen Spieler gemeinsam live" href="#spieler">
            {num(social.length)}
          </Fig>
          <Fig tone="white" label="Clips mit Gästen" hint={`${num(sessions)} Runden aus Clips${mode === "alle" ? `; davon ${num(offServer)} ohne CraftAttack` : `; ${num(offServer)} Clips ohne CraftAttack zählen nicht`}`}>
            {num(clips)}
          </Fig>
        </dl>
        <div style={{ marginTop: 20 }}>
          <PageTabs path="/twitch/gemeinsam" tabs={TABS} value={tab} keep={{ ca: caParam(mode), tag: typeof sp.tag === "string" && days.has(sp.tag) ? sp.tag : null }} />
        </div>
      </Section>

      {tab === "tage" && (
      <>
      <Section title="Je Tag" id="tage" tone="white">
        <ul className="stt-legend" aria-label="Legende">
          <li><i className="is-live" /> live erfasst</li>
          <li><i className="is-clip" /> aus Clips geschätzt</li>
          {gapDay.size > 0 && (
            <li title="Der Tracker hatte keine Daten: niemand gilt als online, im Filter CraftAttack zählt dort nichts">
              <i className="is-gap" /> Tracker-Lücke
            </li>
          )}
        </ul>
        <svg className="stt-days" viewBox={`0 0 ${W} ${H + 22}`} role="img" aria-label="Stunden gemeinsam gestreamt je Tag">
          <defs>
            <pattern id="stt-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" className="stt-hatch-bg" />
              <rect width="3" height="6" className="stt-hatch-fg" />
            </pattern>
          </defs>
          {Array.from({ length: top / step + 1 }, (_, i) => i * step).map((h) => (
            <g key={h} className="stt-grid">
              <line x1={L} x2={W} y1={y(h)} y2={y(h)} />
              <text x={L - 6} y={y(h) + 4} textAnchor="end">{h ? `${h} h` : "0"}</text>
            </g>
          ))}
          {all.map((d, i) => {
            const gap = gapDay.get(d) ?? 0;
            return gap >= 3600_000 ? (
              <rect key={`g${d}`} x={L + i * bw} y={0} width={bw} height={H} className="stt-gap" style={{ opacity: Math.min(1, gap / 43_200_000) }}>
                <title>{`${dayLabel(d)}: ${hrs(gap)} h Tracker-Lücke`}</title>
              </rect>
            ) : null;
          })}
          {all.map((d, i) => {
            const v = days.get(d) ?? { live: 0, clip: 0 };
            const hl = (v.live / 3600_000 / top) * H, hc = (v.clip / 3600_000 / top) * H;
            const x = L + i * bw + 1, w = Math.max(1, bw - 2);
            return (
              <a key={d} href={days.has(d) ? `${q({ tag: d })}#tag` : undefined}>
                <title>{`${dayLabel(d)}: ${hrs(v.live + v.clip)} h${v.clip ? ` (geschätzt)` : ""}`}</title>
                <rect x={L + i * bw} y={0} width={bw} height={H} className={`stt-hit${d === pick ? " is-pick" : ""}`} />
                {hc > 0 && <rect x={x} y={H - hl - hc} width={w} height={hc} className="stt-bar is-clip" rx={Math.min(2, w / 2)} />}
                {hl > 0 && <rect x={x} y={H - hl} width={w} height={hl} className="stt-bar is-live" rx={Math.min(2, w / 2)} />}
                {(d.endsWith("-01") || d.endsWith("-15") || i === 0) && (
                  <text x={L + i * bw} y={H + 16} className="stt-tick">
                    {shortDay(d)}
                  </text>
                )}
              </a>
            );
          })}
          {all.includes(liveDay) && (
            <g className="stt-livefrom">
              <line x1={liveX} x2={liveX} y1={0} y2={H} />
              <text x={liveX + 4} y={12}>live ab {shortDay(liveDay)}</text>
            </g>
          )}
        </svg>
      </Section>

      <Section title={`${dayLabel(pick)}: wer mit wem`} id="tag" tone="paper">
        <nav className="stt-daynav" aria-label="Tag wechseln">
          {pickI > 0 && <Link href={`${q({ tag: dayList[pickI - 1] })}#tag`} scroll={false}>← {shortDay(dayList[pickI - 1])}</Link>}
          <span>{rowList.length ? `${num(rowList.length)} Paare · ${hrs(rowList.reduce((t, r) => t + r.ms, 0))} h` : "nichts"}</span>
          {pickI >= 0 && pickI < dayList.length - 1 && <Link href={`${q({ tag: dayList[pickI + 1] })}#tag`} scroll={false}>{shortDay(dayList[pickI + 1])} →</Link>}
        </nav>
        <div className="stt-day">
          <div className="stt-axis" aria-hidden>
            {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => (
              <span key={h} style={{ left: `${(h / 24) * 100}%` }}>{h}</span>
            ))}
          </div>
          {rowList.map((r) => (
            <div key={`${r.a}|${r.b}`} className="stt-row">
              <span className="stt-pair">
                {[r.a, r.b].map((id) => (
                  <Link key={id} href={playerHref(id)} title={name(id)}>
                    {head(id)} {name(id)}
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
      </>
      )}

      {tab === "paare" && (
      <>
      <Section title="Meiste gemeinsame Zeit" id="paare" tone="paper">
        <ol className="stt-pairs">
          {topPairs.map((p) => (
            <li key={`${p.a}|${p.b}`}>
              <span className="stt-duo">
                <Link href={playerHref(p.a)} title={name(p.a)}>{head(p.a, 28)}</Link>
                <Link href={playerHref(p.b)} title={name(p.b)}>{head(p.b, 28)}</Link>
                <span className="stt-duo__names">
                  {name(p.a)} &amp; {name(p.b)}
                </span>
              </span>
              <span className="stt-meter" title={`${hrs(p.live)} h live, ${hrs(p.clip)} h geschätzt · ${num(p.days.size)} Tage`}>
                {p.live > 0 && <i className="is-live" style={{ width: `${(p.live / pairMax) * 100}%` }} />}
                {p.clip > 0 && <i className="is-clip" style={{ width: `${(p.clip / pairMax) * 100}%` }} />}
              </span>
              <b className="stt-val">{hrs(p.live + p.clip)} h</b>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Alle Paare" id="alle" tone="white">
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
            {pairList.slice(0, PAIRS_FIRST).map(pairRow)}
            {pairList.length > PAIRS_FIRST && (
              <RevealRows count={pairList.length - PAIRS_FIRST} label="Paare" cols={5}>
                {pairList.slice(PAIRS_FIRST).map(pairRow)}
              </RevealRows>
            )}
          </tbody>
        </table>
      </Section>
      </>
      )}

      {tab === "spieler" && (
      <Section title="Mit den meisten Partnern" id="spieler" tone="white">
        <ul className="stt-social">
          {social.slice(0, 18).map(([id, e]) => (
            <li key={id} title={`${num(e.partners.size)} Partner · ${hrs(e.ms)} h gemeinsam`}>
              <Link href={playerHref(id)}>
                {head(id, 36)}
                <span className="stt-social__name">{name(id)}</span>
                <b>{num(e.partners.size)}</b>
              </Link>
              <span className="stt-social__partners" aria-label="Partner">
                {[...e.partners]
                  .filter((o) => P(o))
                  .slice(0, 10)
                  .map((o) => (
                    <span key={o} title={name(o)}>{head(o, 14)}</span>
                  ))}
              </span>
            </li>
          ))}
        </ul>
      </Section>
      )}


    </>
  );
}

export default function Page(props: PageProps<"/twitch/gemeinsam">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Twitch" title="Gemeinsam gestreamt" />}>
      <Inner {...props} />
    </Suspense>
  );
}
