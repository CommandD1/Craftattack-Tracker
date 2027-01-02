import { Bar, DayChart, StackBar, WeekHeatmap, lineMax, type Segment } from "@/components/HubCharts";
import { adRange } from "@/lib/twitch/adEstimate";
import { Fig } from "@/components/Fig";
import { Explain } from "@/components/Explain";
import { DataTable } from "@/components/DataTable";
import { PageHead } from "@/components/PageHead";
import { PickBand } from "@/components/PickBand";
import { Section } from "@/components/Section";
import { dayRange } from "@/lib/core/dayRange";
import { isoDayFmt, weekdayHourFmt, utcDayFmt, dayDmTimeFmt } from "@/lib/ui/dateFormats";
import Link from "next/link";
import { CalendarDays, ChartLine, Clapperboard, Users } from "lucide-react";
import { pageTab, PageTabs, tabHref } from "@/components/PageTabs";
import { Fold } from "@/components/Fold";
import { boardHref } from "@/lib/stats/leaderboards";
import { connection } from "next/server";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { Head } from "@/components/Head";
import { getShelf } from "@/lib/twitch/shelf";
import { ShowMore } from "@/components/ShowMore";
import { PlayerMemory } from "@/components/PlayerMemory";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { EventFeed } from "@/components/EventFeed";
import { LiveStreams } from "@/app/twitch/LiveStreams";
import { Chart, Record } from "@/components/StatCards";
import { craftFilter, loadTracker } from "@/lib/core/data";
import { getHistoryAll } from "@/lib/stats/totals";
import { getSeries } from "@/lib/stats/series";
import { getTwitchSubscriptionBoard, getTwitchSubscriptionMinuteRecord } from "@/lib/twitch/supportStore";
import { getEarningsTotals, getSubsTotals } from "@/lib/twitch/earnings";
import { getFeedFilter } from "@/lib/events/feedThresholds";
import { getTwitchAllExtras, getTwitchPage, type TwHour } from "@/lib/twitch/twitchPage";
import { eur, eurRange, num, bigNum, bigParts, dec, dateTime } from "@/lib/ui/format";
import { METRIC_TONE } from "@/lib/ui/statTone";
import { graphHref } from "@/lib/stats/graphQuery";
import { CaFilter } from "@/components/CaFilter";
import { caModeOf } from "@/lib/players/onlineSpans";
import "../youtube/youtube.css";
import "./twitch.css";

const TABS = [
  { key: "uebersicht", label: "Übersicht", icon: CalendarDays, hint: "Wer live ist, Stunden je Tag und Uhrzeit", anchors: ["tw-live", "tw-tage", "tw-rhythmus", "tw-mehr"] },
  { key: "streamer", label: "Streamer", icon: Users, hint: "Alle Streamer im Vergleich, Rekorde und Empfehlungen", anchors: ["tw-streamer", "tw-rekorde", "tw-regal"] },
  { key: "streams", label: "Streams", icon: Clapperboard, hint: "Einzelne Streams und die Chronik", anchors: ["tw-streams", "tw-chronik"] },
  { key: "verlauf", label: "Verlauf", icon: ChartLine, hint: "Zuschauer, Subs und Einnahmen über die Staffel", anchors: ["tw-verlauf"] },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export const metadata: Metadata = {
  title: "Twitch",
  description: "CraftAttack 14 auf Twitch: wer gerade streamt, Stream-Stunden, Zuschauer, Subs und Einnahmen – gesamt oder je Spieler.",
};

const HOUR = 3600_000;
const long = (d: string) => utcDayFmt.format(new Date(`${d}T12:00:00Z`));
const hm = (min: number) => {
  const m = Math.round(min);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} h`;
};

/** Summen über Stunden-Zeilen */
interface Agg {
  s: number;
  so: number;
  vh: number;
  vhOn: number;
  mxOn: number;
  mx: number;
}
const agg = (rows: TwHour[]): Agg =>
  rows.reduce((a, r) => ({ s: a.s + r.s, so: a.so + r.so, vh: a.vh + r.vh, vhOn: a.vhOn + r.vhOn, mxOn: Math.max(a.mxOn, r.mxOn), mx: Math.max(a.mx, r.mx) }), { s: 0, so: 0, vh: 0, vhOn: 0, mxOn: 0, mx: 0 });
/** Ø Zuschauer bei Streamern auf dem Server je Stream-Stunde */
const avgOn = (a: Agg) => (a.so > 0 ? a.vhOn / (a.so / 3600) : 0);
/** Ø Zuschauer über die ganze Stream-Zeit (Auswahl „Alles“) */
const avgAll = (a: Agg) => (a.s > 0 ? a.vh / (a.s / 3600) : 0);

/* ---------- Diagramme ---------- */

interface TwDay {
  day: string;
  on: number;
  off: number;
  /** aus VODs ergänzt (Tracker-Lücke): laut Titel auf dem Server / sonst */
  fillOn: number;
  fillOff: number;
  avg: number | null;
  /** Ø enthält geschätzte Zuschauer (Tracker-Lücke) */
  est: boolean;
  /** Woher „auf dem Server“ in der Lücke stammt (Tooltip im Stundendiagramm) */
  why?: string;
}

/** Stapel: auf dem Server (gemessen, dann aus VODs), daneben (gemessen, dann aus VODs) */
const segsOf = (d: TwDay): Segment[] => [
  [d.on, "tw-chart__on"],
  [d.fillOn, "tw-chart__fillon"],
  [d.off, "tw-chart__off"],
  [d.fillOff, "tw-chart__filloff"],
];
const dotClass = (d: TwDay) => (d.est ? "tw-chart__dot tw-chart__dot--est" : "tw-chart__dot");

/** Schraffur für Zeiten aus VODs */
const HATCH = (
  <defs>
    <pattern id="tw-hatch-on" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="6" height="6" className="tw-hatch__bg" />
      <rect width="3" height="6" className="tw-hatch__on" />
    </pattern>
    <pattern id="tw-hatch-off" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="6" height="6" className="tw-hatch__bg" />
      <rect width="3" height="6" className="tw-hatch__off" />
    </pattern>
  </defs>
);

/** Stream-Stunden je Tag (auf dem Server / daneben) und Ø Zuschauer als Linie; Tage sind anklickbar */
function StreamDays({ data, href, active }: { data: TwDay[]; href: (day: string) => string; active: string | null }) {
  const hasFill = data.some((d) => d.fillOn + d.fillOff > 0);
  const avg = data.map((d) => d.avg);
  const days = data.map((d) => {
    const fillText = d.fillOn + d.fillOff > 0 ? ` (davon aus VODs ergänzt: ${dec(d.fillOn)} h auf dem Server laut Titel, ${dec(d.fillOff)} h daneben)` : "";
    const live = d.on + d.off + d.fillOn + d.fillOff > 0;
    const tip = `${long(d.day)}: ${dec(d.on + d.fillOn)} h auf dem Server, ${dec(d.off + d.fillOff)} h daneben${fillText}${d.avg !== null ? ` · Ø ${d.est ? "≈" : ""}${num(Math.round(d.avg))} Zuschauer${d.est ? " (teils geschätzt)" : ""}` : ""}${live ? " – klicken für den Tag" : ""}`;
    return { day: d.day, segs: segsOf(d), tip, href: live ? href(d.day) : undefined, active: d.day === active };
  });
  return (
    <DayChart
      days={days}
      lines={[{ cls: "tw-chart__avg", values: avg, broken: true, dot: (i) => dotClass(data[i]) }]}
      label="Stream-Stunden je Tag, auf dem Server und daneben, mit Ø Zuschauern"
      barUnit={(v) => `${dec(v, 0)} h`}
      defs={HATCH}
    >
      <span>
        <i className="tw-chart__on" /> live und auf dem Server
      </span>
      <span>
        <i className="tw-chart__off" /> live, aber nicht auf dem Server
      </span>
      {hasFill && (
        <span>
          <i className="tw-chart__fillon" />
          <i className="tw-chart__filloff" /> <span title="Aus VODs ergänzt, wo der Tracker nichts aufgezeichnet hat (auf dem Server laut Titel / daneben)">aus VODs</span>
        </span>
      )}
      <span>
        <i className="yt-legend__line tw-legend__avg" /> <span title={`Ø Zuschauer auf dem Server, eigene Skala bis ${num(lineMax(avg))}`}>Ø Zuschauer</span>
      </span>
      {data.some((d) => d.est) && (
        <span>
          <i className="tw-legend__est" /> <span title="Zuschauer in Tracker-Lücken aus dem Schnitt">teils geschätzt</span>
        </span>
      )}
      <span>Tag anklicken für seine Streams</span>
    </DayChart>
  );
}

/** Ein Tag in Stunden: dieselben Stapel wie im Tagesdiagramm, Ø Zuschauer als Punkte */
function HourChart({ data, gaps }: { data: TwDay[]; gaps: { a: number; b: number; label: string }[] }) {
  const W = 1000, H = 220, top = 12, bottom = 26;
  const ch = H - top - bottom;
  const bw = W / 24;
  const maxBar = Math.max(1 / 60, ...data.map((d) => d.on + d.off + d.fillOn + d.fillOff));
  const maxAvg = Math.max(1, ...data.map((d) => d.avg ?? 0));
  const y = (v: number, max: number) => top + ch - (v / (max * 1.05)) * ch;
  return (
    <figure className="yt-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Stream-Stunden je Stunde des Tages">
        {gaps.map((g) => (
          <g key={g.a}>
            <title>{g.label}</title>
            <rect className="tw-chart__gap" x={g.a * bw} y={top} width={Math.max(2, (g.b - g.a) * bw)} height={ch} />
          </g>
        ))}
        {data.map((d, i) => {
          return (
            <g key={i}>
              <title>{`${i}–${i + 1} Uhr: ${dec((d.on + d.fillOn) * 60, 0)} Min. auf dem Server, ${dec((d.off + d.fillOff) * 60, 0)} Min. daneben${d.fillOn + d.fillOff > 0 ? ` (teils aus VODs${d.why ? `; auf dem Server ${d.why}` : ""})` : ""}${d.avg !== null ? ` · Ø ${d.est ? "≈" : ""}${num(Math.round(d.avg))} Zuschauer` : ""}`}</title>
              <StackBar segs={segsOf(d)} x={i * bw + bw * 0.12} w={bw * 0.76} y={(v) => y(v, maxBar)} />
              <rect x={i * bw} y={top} width={bw} height={ch} className="tw-chart__hit" />
              {i % 3 === 0 && (
                <text className="yt-chart__axis" x={i * bw + bw / 2} y={H - 8} textAnchor="middle">
                  {i}
                </text>
              )}
            </g>
          );
        })}
        {data.map((d, i) => (d.avg !== null ? <circle key={i} className={dotClass(d)} cx={i * bw + bw / 2} cy={y(d.avg, maxAvg)} r={4} /> : null))}
      </svg>
      <figcaption className="yt-legend">
        <span title="Voll = 60 Minuten eines Streamers">Balken: Stream-Zeit je Stunde</span>
        {gaps.length > 0 && (
          <span>
            <i className="tw-chart__gap" /> {gaps.map((g) => g.label).join(", ")}: Stunden schraffiert aus den VODs
          </span>
        )}
        <span>
          <i className="tw-legend__dot" /> <span title={`Ø Zuschauer auf dem Server, eigene Skala bis ${num(Math.round(maxAvg))}`}>Ø Zuschauer</span>
        </span>
      </figcaption>
    </figure>
  );
}

/* ---------- Seite ---------- */

/** Alle Zahlen der Seite; die Abschnitte darunter zeigen sie nur an */
async function loadTwitch(props: PageProps<"/twitch">) {
  // Zuerst: getTwitchPage liest Date.now(), das meldet Next.js sonst als Fehler
  await connection();
  const sp = await props.searchParams;
  // „CraftAttack“ (Standard) = nur Zeit auf dem Server; „Alles“ = die ganze Stream-Zeit (?ca=alle)
  const all = caModeOf(sp) === "alle";
  const caQ = all ? "ca=alle" : "";
  const [{ state, events, now }, data, subsTotals, eurTotals, extras] = await Promise.all([loadTracker(), getTwitchPage(), getSubsTotals(), getEarningsTotals(), all ? getTwitchAllExtras() : null]);
  // „Alles“: alle Streams, Abos und Einnahmen im ganzen Stream; sonst nur CraftAttack-Streams und Zeit auf dem Server
  const streamList = all ? data.streamsAll : data.streams;
  const name = (id: string) => state.players[id]?.name ?? id;

  // Stunden je Spieler (sortiert nach Zeit, aus lib/twitch/twitchPage.ts)
  const byPlayer = new Map<string, TwHour[]>();
  for (const r of data.hours) if (state.players[r.player]) (byPlayer.get(r.player) ?? byPlayer.set(r.player, []).get(r.player)!).push(r);
  const streamers = [...byPlayer].filter(([, rows]) => rows.some((r) => (all ? r.s : r.so) > 0)).map(([id]) => id);
  const player = typeof sp.spieler === "string" && streamers.includes(sp.spieler) ? sp.spieler : null;
  // Mit gewähltem Streamer gibt es keinen Vergleich aller
  const tabs = player ? TABS.filter((t) => t.key !== "streamer") : TABS;
  const tab = pageTab<TabKey>(tabs, sp.ansicht);
  // Gewählt, aber nur neben dem Server gestreamt: Hinweis mit Link auf „Alles“
  const offOnly = !player && !all && typeof sp.spieler === "string" && (byPlayer.get(sp.spieler) ?? []).some((r) => r.s > 0) ? sp.spieler : null;
  const pick = streamers.map((id) => ({ id, name: name(id), uuid: state.players[id]?.uuid, alias: state.players[id]?.twitchLogin ?? null })).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const hours = player ? (byPlayer.get(player) ?? []) : data.hours.filter((r) => state.players[r.player]);
  const streams = streamList.filter((s) => state.players[s.player] && (!player || s.player === player));
  const total = agg(hours);
  const pname = player ? name(player) : "";
  const P = player ? encodeURIComponent(player) : "";
  // Aus VODs ergänzte Stream-Zeit in Tracker-Lücken (lib/twitch/twitchPage.ts vodFill), je Spieler
  const fills = data.fill.filter((f) => state.players[f.player] && (!player || f.player === player));
  const fillOf = new Map<string, { s: number; so: number; vh: number }>();
  for (const f of data.fill) {
    const a = fillOf.get(f.player) ?? { s: 0, so: 0, vh: 0 };
    fillOf.set(f.player, { s: a.s + f.s, so: a.so + f.so, vh: a.vh + f.vhEst });
  }
  const fillTotal = fills.reduce((a, f) => ({ s: a.s + f.s, so: a.so + f.so, vh: a.vh + f.vhEst }), { s: 0, so: 0, vh: 0 });

  // Je CraftAttack-Stream: Ø und Höchstwert der Zuschauer aus den Stunden-Zeilen
  const streamStats = (s: (typeof streams)[number]) => {
    const from = Math.floor(s.start / HOUR) * HOUR;
    const a = agg((byPlayer.get(s.player) ?? []).filter((r) => r.h >= from && r.h < s.end));
    const fs = data.fill.filter((f) => f.player === s.player && f.h >= from && f.h < s.end);
    const est = fs.reduce((x, f) => x + f.vhEst, 0);
    // Zeit auf dem Server in Tracker-Lücken (aus dem VOD, laut Titel)
    const estMin = fs.reduce((x, f) => x + f.so, 0) / 60;
    return { ...s, avg: all ? avgAll(a) : avgOn(a), peak: all ? a.mx : a.mxOn, vhOn: all ? a.vh : a.vhOn, est, estMin };
  };

  // Je Streamer (Tabelle) und Platz des gewählten
  const followers = (id: string) => (state.players[id]?.followersAt ? (state.players[id]?.followersOnServer ?? 0) : 0);
  const per = streamers
    .map((id) => {
      const a = agg(byPlayer.get(id)!);
      const st = streamList.filter((s) => s.player === id);
      // Subs und Einnahmen wie auf Spielerseite und Graph: alles auf dem Server, nicht nur Streams ab 10 Minuten
      const f = fillOf.get(id) ?? { s: 0, so: 0, vh: 0 };
      // Stunden mit Ergänzung aus VODs; Zuschauerstunden in Lücken geschätzt (est), Ø und Höchstwert nur gemessen
      return { id, ...a, avg: all ? avgAll(a) : avgOn(a), sAll: a.s + f.s, soAll: a.so + f.so, est: f.vh, vhAll: (all ? a.vh : a.vhOn) + f.vh, streams: st.length, peak: all ? a.mx : a.mxOn, total: state.players[id]?.followers ?? null,
        ...(extras
          ? { subs: st.reduce((x, s) => x + (s.subsAll ?? 0), 0), eur: st.reduce((x, s) => x + (s.eurAll ?? 0), 0), unknown: st.filter((x) => x.subsAll === null).length, followers: extras.followerGain.get(id) ?? 0 }
          : { subs: subsTotals.get(id)?.value ?? 0, eur: eurTotals.get(id) ?? 0, unknown: st.filter((x) => x.unknown).length, followers: followers(id) }) };
    })
    .sort((a, b) => b.vhAll - a.vhAll);
  const me = player ? per.find((r) => r.id === player) : undefined;
  const rank = me ? per.indexOf(me) + 1 : 0;
  const mine = player ? (me ? [me] : []) : per;
  const sumSubs = mine.reduce((x, r) => x + r.subs, 0);
  const sumEur = mine.reduce((x, r) => x + r.eur, 0);
  const sumUnknown = mine.reduce((x, r) => x + r.unknown, 0);
  const [adLo, adHi] = adRange(mine.reduce((x, r) => x + r.vhAll, 0));
  const maxVh = Math.max(1, ...per.map((r) => r.vhAll));

  // Tage seit dem 1.10.
  const today = isoDayFmt.format(new Date(now));
  const perDay = new Map<string, Agg>();
  for (const r of hours) {
    const d = isoDayFmt.format(new Date(r.h));
    const a = perDay.get(d) ?? { s: 0, so: 0, vh: 0, vhOn: 0, mxOn: 0, mx: 0 };
    perDay.set(d, { s: a.s + r.s, so: a.so + r.so, vh: a.vh + r.vh, vhOn: a.vhOn + r.vhOn, mxOn: Math.max(a.mxOn, r.mxOn), mx: Math.max(a.mx, r.mx) });
  }
  const fillDay = new Map<string, { s: number; so: number; vh: number }>();
  for (const f of fills) {
    const d = isoDayFmt.format(new Date(f.h));
    const a = fillDay.get(d) ?? { s: 0, so: 0, vh: 0 };
    fillDay.set(d, { s: a.s + f.s, so: a.so + f.so, vh: a.vh + f.vhEst });
  }
  const chartDays: TwDay[] = dayRange("2026-10-01", today).map((d) => {
    const a = perDay.get(d);
    const f = fillDay.get(d) ?? { s: 0, so: 0, vh: 0 };
    // Ø über gemessene und geschätzte Stunden auf dem Server (bei „Alles“: über die ganze gemessene Stream-Zeit)
    const so = all ? (a?.s ?? 0) : (a?.so ?? 0) + (f.vh > 0 ? f.so : 0);
    const vh = all ? (a?.vh ?? 0) : (a?.vhOn ?? 0) + f.vh;
    return { day: d, on: (a?.so ?? 0) / 3600, off: a ? (a.s - a.so) / 3600 : 0, fillOn: f.so / 3600, fillOff: (f.s - f.so) / 3600, avg: so > 0 ? vh / (so / 3600) : null, est: f.vh > 0 };
  });
  // Gewählter Tag (?tag=, Klick im Diagramm)
  const tag = typeof sp.tag === "string" && chartDays.some((d) => d.day === sp.tag && d.on + d.off + d.fillOn + d.fillOff > 0) ? sp.tag : null;
  const dayHref = (d: string) => `/twitch?${player ? `spieler=${P}&` : ""}${caQ ? `${caQ}&` : ""}tag=${d}#tw-tag`;
  const inDay = (ms: number) => isoDayFmt.format(new Date(ms)) === tag;
  // Stunden des gewählten Tages (Berlin): erst den Tag herausfiltern, dann je Stunde bündeln
  const hourOf = (ms: number) => Number(weekdayHourFmt.formatToParts(new Date(ms)).find((x) => x.type === "hour")!.value);
  const dayHours: TwDay[] = [];
  if (tag) {
    const near = (h: number) => h >= Date.parse(`${tag}T00:00:00Z`) - 3 * HOUR && h < Date.parse(`${tag}T00:00:00Z`) + 27 * HOUR && inDay(h);
    const hs = Array.from({ length: 24 }, () => [] as TwHour[]);
    for (const r of hours) if (near(r.h)) hs[hourOf(r.h)].push(r);
    const fs = Array.from({ length: 24 }, () => ({ s: 0, so: 0, vh: 0, scan: 0, ends: 0 }));
    for (const f of fills) if (near(f.h)) {
      const x = fs[hourOf(f.h)];
      x.s += f.s;
      x.so += f.so;
      x.vh += f.vhEst;
      x.scan += f.soScan;
      x.ends += f.soEnds;
    }
    for (let i = 0; i < 24; i++) {
      const a = agg(hs[i]);
      const f = fs[i];
      const so = a.so + (f.vh > 0 ? f.so : 0);
      const title = f.so - f.scan - f.ends;
      const why = [f.scan > 0 && "laut VOD-Scan", f.ends > 0 && "weil davor und danach online", title > 0 && "laut Titel"].filter(Boolean).join(", ");
      dayHours.push({ day: `${tag}|${i}`, on: a.so / 3600, off: (a.s - a.so) / 3600, fillOn: f.so / 3600, fillOff: (f.s - f.so) / 3600, avg: so > 0 ? (a.vhOn + f.vh) / (so / 3600) : null, est: f.vh > 0, why });
    }
  }
  const busiest = [...chartDays].sort((a, b) => b.on + b.fillOn - (a.on + a.fillOn))[0];

  // Laufende Streams
  const live = Object.values(state.players)
    .filter((p) => p.live && (!player || p.id === player))
    .sort((a, b) => (b.live!.viewers ?? 0) - (a.live!.viewers ?? 0));
  const names = Object.fromEntries(Object.values(state.players).map((p) => [p.id, p.name]));

  // Chronik: Twitch-Ereignisse aus CraftAttack-Streams
  const inCa = await craftFilter(events, state, now);
  const chronik = [...events]
    .reverse()
    .filter((e) => e.where === "twitch" && (!player || e.player === player) && (all || inCa(e)))
    .slice(0, 30);

  const shownStreams = streams.map(streamStats);
  const topStreams = [...shownStreams].sort((a, b) => b.vhOn + b.est - (a.vhOn + a.est)).slice(0, 15);
  // Tracker-Lücken des Tages als Stundenbereich (0–24) für das Stundendiagramm
  const dayStartMs = (() => {
    if (!tag) return 0;
    const t = Date.parse(`${tag}T00:00:00Z`) - 2 * HOUR;
    return hourOf(t) === 0 ? t : t + HOUR;
  })();
  const clock = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
  const dayGaps = tag
    ? data.gaps
        .filter(([a, b]) => b > dayStartMs && a < dayStartMs + 24 * HOUR)
        .map(([a, b]) => ({ a: Math.max(0, (a - dayStartMs) / HOUR), b: Math.min(24, (b - dayStartMs) / HOUR), label: `Tracker aus ${clock.format(new Date(a))}–${clock.format(new Date(b))}` }))
    : [];
  // Streams des gewählten Tages (Beginn oder Ende an diesem Tag), alle Streamer bzw. der gewählte
  const dayStreams = tag ? shownStreams.filter((s) => inDay(s.start) || inDay(s.end)).sort((a, b) => a.start - b.start) : [];

  return { all, extras, tabs, tab, caQ, sp, offOnly, player, pname, pick, streamers, streams, total, fillTotal, state, sumSubs, sumEur, sumUnknown, adLo, adHi, me, per, rank, live, names, busiest, chartDays, dayHref, tag, P, dayHours, dayGaps, dayStreams, inDay, maxVh, shownStreams, topStreams, chronik, hours, fills, now };
}
type TwitchView = Awaited<ReturnType<typeof loadTwitch>>;

async function Twitch(props: PageProps<"/twitch">) {
  const v = await loadTwitch(props);
  const { hours, fills, player, now, per, tab } = v;
  return (
    <div className="tw-page">
      <Kopf v={v} />

      <Kennzahlen v={v} />

      {tab === "uebersicht" && (
        <>
          <GeradeLive v={v} />
          <StundenJeTag v={v} />
          <GewaehlterTag v={v} />
          <Section id="tw-rhythmus" title="Wann gestreamt wird" tone="paper" fold={{ id: "tw.rhythmus", closed: true }}>
            <p className="yt-lead">Stream-Stunden{v.all ? "" : " auf dem Server"} nach Wochentag und Uhrzeit. Je dunkler, desto mehr.</p>
            <WeekHeatmap
              points={[...hours, ...fills].map((r) => [r.h, (v.all ? r.s : r.so) / 3600])}
              label={`Stream-Stunden${v.all ? "" : " auf dem Server"} nach Wochentag und Uhrzeit`}
              unit={(v) => `${dec(v)} Stream-Stunden`}
              min={0.01}
              note={(when, value) => `Am meisten: ${when} (${value}${v.all ? "" : " auf dem Server"}). Deutsche Zeit, alle Wochen zusammen.`}
            />
          </Section>
          <MehrZuTwitch v={v} />
        </>
      )}

      {tab === "streamer" && (
        <>
          <StreamerTabelle v={v} />
          <Suspense fallback={null}>
            <Rekorde
              peakOne={[...per].sort((a, b) => b.peak - a.peak)[0] ?? null}
              alle={
                v.extras && {
                  peakLive: v.extras.peakLive,
                  peakViewers: v.extras.peakViewers,
                  mostSubs: [...per].sort((a, b) => b.subs - a.subs)[0] ?? null,
                  topEarner: [...per].sort((a, b) => b.eur - a.eur)[0] ?? null,
                }
              }
            />
          </Suspense>
          <Regal v={v} />
        </>
      )}

      {tab === "streams" && (
        <>
          <StreamListe v={v} />
          <Chronik v={v} />
        </>
      )}

      {tab === "verlauf" && (
        <Suspense fallback={null}>
          <Verlaeufe player={player} now={now} />
        </Suspense>
      )}
    </div>
  );
}

const UNKNOWN_SUBS = "Abos unbekannt: Stream vor dem 14.10. (Beginn der Abo-Erfassung), VOD nicht mehr nachlesbar";
const unknownHint = (n: number) => `Mindestens: ${n} ${n === 1 ? "Stream" : "Streams"} vor dem 14.10. ohne Abo-Daten (VOD nicht mehr nachlesbar)`;

/** Streamer mit Kopf, Klick öffnet seine Einzelansicht */
function Wer({ id, v }: { id: string; v: TwitchView }) {
  const p = v.state.players[id];
  return (
    <Link className="yt-who" href={`/twitch?spieler=${encodeURIComponent(id)}${v.caQ ? `&${v.caQ}` : ""}`} scroll={false}>
      <Head id={id} uuid={p?.uuid} name={p?.name ?? id} size={24} decorative /> <span>{p?.name ?? id}</span>
    </Link>
  );
}

/** Zuschauerstunden mit „≈“, wenn mindestens 5 % davon geschätzt sind */
function ZuschauerStd({ measured, est }: { measured: number; est: number }) {
  return (
    <span title={est > 0 ? `davon ${bigNum(est)} geschätzt (Tracker-Lücke, Schnitt des Streamers)` : undefined}>
      {est > 0 && est >= 0.05 * (measured + est) ? "≈ " : ""}
      {bigNum(measured + est)}
    </span>
  );
}

/** Tabelle einzelner Streams */
function StreamTabelle({ list, withPlayer, v }: { list: TwitchView["shownStreams"]; withPlayer: boolean; v: TwitchView }) {
  return (
    <DataTable
      head={[
        !!withPlayer && "Streamer",
        "Beginn",
        { label: "Dauer", num: true },
        { label: "Server", num: true, hint: "Davon auf dem Server" },
        { label: "Zuschauerstd.", num: true },
        { label: "Ø Zuschauer", num: true },
        { label: "Höchstwert", num: true },
        { label: "Subs", num: true },
        { label: "Einnahmen", num: true },
        "VOD",
      ]}
    >
      {list.map((s) => (
        <tr key={`${s.player}-${s.start}`}>
          {withPlayer && <td><Wer id={s.player} v={v} /></td>}
          <td>
            {dayDmTimeFmt.format(new Date(s.start))}
            {s.running && (
              <>
                {" "}
                <span className="tag" data-tone="twitch">
                  live
                </span>
              </>
            )}
          </td>
          <td className="yt-num">{hm(s.streamMin)}</td>
          <td className="yt-num" title={s.estMin > 0 ? `davon ${hm(s.estMin)} aus dem VOD ergänzt (Tracker-Lücke)` : undefined}>
            {s.estMin > 0 ? "≈ " : ""}
            {hm(Math.min(s.streamMin, s.serverMin + s.estMin))}
          </td>
          <td className="yt-num">
            <strong><ZuschauerStd measured={s.vhOn} est={s.est} /></strong>
          </td>
          <td className="yt-num">{num(Math.round(s.avg))}</td>
          <td className="yt-num">{num(s.peak)}</td>
          {(v.all ? s.subsAll === null : s.unknown) ? (
            <>
              <td className="yt-num muted" data-sort="-1" title={UNKNOWN_SUBS}>?</td>
              <td className="yt-num muted" data-sort="-1" title={UNKNOWN_SUBS}>?</td>
            </>
          ) : (
            <>
              <td className="yt-num">{num(v.all ? (s.subsAll ?? 0) : s.subs)}</td>
              <td className="yt-num">{eur(v.all ? (s.eurAll ?? 0) : s.eur)}</td>
            </>
          )}
          <td>
            {s.vod ? (
              <a href={s.vod} target="_blank" rel="noopener noreferrer">
                ansehen
              </a>
            ) : (
              <span className="muted">–</span>
            )}
          </td>
        </tr>
      ))}
    </DataTable>
  );
}

/** Titel und Streamer-Auswahl */
function Kopf({ v }: { v: TwitchView }) {
  const { player, pname, pick, streamers, all, caQ, sp, offOnly } = v;
  return (
    <>
      <PageHead eyebrow="Streams" title={player ? `${pname} auf Twitch` : "Twitch"}>
      <p className="lead">
        {all ? (player ? `Alle Streams von ${pname} seit Staffelbeginn` : "Alle Streams der Teilnehmer seit Staffelbeginn") : player ? `Wie ${pname} CraftAttack 14 streamt` : "Wie die Teilnehmer CraftAttack 14 streamen"}.{" "}
        <Explain label="Was gezählt wird">
          Wer gerade live ist, wann und wie lange gestreamt wird, wie viele zuschauen und was Subs und Bits einbringen. Gezählt wird, solange ein Streamer
          gleichzeitig auf dem Server ist; Streams daneben stehen getrennt. Mit „Alles“ zählt die ganze Stream-Zeit: alle Streams, Zuschauer, Subs und Bits
          (Subs erst ab der genauen Erfassung im Chat), Follower-Zuwachs seit Staffelbeginn.
        </Explain>
      </p>
      <CaFilter path="/twitch" sp={sp} mode={all ? "alle" : "einer"} modes={["einer", "alle"]} />
      {offOnly && (
        <p className="muted">
          {v.state.players[offOnly]?.name ?? offOnly} hat nur neben dem Server gestreamt –{" "}
          <Link href={`/twitch?spieler=${encodeURIComponent(offOnly)}&ca=alle`} scroll={false}>
            unter „Alles“ ansehen
          </Link>
        </p>
      )}
      </PageHead>
      <PickBand>
        <PlayerPickNav players={pick} value={player} base={tabHref("/twitch", TABS, v.tab === "streamer" ? "uebersicht" : v.tab, { ca: caQ ? "alle" : null })} label="Streamer" />
        <PlayerMemory value={player} known={streamers} />
      </PickBand>
    </>
  );
}

/** Kacheln mit den Summen */
function Kennzahlen({ v }: { v: TwitchView }) {
  const { streams, total, fillTotal, player, state, sumSubs, sumEur, sumUnknown, adLo, adHi, me, per, rank, all } = v;
  const hrs = all ? total.s + fillTotal.s : total.so + fillTotal.so;
  const vhs = (all ? total.vh : total.vhOn) + fillTotal.vh;
  return (
    <Section tone="ink" tight>
      <dl className="grid st-figs">
        <Fig href={"#tw-streams"} tone="twitch" label={all ? "Streams" : "CraftAttack-Streams"} hint={all ? "Alle Streams seit Beginn der Abo-Zählung (10.10.)" : "Streams mit mindestens 10 Minuten auf dem Server"}>{num(streams.length)}</Fig>
        <Fig href={boardHref("streamHours")} tone={METRIC_TONE.liveCount} label={all ? "Live" : "Live auf dem Server"} hint={all ? "Ganze Stream-Zeit, auch neben dem Server" : "Stream-Zeit, während der Streamer auf dem Server war"} unit="h">{dec(hrs / 3600, 0)}</Fig>
        <Fig href={boardHref("viewerHours")} tone={METRIC_TONE.viewers} label="Zuschauerstunden" hint={all ? "Zuschauer × Stunden über die ganze Stream-Zeit" : "Zuschauer × Stunden, solange der Streamer auf dem Server war"} unit={bigParts(vhs)[1]}>{`${fillTotal.vh >= 0.05 * vhs ? "≈" : ""}${bigParts(vhs)[0]}`}</Fig>
        <Fig href={player ? "#tw-streams" : "#tw-streamer"} tone={METRIC_TONE.viewers} label="Ø Zuschauer" hint={all ? "Zuschauerstunden geteilt durch Stream-Stunden" : "Zuschauerstunden geteilt durch Stream-Stunden auf dem Server"}>{num(Math.round(all ? avgAll(total) : avgOn(total)))}</Fig>
        <Fig href={player ? "#tw-streams" : "#tw-rekorde"} tone={METRIC_TONE.viewers} label={player ? "Höchstwert" : "Höchstwert gleichzeitig"} hint={all ? (player ? "Höchste Zuschauerzahl in allen Streams" : "Zuschauer aller Streamer zusammen, Höchstwert je Minute") : player ? "Höchste Zuschauerzahl, während er auf dem Server war" : "Zuschauer aller Streamer auf dem Server zusammen, Höchstwert"}>{num(player ? (all ? total.mx : total.mxOn) : all ? (v.extras?.peakViewers?.value ?? 0) : (state.records.peakViewers?.value ?? 0))}</Fig>
        <Fig href={boardHref("twitchSubs")} tone={METRIC_TONE.twitchSubs} label="Subs" hint={`${all ? "Abos in allen Streams (genaue Erfassung)" : "Abos, während der Streamer auf dem Server war"}${sumUnknown ? `. ${unknownHint(sumUnknown)}` : ""}`}>{`${sumUnknown ? "≥ " : ""}${num(sumSubs)}`}</Fig>
        <Fig href={boardHref("twitchEarnings")} tone={METRIC_TONE.twitchEarnings} label="Einnahmen (geschätzt)" hint={all ? "Geschätzt aus Abos und Bits in allen Streams, ohne Werbung" : "Geschätzt aus Abos und Bits auf dem Server, ohne Werbung"} note={`+ Werbung ≈ ${eurRange(adLo, adHi)}`} noteHint="Werbung grob geschätzt aus den Zuschauerstunden: 3 Min. je Stunde, 50–75 % sehen sie, 1,50–4 € je 1.000 Spots (So funktioniert's → Werbung)">{`${sumUnknown ? "≥ " : ""}${eur(sumEur)}`}</Fig>
        {player && me ? (
          <Fig href={boardHref("viewerHours")} tone="white" label="Platz" hint={all ? "Platz nach Zuschauerstunden" : "Platz nach Zuschauerstunden auf dem Server"} unit={`von ${per.length}`}>{num(rank)}</Fig>
        ) : (
          <Fig href={boardHref("followers")} tone={METRIC_TONE.followers} label={all ? "Neue Follower" : "Follower auf dem Server"} hint={all ? "Follower-Zuwachs seit Staffelbeginn (erste bis letzte Messung)" : "Follower-Zuwachs, während die Streamer auf dem Server waren"}>{num(per.reduce((x, r) => x + r.followers, 0))}</Fig>
        )}
      </dl>
      <div style={{ marginTop: 20 }}>
        <PageTabs path="/twitch" tabs={v.tabs} value={v.tab} keep={{ spieler: player, ca: v.caQ ? "alle" : null, tag: v.tag }} />
      </div>
    </Section>
  );
}

/** Laufende Streams */
function GeradeLive({ v }: { v: TwitchView }) {
  const { live, player, pname, names } = v;
  return (
    <Section labelledBy="tw-live" tone="paper">
      <div className="section-head">
        <h2 className="t-2" id="tw-live">
          Gerade live
        </h2>
        {live.length > 1 && <p className="muted">Nach Zuschauern sortiert</p>}
      </div>
      {live.length === 0 ? (
        <p className="st-online__empty">{player ? `${pname} streamt gerade nicht.` : "Gerade streamt niemand."}</p>
      ) : (
        <LiveStreams live={live} names={names} />
      )}
    </Section>
  );
}

/** Diagramm Stream-Stunden je Tag */
function StundenJeTag({ v }: { v: TwitchView }) {
  const { player, pname, total, fillTotal, busiest, chartDays, dayHref, tag } = v;
  return (
    <Section id="tw-tage" title="Stream-Stunden je Tag" tone="paper">
      <p className="yt-lead">
        <strong>{dec((total.s + fillTotal.s) / 3600, 0)} h</strong> live, davon <strong>{dec((total.so + fillTotal.so) / 3600, 0)} h</strong> (
        {total.s + fillTotal.s > 0 ? Math.round(((total.so + fillTotal.so) / (total.s + fillTotal.s)) * 100) : 0} %) auf dem Server{" "}
        <Explain label="Details zu den Stunden">
          {player ? `${pname} war` : "Die Streamer waren"} insgesamt {dec((total.s + fillTotal.s) / 3600, 0)} h live.
          {busiest && busiest.on + busiest.fillOn > 0 ? ` Am meisten am ${long(busiest.day)} mit ${dec(busiest.on + busiest.fillOn, 0)} h auf dem Server.` : ""}
          {fillTotal.s > 0 &&
            ` ${dec(fillTotal.s / 3600, 0)} h davon fallen in Zeiten, in denen der Tracker keine Twitch-Daten aufgezeichnet hat; sie stammen aus den Twitch-VODs. Ob auf dem Server, sagt dort der Titel, wenn auch die Server-Daten fehlen (am Offday 26.10. war niemand online).`}{" "}
          Balken antippen für Einzelwerte.
          {fillTotal.vh > 0 &&
            ` Zuschauer in Tracker-Lücken sind geschätzt: Dort fehlen Zuschauerzahlen, also gilt der Ø des Streamers auf dem Server an diesem Tag (ohne Messwert an dem Tag: über die ganze Staffel). Das sind ${bigNum(fillTotal.vh)} der ${bigNum(total.vhOn + fillTotal.vh)} Zuschauerstunden; Werte mit nennenswertem Anteil stehen mit „≈“.`}
        </Explain>
      </p>
      <StreamDays data={chartDays} href={dayHref} active={tag} />
    </Section>
  );
}

/** Einzelner Tag (?tag=) nach Stunden */
function GewaehlterTag({ v }: { v: TwitchView }) {
  const { tag, player, pname, P, dayHours, dayGaps, dayStreams, inDay } = v;
  return (
    tag && (
      <Section labelledBy="tw-tag-h" anchor="tw-tag" tone="paper" className="tw-day">
        <div className="section-head">
          <h2 className="t-2" id="tw-tag-h">
            {long(tag)}
            {player ? ` · ${pname}` : ""}
          </h2>
          <div className="tw-day__links">
            <Link className="btn btn--small" data-tone="white" href={`/zeitstrahl?tag=${tag}${player ? `&spieler=${P}` : ""}`}>
              Zeitstrahl des Tages
            </Link>
            <Link className="btn btn--small" data-tone="white" href={`/twitch${[player && `spieler=${P}`, v.caQ].filter(Boolean).join("&").replace(/^(?=.)/, "?")}#tw-tage`} scroll={false}>
              Schließen
            </Link>
          </div>
        </div>
        <p className="yt-lead">Stream-Stunden je Stunde (deutsche Zeit)</p>
        <HourChart data={dayHours} gaps={dayGaps} />
        {dayStreams.some((x) => !inDay(x.start)) && (
          <p className="tw-est">
            Balken nach Mitternacht gehören zum Stream vom Vortag (Beginn {dayStreams.filter((x) => !inDay(x.start)).map((x) => dayDmTimeFmt.format(new Date(x.start))).join(", ")}).
          </p>
        )}
        {dayStreams.length > 0 ? (
          <div style={{ marginTop: 24 }}><StreamTabelle list={dayStreams} withPlayer={!player} v={v} /></div>
        ) : (
          <p className="muted" style={{ marginTop: 16 }}>
            {v.all ? "Kein Stream an diesem Tag." : "Kein CraftAttack-Stream mit mindestens 10 Minuten auf dem Server an diesem Tag."}
          </p>
        )}
      </Section>
    )
  );
}

/** Alle Streamer nach Zuschauerstunden */
function StreamerTabelle({ v }: { v: TwitchView }) {
  const { player, per, maxVh, all } = v;
  return (
    !player && (
      <Section id="tw-streamer" title="Streamer" tone="paper">
        <p className="yt-lead">
          Nach Zuschauerstunden{" "}
          <Explain label="Spalten">
            {all ? "Alle Teilnehmer, die seit Staffelbeginn gestreamt haben; Stunden und Zuschauer über die ganze Stream-Zeit." : "Alle Teilnehmer, die auf dem Server gestreamt haben."} „Server“ = Anteil ihrer
            Stream-Zeit auf dem Server. Name anklicken für die Einzelansicht.
          </Explain>
        </p>
        <DataTable
          first={15}
          label="Streamer"
          head={[
            { label: "#", num: true },
            "Streamer",
            { label: "Streams", num: true },
            { label: "Stunden", num: true, hint: all ? "Stunden live" : "Stunden live auf dem Server" },
            { label: "Server", num: true, hint: "Anteil der Stream-Zeit auf dem Server" },
            { label: "Zuschauerstd.", num: true },
            "",
            { label: "Ø Zuschauer", num: true },
            { label: "Höchstwert", num: true, hint: all ? "Höchste Zuschauerzahl" : "Höchste Zuschauerzahl auf dem Server" },
            { label: "Subs", num: true },
            { label: "Einnahmen", num: true, hint: all ? "Geschätzt aus Abos und Bits in allen Streams" : "Geschätzt aus Abos und Bits auf dem Server" },
            { label: "Follower", num: true, hint: all ? "Follower-Zuwachs seit Staffelbeginn" : "Follower-Zuwachs auf dem Server" },
            { label: "Gesamt", num: true, hint: "Twitch-Follower insgesamt (letzte Messung)" },
            { label: "Werbung", num: true, hint: "Grob geschätzte Spanne aus den Zuschauerstunden (siehe So funktioniert's)" },
          ]}
        >
          {per.map((r, i) => (
            <tr key={r.id}>
              <td className="yt-num">{i + 1}</td>
              <td><Wer id={r.id} v={v} /></td>
              <td className="yt-num">{num(r.streams)}</td>
              <td className="yt-num">{dec((all ? r.sAll : r.soAll) / 3600, 0)}</td>
              <td className="yt-num">{r.sAll > 0 ? `${Math.round((r.soAll / r.sAll) * 100)} %` : "–"}</td>
              <td className="yt-num">
                <strong><ZuschauerStd measured={all ? r.vh : r.vhOn} est={r.est} /></strong>
              </td>
              <td className="yt-barcell">
                <Bar v={r.vhAll} max={maxVh} />
              </td>
              <td className="yt-num">{num(Math.round(r.avg))}</td>
              <td className="yt-num">{num(r.peak)}</td>
              <td className="yt-num" data-sort={r.subs} title={r.unknown ? unknownHint(r.unknown) : undefined}>
                {r.unknown ? "≥ " : ""}
                {num(r.subs)}
              </td>
              <td className="yt-num" data-sort={Math.round(r.eur)} title={r.unknown ? unknownHint(r.unknown) : undefined}>
                {r.unknown ? "≥ " : ""}
                {eur(r.eur)}
              </td>
              <td className="yt-num">{num(r.followers)}</td>
              <td className="yt-num">{r.total !== null ? num(r.total) : "–"}</td>
              <td className="yt-num" data-sort={Math.round(adRange(r.vhAll)[1])}>{eurRange(...adRange(r.vhAll))}</td>
            </tr>
          ))}
        </DataTable>
      </Section>
    )
  );
}

/** Streams des Gewählten bzw. die größten */
function StreamListe({ v }: { v: TwitchView }) {
  const { player, shownStreams, topStreams, all } = v;
  return (
    <Section id="tw-streams" title={player ? "Streams" : "Größte Streams"} tone="paper">
      <p className="yt-lead">
        {all ? (player ? "Neueste zuerst, alle Streams." : "Die 15 mit den meisten Zuschauerstunden.") : player ? "Neueste zuerst, Zahlen nur für die Zeit auf dem Server." : "Die 15 mit den meisten Zuschauerstunden auf dem Server."}
      </p>
      <ShowMore height={720} label="Streams">
        <StreamTabelle list={player ? [...shownStreams].reverse() : topStreams} withPlayer={!player} v={v} />
      </ShowMore>
    </Section>
  );
}

/** Twitch-Streamer-Regal: wer wen auf seiner Kanal-Startseite empfiehlt */
async function Regal({ v }: { v: TwitchView }) {
  const { state } = v;
  const shelf = await getShelf(state);
  if (!shelf.at || shelf.recommendedBy.size === 0) return null;
  const rows = [...shelf.recommendedBy]
    .map(([id, by]) => {
      const recs = shelf.recommends.get(id) ?? [];
      return { id, by, mutual: by.filter((x) => recs.includes(x)).length, recs: recs.length };
    })
    .sort((a, b) => b.by.length - a.by.length || b.mutual - a.mutual);
  const pairs = [...shelf.recommends].reduce((n, [a, l]) => n + l.filter((b) => a < b && (shelf.recommends.get(b) ?? []).includes(a)).length, 0);
  return (
    <Section id="tw-regal" title="Twitch-Regal" tone="paper" fold={{ id: "tw.regal", closed: true }}>
      <p className="yt-lead">
        Wen Streamer auf ihrer Twitch-Startseite empfehlen{" "}
        <Explain>
          Das „Streamer-Regal“ pflegt jeder Streamer selbst. Gezählt werden nur Empfehlungen unter Teilnehmern; {num(shelf.withShelf.size)} von ihnen haben ein Regal. Stand {dateTime(new Date(shelf.at).toISOString())}.
        </Explain>
      </p>
      <dl className="grid st-figs st-figs--3">
        <Fig href="/verbindungen" label="Mit Regal" tone="twitch">{num(shelf.withShelf.size)}</Fig>
        <Fig href="/verbindungen" label="Empfehlungen" tone="amethyst">{num([...shelf.recommends.values()].reduce((n, l) => n + l.length, 0))}</Fig>
        <Fig href="/verbindungen" label="Gegenseitig" tone="gold">{num(pairs)}</Fig>
      </dl>
      <ShowMore height={520} label="Empfohlene">
        <DataTable
          head={[
            "Streamer",
            "Empfohlen von",
            { label: "Anzahl", num: true },
            { label: "Gegenseitig", num: true, hint: "Davon empfiehlt der Streamer selbst zurück" },
          ]}
        >
          {rows.map((r) => (
            <tr key={r.id}>
              <td><Wer id={r.id} v={v} /></td>
              <td className="muted">{r.by.map((x) => v.names[x] ?? x).join(", ")}</td>
              <td className="yt-num">{num(r.by.length)}</td>
              <td className="yt-num">{num(r.mutual)}</td>
            </tr>
          ))}
        </DataTable>
      </ShowMore>
    </Section>
  );
}

/** Letzte Twitch-Ereignisse */
async function Chronik({ v }: { v: TwitchView }) {
  const { player, P, chronik } = v;
  return (
    <Section labelledBy="tw-chronik" tone="paper">
      <Fold
        id="tw.chronik"
        titleId="tw-chronik"
        title="Stream-Chronik"
        startClosed
        aside={
          <Link className="btn btn--small" data-tone="white" href={`/ereignisse?g=twitch${player ? `&spieler=${P}` : ""}`}>
            Alle
          </Link>
        }
      >
        <EventFeed events={chronik} isShown={await getFeedFilter()} empty="Noch keine Twitch-Ereignisse aus CraftAttack-Streams." />
      </Fold>
    </Section>
  );
}

/** Links auf verwandte Seiten */
function MehrZuTwitch({ v }: { v: TwitchView }) {
  const { player, P, pname } = v;
  return (
    <Section id="tw-mehr" title="Mehr zu Twitch" tone="paper">
      <ul className="tw-more">
        <li>
          <Link className="box" data-tone="white" href={player ? `/zuschauer?ansicht=streamer&spieler=${P}` : "/zuschauer"}>
            <b>Zuschauer</b>
            <small>{player ? `Woher die Zuschauer von ${pname} kommen und wohin sie gehen` : "Woher Zuschauer kommen und wohin sie wechseln"}</small>
          </Link>
        </li>
        <li>
          <Link className="box" data-tone="white" href="/raids">
            <b>Raids</b>
            <small>Wer wen raidet und wie viele mitkommen</small>
          </Link>
        </li>
        <li>
          <Link className="box" data-tone="white" href={graphHref(["viewers", "twitchSubs"], player ? [player] : [])}>
            <b>Graph</b>
            <small>Zuschauer und Subs frei vergleichen</small>
          </Link>
        </li>
        {player ? (
          <li>
            <Link className="box" data-tone="white" href={`/spieler/${P}`}>
              <b>Profil von {pname}</b>
              <small>Server, Twitch, YouTube und Verbindungen auf einer Seite</small>
            </Link>
          </li>
        ) : (
          <li>
            <Link className="box" data-tone="white" href="/youtube">
              <b>YouTube</b>
              <small>Was die Teilnehmer zu CraftAttack hochladen</small>
            </Link>
          </li>
        )}
      </ul>
    </Section>
  );
}

/** Verläufe über die ganze Laufzeit (früher auf /statistik); mit Spieler: seine Subs, Einnahmen und Follower */
async function Verlaeufe({ player, now }: { player: string | null; now: number }) {
  const players = player ? [player] : [];
  const series = (metric: "twitchSubs" | "twitchEarnings" | "followers") => getSeries({ metric, players, from: null, to: now, bucketMinutes: null, mode: "wert" });
  const [hist, subs, earn, foll] = await Promise.all([player ? null : getHistoryAll(), series("twitchSubs"), series("twitchEarnings"), player ? series("followers") : null]);
  const h = hist?.points ?? [];
  return (
    <Section id="tw-verlauf" title="Verlauf" tone="paper">
      <div className="grid charts__grid" style={{ "--min": "320px", marginTop: 16 } as React.CSSProperties}>
        {!player && (
          <>
            <Chart label="Streams live" href={graphHref("liveCount")} tone={METRIC_TONE.liveCount} points={h.map((p) => ({ at: p.at, v: p.liveCount }))} />
            <Chart label="Zuschauer gesamt" href={graphHref("viewers")} tone={METRIC_TONE.viewers} points={h.map((p) => ({ at: p.at, v: p.viewers }))} />
          </>
        )}
        <Chart label="Twitch Subs" href={graphHref("twitchSubs", players)} tone={METRIC_TONE.twitchSubs} points={subs.series[0]?.points ?? []} step sub="auf dem Server" tracked={false} />
        <Chart label="Twitch-Einnahmen" href={graphHref("twitchEarnings", players)} tone={METRIC_TONE.twitchEarnings} points={earn.series[0]?.points ?? []} kind="eur" step sub="geschätzt, auf dem Server" tracked={false} />
        {foll && <Chart label="Follower" href={graphHref("followers", players)} tone={METRIC_TONE.followers} points={foll.series[0]?.points ?? []} step sub="Zuwachs auf dem Server" />}
      </div>
    </Section>
  );
}

/** Twitch-Rekorde (früher auf /statistik) */
type Rec = { value: number; at: number } | null;
/** `alle`: Werte über die ganze Stream-Zeit (Auswahl „Alles“) statt nur auf dem Server */
async function Rekorde({ peakOne, alle }: { peakOne: { id: string; peak: number } | null; alle: { peakLive: Rec; peakViewers: Rec; mostSubs: { id: string; subs: number } | null; topEarner: { id: string; eur: number } | null } | null }) {
  const [{ state }, subscriptionBoard, minuteRecord, earningsTotals] = await Promise.all([loadTracker(), getTwitchSubscriptionBoard(), getTwitchSubscriptionMinuteRecord(), getEarningsTotals()]);
  const iso = (r: Rec) => (r ? new Date(r.at).toISOString() : undefined);
  const peakLive = alle ? (alle.peakLive && { value: alle.peakLive.value, at: iso(alle.peakLive) }) : state.records.peakLive;
  const peakViewers = alle ? (alle.peakViewers && { value: alle.peakViewers.value, at: iso(alle.peakViewers) }) : state.records.peakViewers;
  const mostSubs = alle ? (alle.mostSubs && { id: alle.mostSubs.id, value: alle.mostSubs.subs, name: state.players[alle.mostSubs.id]?.name ?? alle.mostSubs.id, uuid: state.players[alle.mostSubs.id]?.uuid }) : (subscriptionBoard[0] ?? null);
  const topEarner = alle ? (alle.topEarner && ([alle.topEarner.id, alle.topEarner.eur] as const)) : [...earningsTotals].sort((a, b) => b[1] - a[1])[0];
  const topEarnerPlayer = topEarner ? state.players[topEarner[0]] : undefined;
  return (
    <Section labelledBy="tw-rekorde" tone="ink" tight>
      <h2 className="t-2" id="tw-rekorde" style={{ marginBottom: 16 }}>
        Rekorde
      </h2>
      <dl className="grid records-grid">
        <Record label="Gleichzeitig live" tone={METRIC_TONE.liveCount} value={peakLive ? num(peakLive.value) : "–"} when={peakLive?.at} />
        <Record label="Zuschauer gesamt" tone={METRIC_TONE.viewers} value={peakViewers ? num(peakViewers.value) : "–"} when={peakViewers?.at} />
        <Record
          label="Meiste Zuschauer (ein Streamer)"
          tone={METRIC_TONE.viewers}
          value={peakOne ? num(peakOne.peak) : "–"}
          who={peakOne ? { id: peakOne.id, name: state.players[peakOne.id]?.name ?? peakOne.id } : null}
          uuid={peakOne ? state.players[peakOne.id]?.uuid : undefined}
        />
        <Record label="Meiste Twitch Subs" tone={METRIC_TONE.twitchSubs} value={mostSubs ? num(mostSubs.value) : "–"} who={mostSubs ? { id: mostSubs.id, name: mostSubs.name } : null} uuid={mostSubs?.uuid} />
        <Record
          label="Höchste Twitch-Einnahmen (geschätzt)"
          tone={METRIC_TONE.twitchEarnings}
          value={topEarner ? eur(topEarner[1]) : "–"}
          who={topEarner ? { id: topEarner[0], name: topEarnerPlayer?.name ?? topEarner[0] } : null}
          uuid={topEarnerPlayer?.uuid}
        />
        <Record
          label="Meiste Subs in einer Minute"
          tone={METRIC_TONE.twitchSubs}
          value={minuteRecord ? num(minuteRecord.value) : "–"}
          who={minuteRecord ? { id: minuteRecord.id, name: minuteRecord.name } : null}
          uuid={minuteRecord?.uuid}
          when={minuteRecord?.at}
        />
      </dl>
    </Section>
  );
}

/** Öffnet sofort mit Überschrift und Platzhaltern; die Daten werden nachgestreamt. */
export default function Page(props: PageProps<"/twitch">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Streams" title="Twitch" />}>
      <Twitch {...props} />
    </Suspense>
  );
}
