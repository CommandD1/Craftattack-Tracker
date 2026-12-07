import type { CSSProperties, ReactNode } from "react";
import { WEEKDAYS, utcDmFmt, weekdayHourFmt } from "@/lib/ui/dateFormats";

/** Diagramme der Seiten Twitch, Clips und YouTube (SVG ohne Bibliothek, Aussehen in app/youtube/youtube.css) */

const MARKS = [
  ["2026-10-10", "Start 10.10."],
  ["2026-11-01", "Todestag 1.11."],
] as const;

/** Wert und CSS-Klasse je Stück, von unten nach oben */
export type Segment = [number, string];

/** Ein gestapelter Balken; `y` rechnet Werte in Bildhöhe um */
export function StackBar({ segs, x, w, y }: { segs: Segment[]; x: number; w: number; y: (v: number) => number }) {
  let acc = 0;
  return segs.map(([v, cls]) => {
    if (v <= 0) return null;
    const y0 = y(acc + v);
    const y1 = y(acc);
    acc += v;
    return <rect key={cls} className={cls} x={x} y={y0} width={w} height={Math.max(0, y1 - y0)} />;
  });
}

export interface DayBar {
  day: string;
  segs: Segment[];
  tip: string;
  /** Klick auf den Tag */
  href?: string;
  active?: boolean;
}

/** Linie mit eigener Skala */
export interface DayLine {
  cls: string;
  values: (number | null)[];
  /** Tage ohne Wert unterbrechen die Linie, statt sie zu überbrücken */
  broken?: boolean;
  /** Klasse des Punkts an einem Tag */
  dot?: (i: number) => string;
}
export const lineMax = (values: (number | null)[]) => Math.max(1, ...values.map((v) => v ?? 0));

/** Je Tag ein gestapelter Balken, dazu Linien; Staffelstart und Todestag markiert. `children` = Legende */
export function DayChart({ days, lines, label, barUnit, defs, children }: { days: DayBar[]; lines: DayLine[]; label: string; barUnit: (max: number) => string; defs?: ReactNode; children: ReactNode }) {
  const W = 1000, H = 300, top = 16, bottom = 28;
  const ch = H - top - bottom;
  const bw = W / Math.max(1, days.length);
  const maxBar = Math.max(1, ...days.map((d) => d.segs.reduce((s, [v]) => s + v, 0)));
  const y = (v: number, max = maxBar) => top + ch - (v / (max * 1.05)) * ch;
  const mid = (i: number) => i * bw + bw / 2;
  const path = ({ values, broken }: DayLine) => {
    const max = lineMax(values);
    let pen = false;
    return values
      .map((v, i) => {
        if (v === null) {
          if (broken) pen = false;
          return "";
        }
        const cmd = pen ? "L" : "M";
        pen = true;
        return `${cmd}${mid(i).toFixed(1)},${y(v, max).toFixed(1)}`;
      })
      .join("");
  };
  return (
    <figure className="yt-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {defs}
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} className="yt-chart__grid" x1={0} x2={W} y1={y(maxBar * f)} y2={y(maxBar * f)} />
        ))}
        {days.map((d, i) => {
          const bar = (
            <>
              <title>{d.tip}</title>
              <StackBar segs={d.segs} x={i * bw + bw * 0.15} w={bw * 0.7} y={y} />
              <rect x={i * bw} y={top} width={bw} height={ch} fill="transparent" className="tw-chart__hit" />
            </>
          );
          return d.href ? (
            <a key={d.day} href={d.href} className="tw-chart__day" data-active={d.active ? "" : undefined}>
              {bar}
            </a>
          ) : (
            <g key={d.day}>{bar}</g>
          );
        })}
        {lines.map((l) => (
          <path key={l.cls} className={l.cls} d={path(l)} />
        ))}
        {lines.map(({ dot, values }) => dot && values.map((v, i) => (v !== null ? <circle key={i} className={dot(i)} cx={mid(i)} cy={y(v, lineMax(values))} r={3.5} /> : null)))}
        {MARKS.map(([day, text]) => {
          const i = days.findIndex((d) => d.day === day);
          return i < 0 ? null : (
            <g key={day}>
              <line className="yt-chart__death" x1={i * bw} x2={i * bw} y1={top} y2={top + ch} />
              <text className="yt-chart__label" x={i * bw + 6} y={top + 12}>
                {text}
              </text>
            </g>
          );
        })}
        {days.map((d, i) =>
          i % 7 === 0 ? (
            <text key={d.day} className="yt-chart__axis" x={mid(i)} y={H - 8} textAnchor="middle">
              {utcDmFmt.format(new Date(`${d.day}T12:00:00Z`))}
            </text>
          ) : null,
        )}
        <text className="yt-chart__axis" x={4} y={y(maxBar) - 4}>
          {barUnit(maxBar)}
        </text>
      </svg>
      <figcaption className="yt-legend">{children}</figcaption>
    </figure>
  );
}

/** Wochentag (0 = Montag) und Stunde in Berlin */
export function weekdayHour(ms: number) {
  const p = weekdayHourFmt.formatToParts(new Date(ms));
  const wd = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.find((x) => x.type === "weekday")!.value);
  return { wd, hour: Number(p.find((x) => x.type === "hour")!.value) };
}

/** Wochentag × Uhrzeit (Berlin), Summe von `points` als [Zeit, Wert]; `note` beschreibt das stärkste Feld */
export function WeekHeatmap({ points, label, unit, min, note }: { points: [number, number][]; label: string; unit: (v: number) => string; min: number; note: (when: string, value: string) => string }) {
  const grid = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const [at, v] of points) {
    if (!v) continue;
    const { wd, hour } = weekdayHour(at);
    if (wd >= 0) grid[wd][hour] += v;
  }
  const max = Math.max(min, ...grid.flat());
  const best = grid.flatMap((r, wd) => r.map((n, hour) => ({ n, wd, hour }))).sort((a, b) => b.n - a.n)[0];
  const when = (wd: number, hour: number) => `${WEEKDAYS[wd]} ${hour}–${hour + 1} Uhr`;
  return (
    <figure className="yt-heat">
      <div className="yt-heat__grid" role="img" aria-label={label}>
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
              <span key={hour} className="yt-heat__cell" style={{ "--a": n / max } as CSSProperties} title={`${when(wd, hour)}: ${unit(n)}`} />
            ))}
          </div>
        ))}
      </div>
      {best.n > 0 && <figcaption className="yt-legend">{note(when(best.wd, best.hour), unit(best.n))}</figcaption>}
    </figure>
  );
}

/** Waagerechter Balken neben einem Wert */
export function Bar({ v, max, cls }: { v: number; max: number; cls?: string }) {
  return (
    <span className={cls ? `yt-bar ${cls}` : "yt-bar"}>
      <i style={{ width: `${max > 0 ? Math.max(0.5, (v / max) * 100) : 0}%` }} />
    </span>
  );
}
