import { dayRange } from "@/lib/dayRange";
import { WEEKDAYS, isoDayFmt, weekdayHourFmt, utcDmFmt, utcDayFmt, dayDmTimeFmt } from "@/lib/dateFormats";
import Link from "next/link";
import { boardHref } from "@/lib/leaderboards";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { FigValue } from "@/components/FigValue";
import { Head } from "@/components/Head";
import { ShowMore } from "@/components/ShowMore";
import { PlayerMemory } from "@/components/PlayerMemory";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { EventFeed } from "@/components/EventFeed";
import { LiveStreams } from "@/components/LiveStreams";
import { Chart, Record } from "@/components/StatCards";
import { craftFilter, loadTracker } from "@/lib/data";
import { getHistoryAll, getSeries, getTwitchSubscriptionBoard, getTwitchSubscriptionMinuteRecord } from "@/lib/store";
import { getEarningsTotals, getSubsTotals } from "@/lib/earnings";
import { getFeedFilter } from "@/lib/feedThresholds";
import { getTwitchPage, type TwHour } from "@/lib/twitchPage";
import { eur, num, dec } from "@/lib/format";
import { METRIC_TONE } from "@/lib/statTone";
import { graphHref } from "@/lib/graphQuery";
import "../youtube/youtube.css";
import "./twitch.css";

export const metadata: Metadata = {
  title: "Twitch",
  description: "CraftAttack 14 auf Twitch: wer gerade streamt, Stream-Stunden, Zuschauer, Subs und Einnahmen – gesamt oder je Spieler.",
};

const HOUR = 3600_000;
const DEATH_DAY = "2026-11-01";
const SEASON_DAY = "2026-10-10";
const short = (d: string) => utcDmFmt.format(new Date(`${d}T12:00:00Z`));
const long = (d: string) => utcDayFmt.format(new Date(`${d}T12:00:00Z`));
const compact = (n: number) => (n >= 1e6 ? `${dec(n / 1e6)} Mio.` : n >= 10_000 ? `${dec(n / 1000, 0)} Tsd.` : num(Math.round(n)));
const fig = (n: number): [string, string | undefined] => (n >= 1e6 ? [dec(n / 1e6), "Mio."] : n >= 10_000 ? [dec(n / 1000, 0), "Tsd."] : [num(Math.round(n)), undefined]);
const hm = (min: number) => `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")} h`;

function slot(ms: number) {
  const p = weekdayHourFmt.formatToParts(new Date(ms));
  const wd = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.find((x) => x.type === "weekday")!.value);
  return { wd, hour: Number(p.find((x) => x.type === "hour")!.value) };
}

/** Summen über Stunden-Zeilen */
interface Agg {
  s: number;
  so: number;
  vh: number;
  vhOn: number;
  mxOn: number;
}
const agg = (rows: TwHour[]): Agg =>
  rows.reduce((a, r) => ({ s: a.s + r.s, so: a.so + r.so, vh: a.vh + r.vh, vhOn: a.vhOn + r.vhOn, mxOn: Math.max(a.mxOn, r.mxOn) }), { s: 0, so: 0, vh: 0, vhOn: 0, mxOn: 0 });
/** Ø Zuschauer bei Streamern auf dem Server je Stream-Stunde */
const avgOn = (a: Agg) => (a.so > 0 ? a.vhOn / (a.so / 3600) : 0);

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

/** Stream-Stunden je Tag (auf dem Server / daneben) und Ø Zuschauer als Linie; Staffelstart und Todestag markiert */
function DayChart({ data, href, active }: { data: TwDay[]; href: (day: string) => string; active: string | null }) {
  const W = 1000, H = 300, top = 16, bottom = 28;
  const ch = H - top - bottom;
  const bw = W / Math.max(1, data.length);
  const maxBar = Math.max(1, ...data.map((d) => d.on + d.off + d.fillOn + d.fillOff));
  const hasFill = data.some((d) => d.fillOn + d.fillOff > 0);
  const maxAvg = Math.max(1, ...data.map((d) => d.avg ?? 0));
  const y = (v: number, max: number) => top + ch - (v / (max * 1.05)) * ch;
  // Tage ohne Stream unterbrechen die Linie (sonst eine Gerade über Wochen ohne Daten)
  const line = data
    .map((d, i) => (d.avg === null ? "" : `${i && data[i - 1].avg !== null ? "L" : "M"}${(i * bw + bw / 2).toFixed(1)},${y(d.avg, maxAvg).toFixed(1)}`))
    .join("");
  const marks = [
    [data.findIndex((d) => d.day === SEASON_DAY), "Start 10.10."],
    [data.findIndex((d) => d.day === DEATH_DAY), "Todestag 1.11."],
  ] as const;
  return (
    <figure className="yt-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Stream-Stunden je Tag, auf dem Server und daneben, mit Ø Zuschauern">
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
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} className="yt-chart__grid" x1={0} x2={W} y1={y(maxBar * f, maxBar)} y2={y(maxBar * f, maxBar)} />
        ))}
        {data.map((d, i) => {
          const x = i * bw + bw * 0.15;
          const w = bw * 0.7;
          // Stapel: auf dem Server (gemessen, dann aus VODs), daneben (gemessen, dann aus VODs)
          const segs: [number, string][] = [
            [d.on, "tw-chart__on"],
            [d.fillOn, "tw-chart__fillon"],
            [d.off, "tw-chart__off"],
            [d.fillOff, "tw-chart__filloff"],
          ];
          let acc = 0;
          const fillText = d.fillOn + d.fillOff > 0 ? ` (davon aus VODs ergänzt: ${dec(d.fillOn)} h auf dem Server laut Titel, ${dec(d.fillOff)} h daneben)` : "";
          const live = d.on + d.off + d.fillOn + d.fillOff > 0;
          return (
            <a key={d.day} href={live ? href(d.day) : undefined} className="tw-chart__day" data-active={d.day === active ? "" : undefined}>
              <title>{`${long(d.day)}: ${dec(d.on + d.fillOn)} h auf dem Server, ${dec(d.off + d.fillOff)} h daneben${fillText}${d.avg !== null ? ` · Ø ${d.est ? "≈" : ""}${num(Math.round(d.avg))} Zuschauer${d.est ? " (teils geschätzt)" : ""}` : ""}${live ? " – klicken für den Tag" : ""}`}</title>
              {segs.map(([v, cls]) => {
                if (v <= 0) return null;
                const y0 = y(acc + v, maxBar);
                const y1 = y(acc, maxBar);
                acc += v;
                return <rect key={cls} className={cls} x={x} y={y0} width={w} height={Math.max(0, y1 - y0)} />;
              })}
              <rect x={i * bw} y={top} width={bw} height={ch} className="tw-chart__hit" />
            </a>
          );
        })}
        <path className="tw-chart__avg" d={line} />
        {data.map((d, i) => (d.avg !== null ? <circle key={d.day} className={d.est ? "tw-chart__dot tw-chart__dot--est" : "tw-chart__dot"} cx={i * bw + bw / 2} cy={y(d.avg, maxAvg)} r={3.5} /> : null))}
        {marks.map(([i, t]) =>
          i >= 0 ? (
            <g key={t}>
              <line className="yt-chart__death" x1={i * bw} x2={i * bw} y1={top} y2={top + ch} />
              <text className="yt-chart__label" x={i * bw + 6} y={top + 12}>
                {t}
              </text>
            </g>
          ) : null,
        )}
        {data.map((d, i) =>
          i % 7 === 0 ? (
            <text key={d.day} className="yt-chart__axis" x={i * bw + bw / 2} y={H - 8} textAnchor="middle">
              {short(d.day)}
            </text>
          ) : null,
        )}
        <text className="yt-chart__axis" x={4} y={y(maxBar, maxBar) - 4}>
          {dec(maxBar, 0)} h
        </text>
      </svg>
      <figcaption className="yt-legend">
        <span>
          <i className="tw-chart__on" /> live und auf dem Server
        </span>
        <span>
          <i className="tw-chart__off" /> live, aber nicht auf dem Server
        </span>
        {hasFill && (
          <span>
            <i className="tw-chart__fillon" />
            <i className="tw-chart__filloff" /> aus VODs ergänzt, wo der Tracker nichts aufgezeichnet hat (auf dem Server laut Titel / daneben)
          </span>
        )}
        <span>
          <i className="yt-legend__line tw-legend__avg" /> Ø Zuschauer auf dem Server (eigene Skala, max. {num(Math.round(maxAvg))})
        </span>
        {data.some((d) => d.est) && (
          <span>
            <i className="tw-legend__est" /> Ø teils geschätzt (Zuschauer in Tracker-Lücken aus dem Schnitt)
          </span>
        )}
        <span>Tag anklicken für seine Streams</span>
      </figcaption>
    </figure>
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
          let acc = 0;
          const segs: [number, string][] = [
            [d.on, "tw-chart__on"],
            [d.fillOn, "tw-chart__fillon"],
            [d.off, "tw-chart__off"],
            [d.fillOff, "tw-chart__filloff"],
          ];
          return (
            <g key={i}>
              <title>{`${i}–${i + 1} Uhr: ${dec((d.on + d.fillOn) * 60, 0)} Min. auf dem Server, ${dec((d.off + d.fillOff) * 60, 0)} Min. daneben${d.fillOn + d.fillOff > 0 ? ` (teils aus VODs${d.why ? `; auf dem Server ${d.why}` : ""})` : ""}${d.avg !== null ? ` · Ø ${d.est ? "≈" : ""}${num(Math.round(d.avg))} Zuschauer` : ""}`}</title>
              {segs.map(([v, cls]) => {
                if (v <= 0) return null;
                const y0 = y(acc + v, maxBar);
                const y1 = y(acc, maxBar);
                acc += v;
                return <rect key={cls} className={cls} x={i * bw + bw * 0.12} y={y0} width={bw * 0.76} height={Math.max(0, y1 - y0)} />;
              })}
              <rect x={i * bw} y={top} width={bw} height={ch} className="tw-chart__hit" />
              {i % 3 === 0 && (
                <text className="yt-chart__axis" x={i * bw + bw / 2} y={H - 8} textAnchor="middle">
                  {i}
                </text>
              )}
            </g>
          );
        })}
        {data.map((d, i) => (d.avg !== null ? <circle key={i} className={d.est ? "tw-chart__dot tw-chart__dot--est" : "tw-chart__dot"} cx={i * bw + bw / 2} cy={y(d.avg, maxAvg)} r={4} /> : null))}
      </svg>
      <figcaption className="yt-legend">
        <span>Balken: Stream-Zeit je Stunde (voll = 60 Min. eines Streamers)</span>
        {gaps.length > 0 && (
          <span>
            <i className="tw-chart__gap" /> {gaps.map((g) => g.label).join(", ")}: Stunden schraffiert aus den VODs
          </span>
        )}
        <span>
          <i className="tw-legend__dot" /> Ø Zuschauer auf dem Server (eigene Skala, max. {num(Math.round(maxAvg))})
        </span>
      </figcaption>
    </figure>
  );
}

/** Wochentag × Uhrzeit (Berlin): wann auf dem Server gestreamt wird */
function Heatmap({ rows }: { rows: { h: number; so: number }[] }) {
  const grid = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const r of rows) {
    if (!r.so) continue;
    const { wd, hour } = slot(r.h);
    if (wd >= 0) grid[wd][hour] += r.so / 3600;
  }
  const max = Math.max(0.01, ...grid.flat());
  const best = grid.flatMap((r, wd) => r.map((n, hour) => ({ n, wd, hour }))).sort((a, b) => b.n - a.n)[0];
  return (
    <figure className="yt-heat">
      <div className="yt-heat__grid" role="img" aria-label="Stream-Stunden auf dem Server nach Wochentag und Uhrzeit">
        <span />
        {Array.from({ length: 24 }, (_, i) => (
          <span key={i} className="yt-heat__hour">
            {i % 3 === 0 ? i : ""}
          </span>
        ))}
        {grid.map((row, wd) => (
          <div key={wd} className="yt-heat__row">
            <span className="yt-heat__wd">{WEEKDAYS[wd]}</span>
            {row.map((n, hour) => (
              <span key={hour} className="yt-heat__cell" style={{ "--a": n / max } as React.CSSProperties} title={`${WEEKDAYS[wd]} ${hour}–${hour + 1} Uhr: ${dec(n)} Stream-Stunden`} />
            ))}
          </div>
        ))}
      </div>
      {best && best.n > 0 && (
        <figcaption className="yt-legend">
          Am meisten: {WEEKDAYS[best.wd]} {best.hour}–{best.hour + 1} Uhr ({dec(best.n)} Stream-Stunden auf dem Server). Deutsche Zeit, alle Wochen zusammen.
        </figcaption>
      )}
    </figure>
  );
}

function Bar({ v, max }: { v: number; max: number }) {
  return (
    <span className="yt-bar">
      <i style={{ width: `${max > 0 ? Math.max(0.5, (v / max) * 100) : 0}%` }} />
    </span>
  );
}

/* ---------- Seite ---------- */

/** Alle Zahlen der Seite; die Abschnitte darunter zeigen sie nur an */
async function loadTwitch(props: PageProps<"/twitch">) {
  const sp = await props.searchParams;
  const [{ state, events, now }, data, subsTotals, eurTotals] = await Promise.all([loadTracker(), getTwitchPage(), getSubsTotals(), getEarningsTotals()]);
  const name = (id: string) => state.players[id]?.name ?? id;

  // Stunden je Spieler (sortiert nach Zeit, aus lib/twitchPage.ts)
  const byPlayer = new Map<string, TwHour[]>();
  for (const r of data.hours) if (state.players[r.player]) (byPlayer.get(r.player) ?? byPlayer.set(r.player, []).get(r.player)!).push(r);
  const streamers = [...byPlayer].filter(([, rows]) => rows.some((r) => r.so > 0)).map(([id]) => id);
  const player = typeof sp.spieler === "string" && streamers.includes(sp.spieler) ? sp.spieler : null;
  const pick = streamers.map((id) => ({ id, name: name(id), uuid: state.players[id]?.uuid, alias: state.players[id]?.twitchLogin ?? null })).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const hours = player ? (byPlayer.get(player) ?? []) : data.hours.filter((r) => state.players[r.player]);
  const streams = data.streams.filter((s) => state.players[s.player] && (!player || s.player === player));
  const total = agg(hours);
  const pname = player ? name(player) : "";
  const P = player ? encodeURIComponent(player) : "";
  // Aus VODs ergänzte Stream-Zeit in Tracker-Lücken (lib/twitchPage.ts vodFill), je Spieler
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
    return { ...s, avg: avgOn(a), peak: a.mxOn, vhOn: a.vhOn, est, estMin };
  };

  // Je Streamer (Tabelle) und Platz des gewählten
  const followers = (id: string) => (state.players[id]?.followersAt ? (state.players[id]?.followersOnServer ?? 0) : 0);
  const per = streamers
    .map((id) => {
      const a = agg(byPlayer.get(id)!);
      const st = data.streams.filter((s) => s.player === id);
      // Subs und Einnahmen wie auf Spielerseite und Graph: alles auf dem Server, nicht nur Streams ab 10 Minuten
      const f = fillOf.get(id) ?? { s: 0, so: 0, vh: 0 };
      // Stunden mit Ergänzung aus VODs; Zuschauerstunden in Lücken geschätzt (est), Ø und Höchstwert nur gemessen
      return { id, ...a, avg: avgOn(a), sAll: a.s + f.s, soAll: a.so + f.so, est: f.vh, vhAll: a.vhOn + f.vh, streams: st.length, subs: subsTotals.get(id)?.value ?? 0, eur: eurTotals.get(id) ?? 0, followers: followers(id) };
    })
    .sort((a, b) => b.vhAll - a.vhAll);
  const me = player ? per.find((r) => r.id === player) : undefined;
  const rank = me ? per.indexOf(me) + 1 : 0;
  const mine = player ? (me ? [me] : []) : per;
  const sumSubs = mine.reduce((x, r) => x + r.subs, 0);
  const sumEur = mine.reduce((x, r) => x + r.eur, 0);
  const maxVh = Math.max(1, ...per.map((r) => r.vhAll));

  // Tage seit dem 1.10.
  const today = isoDayFmt.format(new Date(now));
  const perDay = new Map<string, Agg>();
  for (const r of hours) {
    const d = isoDayFmt.format(new Date(r.h));
    const a = perDay.get(d) ?? { s: 0, so: 0, vh: 0, vhOn: 0, mxOn: 0 };
    perDay.set(d, { s: a.s + r.s, so: a.so + r.so, vh: a.vh + r.vh, vhOn: a.vhOn + r.vhOn, mxOn: Math.max(a.mxOn, r.mxOn) });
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
    // Ø über gemessene und geschätzte Stunden auf dem Server
    const so = (a?.so ?? 0) + (f.vh > 0 ? f.so : 0);
    const vh = (a?.vhOn ?? 0) + f.vh;
    return { day: d, on: (a?.so ?? 0) / 3600, off: a ? (a.s - a.so) / 3600 : 0, fillOn: f.so / 3600, fillOff: (f.s - f.so) / 3600, avg: so > 0 ? vh / (so / 3600) : null, est: f.vh > 0 };
  });
  // Gewählter Tag (?tag=, Klick im Diagramm)
  const tag = typeof sp.tag === "string" && chartDays.some((d) => d.day === sp.tag && d.on + d.off + d.fillOn + d.fillOff > 0) ? sp.tag : null;
  const dayHref = (d: string) => `/twitch?${player ? `spieler=${P}&` : ""}tag=${d}#tw-tag`;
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
    .filter((e) => e.where === "twitch" && (!player || e.player === player) && inCa(e))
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

  return { player, pname, pick, streamers, streams, total, fillTotal, state, sumSubs, sumEur, me, per, rank, live, names, busiest, chartDays, dayHref, tag, P, dayHours, dayGaps, dayStreams, inDay, maxVh, shownStreams, topStreams, chronik, hours, fills, now };
}
type TwitchView = Awaited<ReturnType<typeof loadTwitch>>;

async function Twitch(props: PageProps<"/twitch">) {
  const v = await loadTwitch(props);
  const { hours, fills, player, now, per } = v;
  return (
    <div className="tw-page">
      <Kopf v={v} />

      <Kennzahlen v={v} />

      <GeradeLive v={v} />

      <StundenJeTag v={v} />

      <GewaehlterTag v={v} />

      <section className="block" data-tone="paper" aria-labelledby="tw-rhythmus">
        <div className="wrap">
          <h2 className="t-2" id="tw-rhythmus">
            Wann gestreamt wird
          </h2>
          <p className="yt-lead">Stream-Stunden auf dem Server nach Wochentag und Uhrzeit. Je dunkler, desto mehr.</p>
          <Heatmap rows={[...hours, ...fills]} />
        </div>
      </section>

      <StreamerTabelle v={v} />

      <StreamListe v={v} />

      <Suspense fallback={null}>
        <Verlaeufe player={player} now={now} />
      </Suspense>

      {!player && (
        <Suspense fallback={null}>
          <Rekorde peakOn={[...per].sort((a, b) => b.mxOn - a.mxOn)[0] ?? null} />
        </Suspense>
      )}

      <Chronik v={v} />

      <MehrZuTwitch v={v} />
    </div>
  );
}

/** Streamer mit Kopf, Klick öffnet seine Einzelansicht */
function Wer({ id, v }: { id: string; v: TwitchView }) {
  const p = v.state.players[id];
  return (
    <Link className="yt-who" href={`/twitch?spieler=${encodeURIComponent(id)}`} scroll={false}>
      <Head id={id} uuid={p?.uuid} name={p?.name ?? id} size={24} decorative /> <span>{p?.name ?? id}</span>
    </Link>
  );
}

/** Zuschauerstunden mit „≈“, wenn mindestens 5 % davon geschätzt sind */
function ZuschauerStd({ measured, est }: { measured: number; est: number }) {
  return (
    <span title={est > 0 ? `davon ${compact(est)} geschätzt (Tracker-Lücke, Schnitt des Streamers)` : undefined}>
      {est > 0 && est >= 0.05 * (measured + est) ? "≈ " : ""}
      {compact(measured + est)}
    </span>
  );
}

/** Tabelle einzelner Streams */
function StreamTabelle({ list, withPlayer, v }: { list: TwitchView["shownStreams"]; withPlayer: boolean; v: TwitchView }) {
  return (
    <div className="yt-scroll">
      <table className="yt-table">
        <thead>
          <tr>
            {withPlayer && <th>Streamer</th>}
            <th>Beginn</th>
            <th className="yt-num">Dauer</th>
            <th className="yt-num" title="Davon auf dem Server">Server</th>
            <th className="yt-num">Zuschauerstd.</th>
            <th className="yt-num">Ø Zuschauer</th>
            <th className="yt-num">Höchstwert</th>
            <th className="yt-num">Subs</th>
            <th className="yt-num">Einnahmen</th>
            <th>VOD</th>
          </tr>
        </thead>
        <tbody>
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
              <td className="yt-num">{num(s.subs)}</td>
              <td className="yt-num">{eur(s.eur)}</td>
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
        </tbody>
      </table>
    </div>
  );
}

/** Titel und Streamer-Auswahl */
function Kopf({ v }: { v: TwitchView }) {
  const { player, pname, pick, streamers } = v;
  return (
    <section className="block page-head" data-tone="ender">
      <div className="wrap">
        <p className="eyebrow">Streams</p>
        <h1 className="t-1">{player ? `${pname} auf Twitch` : "Twitch"}</h1>
        <p className="lead">
          {player ? `Wie ${pname} CraftAttack 14 streamt` : "Wie die Teilnehmer CraftAttack 14 streamen"}: wer gerade live ist, wann und wie lange gestreamt wird, wie viele
          zuschauen und was Subs und Bits einbringen. Gezählt wird, solange ein Streamer gleichzeitig auf dem Server ist; Streams daneben stehen getrennt.
        </p>
        <div className="yt-pick">
          <PlayerPickNav players={pick} value={player} base="/twitch" label="Streamer" />
        </div>
        <PlayerMemory value={player} known={streamers} />
      </div>
    </section>
  );
}

/** Kacheln mit den Summen */
function Kennzahlen({ v }: { v: TwitchView }) {
  const { streams, total, fillTotal, player, state, sumSubs, sumEur, me, per, rank } = v;
  return (
    <section className="block block--tight" data-tone="ink">
      <div className="wrap">
        <dl className="grid st-figs">
          <Link href={"#tw-streams"} className="box st-fig" data-tone="twitch">
            <dt title="Streams mit mindestens 10 Minuten auf dem Server">CraftAttack-Streams</dt>
            <FigValue>{num(streams.length)}</FigValue>
          </Link>
          <Link href={boardHref("streamHours")} className="box st-fig" data-tone={METRIC_TONE.liveCount}>
            <dt title="Stream-Zeit, während der Streamer auf dem Server war">Live auf dem Server</dt>
            <FigValue unit="h">{dec((total.so + fillTotal.so) / 3600, 0)}</FigValue>
          </Link>
          <Link href={boardHref("viewerHours")} className="box st-fig" data-tone={METRIC_TONE.viewers}>
            <dt title="Zuschauer × Stunden, solange der Streamer auf dem Server war">Zuschauerstunden</dt>
            <FigValue unit={fig(total.vhOn + fillTotal.vh)[1]}>{`${fillTotal.vh >= 0.05 * (total.vhOn + fillTotal.vh) ? "≈" : ""}${fig(total.vhOn + fillTotal.vh)[0]}`}</FigValue>
          </Link>
          <Link href={"#tw-streamer"} className="box st-fig" data-tone={METRIC_TONE.viewers}>
            <dt title="Zuschauerstunden geteilt durch Stream-Stunden auf dem Server">Ø Zuschauer</dt>
            <FigValue>{num(Math.round(avgOn(total)))}</FigValue>
          </Link>
          <Link href={player ? "#tw-streams" : "#tw-rekorde"} className="box st-fig" data-tone={METRIC_TONE.viewers}>
            <dt title={player ? "Höchste Zuschauerzahl, während er auf dem Server war" : "Zuschauer aller Streamer auf dem Server zusammen, Höchstwert"}>
              {player ? "Höchstwert" : "Höchstwert gleichzeitig"}
            </dt>
            <FigValue>{num(player ? total.mxOn : (state.records.peakViewers?.value ?? 0))}</FigValue>
          </Link>
          <Link href={boardHref("twitchSubs")} className="box st-fig" data-tone={METRIC_TONE.twitchSubs}>
            <dt title="Abos, während der Streamer auf dem Server war">Subs</dt>
            <FigValue>{num(sumSubs)}</FigValue>
          </Link>
          <Link href={boardHref("twitchEarnings")} className="box st-fig" data-tone={METRIC_TONE.twitchEarnings}>
            <dt title="Geschätzt aus Abos und Bits auf dem Server, ohne Werbung">Einnahmen (geschätzt)</dt>
            <FigValue>{eur(sumEur)}</FigValue>
          </Link>
          {player && me ? (
            <Link href={boardHref("viewerHours")} className="box st-fig" data-tone="white">
              <dt title="Platz nach Zuschauerstunden auf dem Server">Platz</dt>
              <FigValue unit={`von ${per.length}`}>{num(rank)}</FigValue>
            </Link>
          ) : (
            <Link href={boardHref("followers")} className="box st-fig" data-tone={METRIC_TONE.followers}>
              <dt title="Follower-Zuwachs, während die Streamer auf dem Server waren">Follower auf dem Server</dt>
              <FigValue>{num(per.reduce((x, r) => x + r.followers, 0))}</FigValue>
            </Link>
          )}
        </dl>
      </div>
    </section>
  );
}

/** Laufende Streams */
function GeradeLive({ v }: { v: TwitchView }) {
  const { live, player, pname, names } = v;
  return (
    <section className="block" data-tone="paper" aria-labelledby="tw-live">
      <div className="wrap">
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
      </div>
    </section>
  );
}

/** Diagramm Stream-Stunden je Tag */
function StundenJeTag({ v }: { v: TwitchView }) {
  const { player, pname, total, fillTotal, busiest, chartDays, dayHref, tag } = v;
  return (
    <section className="block" data-tone="paper" aria-labelledby="tw-tage">
      <div className="wrap">
        <h2 className="t-2" id="tw-tage">
          Stream-Stunden je Tag
        </h2>
        <p className="yt-lead">
          {player ? `${pname} war` : "Die Streamer waren"} insgesamt <strong>{dec((total.s + fillTotal.s) / 3600, 0)} h</strong> live, davon{" "}
          <strong>{dec((total.so + fillTotal.so) / 3600, 0)} h</strong> ({total.s + fillTotal.s > 0 ? Math.round(((total.so + fillTotal.so) / (total.s + fillTotal.s)) * 100) : 0} %) auf
          dem Server.
          {busiest && busiest.on + busiest.fillOn > 0 ? ` Am meisten am ${long(busiest.day)} mit ${dec(busiest.on + busiest.fillOn, 0)} h auf dem Server.` : ""}
          {fillTotal.s > 0 &&
            ` ${dec(fillTotal.s / 3600, 0)} h davon fallen in Zeiten, in denen der Tracker keine Twitch-Daten aufgezeichnet hat; sie stammen aus den Twitch-VODs. Ob auf dem Server, sagt dort der Titel, wenn auch die Server-Daten fehlen (am Offday 26.10. war niemand online).`}{" "}
          Balken antippen für Einzelwerte.
        </p>
        <DayChart data={chartDays} href={dayHref} active={tag} />
        {fillTotal.vh > 0 && (
          <p className="tw-est">
            Zuschauer in Tracker-Lücken sind geschätzt: Dort fehlen Zuschauerzahlen, also gilt der Ø des Streamers auf dem Server an diesem Tag (ohne Messwert an dem Tag:
            über die ganze Staffel). Das sind {compact(fillTotal.vh)} der {compact(total.vhOn + fillTotal.vh)} Zuschauerstunden; Werte mit nennenswertem Anteil stehen mit „≈“.
          </p>
        )}
      </div>
    </section>
  );
}

/** Einzelner Tag (?tag=) nach Stunden */
function GewaehlterTag({ v }: { v: TwitchView }) {
  const { tag, player, pname, P, dayHours, dayGaps, dayStreams, inDay } = v;
  return (
    tag && (
      <section className="block tw-day" data-tone="paper" aria-labelledby="tw-tag" id="tw-tag">
        <div className="wrap">
          <div className="section-head">
            <h2 className="t-2" id="tw-tag">
              {long(tag)}
              {player ? ` · ${pname}` : ""}
            </h2>
            <div className="tw-day__links">
              <Link className="btn btn--small" data-tone="white" href={`/zeitstrahl?tag=${tag}${player ? `&spieler=${P}` : ""}`}>
                Zeitstrahl des Tages
              </Link>
              <Link className="btn btn--small" data-tone="white" href={`/twitch${player ? `?spieler=${P}` : ""}#tw-tage`} scroll={false}>
                Schließen
              </Link>
            </div>
          </div>
          <p className="yt-lead">Stream-Stunden je Stunde des Tages (deutsche Zeit) und die Streams, die an diesem Tag liefen.</p>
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
              Kein CraftAttack-Stream mit mindestens 10 Minuten auf dem Server an diesem Tag.
            </p>
          )}
        </div>
      </section>
    )
  );
}

/** Alle Streamer nach Zuschauerstunden */
function StreamerTabelle({ v }: { v: TwitchView }) {
  const { player, per, maxVh } = v;
  return (
    !player && (
      <section className="block" data-tone="paper" aria-labelledby="tw-streamer">
        <div className="wrap">
          <h2 className="t-2" id="tw-streamer">
            Streamer
          </h2>
          <p className="yt-lead">
            Alle Teilnehmer, die auf dem Server gestreamt haben, nach Zuschauerstunden. „Server“ = Anteil ihrer Stream-Zeit auf dem Server. Name anklicken für die
            Einzelansicht.
          </p>
          <ShowMore height={720} label="Streamer">
            <div className="yt-scroll">
              <table className="yt-table">
                <thead>
                  <tr>
                    <th className="yt-num">#</th>
                    <th>Streamer</th>
                    <th className="yt-num">Streams</th>
                    <th className="yt-num" title="Stunden live auf dem Server">Stunden</th>
                    <th className="yt-num" title="Anteil der Stream-Zeit auf dem Server">Server</th>
                    <th className="yt-num">Zuschauerstd.</th>
                    <th aria-hidden="true" />
                    <th className="yt-num">Ø Zuschauer</th>
                    <th className="yt-num">Höchstwert</th>
                    <th className="yt-num">Subs</th>
                    <th className="yt-num" title="Geschätzt aus Abos und Bits auf dem Server">Einnahmen</th>
                    <th className="yt-num" title="Follower-Zuwachs auf dem Server">Follower</th>
                  </tr>
                </thead>
                <tbody>
                  {per.map((r, i) => (
                    <tr key={r.id}>
                      <td className="yt-num">{i + 1}</td>
                      <td><Wer id={r.id} v={v} /></td>
                      <td className="yt-num">{num(r.streams)}</td>
                      <td className="yt-num">{dec(r.soAll / 3600, 0)}</td>
                      <td className="yt-num">{r.sAll > 0 ? `${Math.round((r.soAll / r.sAll) * 100)} %` : "–"}</td>
                      <td className="yt-num">
                        <strong><ZuschauerStd measured={r.vhOn} est={r.est} /></strong>
                      </td>
                      <td className="yt-barcell">
                        <Bar v={r.vhAll} max={maxVh} />
                      </td>
                      <td className="yt-num">{num(Math.round(r.avg))}</td>
                      <td className="yt-num">{num(r.mxOn)}</td>
                      <td className="yt-num">{num(r.subs)}</td>
                      <td className="yt-num">{eur(r.eur)}</td>
                      <td className="yt-num">{num(r.followers)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ShowMore>
        </div>
      </section>
    )
  );
}

/** Streams des Gewählten bzw. die größten */
function StreamListe({ v }: { v: TwitchView }) {
  const { player, pname, shownStreams, topStreams } = v;
  return (
    <section className="block" data-tone="paper" aria-labelledby="tw-streams">
      <div className="wrap">
        <h2 className="t-2" id="tw-streams">
          {player ? "Streams" : "Größte Streams"}
        </h2>
        <p className="yt-lead">
          {player
            ? `Alle CraftAttack-Streams von ${pname}, neueste zuerst. Zahlen gelten für die Zeit auf dem Server.`
            : "Die 15 CraftAttack-Streams mit den meisten Zuschauerstunden auf dem Server."}
        </p>
        <ShowMore height={720} label="Streams">
          <StreamTabelle list={player ? [...shownStreams].reverse() : topStreams} withPlayer={!player} v={v} />
        </ShowMore>
      </div>
    </section>
  );
}

/** Letzte Twitch-Ereignisse */
async function Chronik({ v }: { v: TwitchView }) {
  const { player, P, chronik } = v;
  return (
    <section className="block" data-tone="paper" aria-labelledby="tw-chronik">
      <div className="wrap">
        <div className="section-head">
          <h2 className="t-2" id="tw-chronik">
            Stream-Chronik
          </h2>
          <Link className="btn btn--small" data-tone="white" href={`/ereignisse?g=twitch${player ? `&spieler=${P}` : ""}`}>
            Alle
          </Link>
        </div>
        <EventFeed events={chronik} isShown={await getFeedFilter()} empty="Noch keine Twitch-Ereignisse aus CraftAttack-Streams." />
      </div>
    </section>
  );
}

/** Links auf verwandte Seiten */
function MehrZuTwitch({ v }: { v: TwitchView }) {
  const { player, P, pname } = v;
  return (
    <section className="block" data-tone="paper" aria-labelledby="tw-mehr">
      <div className="wrap">
        <h2 className="t-2" id="tw-mehr">
          Mehr zu Twitch
        </h2>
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
      </div>
    </section>
  );
}

/** Verläufe über die ganze Laufzeit (früher auf /statistik); mit Spieler: seine Subs, Einnahmen und Follower */
async function Verlaeufe({ player, now }: { player: string | null; now: number }) {
  const players = player ? [player] : [];
  const series = (metric: "twitchSubs" | "twitchEarnings" | "followers") => getSeries({ metric, players, from: null, to: now, bucketMinutes: null, mode: "wert" });
  const [hist, subs, earn, foll] = await Promise.all([player ? null : getHistoryAll(), series("twitchSubs"), series("twitchEarnings"), player ? series("followers") : null]);
  const h = hist?.points ?? [];
  return (
    <section className="block" data-tone="paper" aria-labelledby="tw-verlauf">
      <div className="wrap">
        <h2 className="t-2" id="tw-verlauf">
          Verlauf
        </h2>
        <div className="grid charts__grid" style={{ "--min": "320px", marginTop: 16 } as React.CSSProperties}>
          {!player && (
            <>
              <Chart label="Streams live" href={graphHref("liveCount")} tone={METRIC_TONE.liveCount} points={h.map((p) => ({ at: p.at, v: p.liveCount }))} />
              <Chart label="Zuschauer gesamt" href={graphHref("viewers")} tone={METRIC_TONE.viewers} points={h.map((p) => ({ at: p.at, v: p.viewers }))} />
            </>
          )}
          <Chart label="Twitch Subs" href={graphHref("twitchSubs", players)} tone={METRIC_TONE.twitchSubs} points={subs.series[0]?.points ?? []} step sub="auf dem Server" />
          <Chart label="Twitch-Einnahmen" href={graphHref("twitchEarnings", players)} tone={METRIC_TONE.twitchEarnings} points={earn.series[0]?.points ?? []} kind="eur" step sub="geschätzt, auf dem Server" />
          {foll && <Chart label="Follower" href={graphHref("followers", players)} tone={METRIC_TONE.followers} points={foll.series[0]?.points ?? []} step sub="Zuwachs auf dem Server" />}
        </div>
      </div>
    </section>
  );
}

/** Twitch-Rekorde (früher auf /statistik) */
async function Rekorde({ peakOn }: { peakOn: { id: string; mxOn: number } | null }) {
  const [{ state }, subscriptionBoard, minuteRecord, earningsTotals] = await Promise.all([loadTracker(), getTwitchSubscriptionBoard(), getTwitchSubscriptionMinuteRecord(), getEarningsTotals()]);
  const mostSubs = subscriptionBoard[0] ?? null;
  const topEarner = [...earningsTotals].sort((a, b) => b[1] - a[1])[0];
  const topEarnerPlayer = topEarner ? state.players[topEarner[0]] : undefined;
  return (
    <section className="block block--tight" data-tone="ink" aria-labelledby="tw-rekorde">
      <div className="wrap">
        <h2 className="t-2" id="tw-rekorde" style={{ marginBottom: 16 }}>
          Rekorde
        </h2>
        <dl className="grid records-grid">
          <Record label="Gleichzeitig live" tone={METRIC_TONE.liveCount} value={state.records.peakLive ? num(state.records.peakLive.value) : "–"} when={state.records.peakLive?.at} />
          <Record label="Zuschauer gesamt" tone={METRIC_TONE.viewers} value={state.records.peakViewers ? num(state.records.peakViewers.value) : "–"} when={state.records.peakViewers?.at} />
          <Record
            label="Meiste Zuschauer (ein Streamer)"
            tone={METRIC_TONE.viewers}
            value={peakOn ? num(peakOn.mxOn) : "–"}
            who={peakOn ? { id: peakOn.id, name: state.players[peakOn.id]?.name ?? peakOn.id } : null}
            uuid={peakOn ? state.players[peakOn.id]?.uuid : undefined}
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
      </div>
    </section>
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
