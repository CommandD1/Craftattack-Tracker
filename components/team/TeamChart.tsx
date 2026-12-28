"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { axisTicks, showValue } from "@/lib/community/teamValue";
import { utcDayDmFmt, utcDmFmt } from "@/lib/ui/dateFormats";

export interface ChartLine {
  key: string;
  label: string;
  /** null = grau im Hintergrund */
  color: string | null;
  main: boolean;
  /** Tage als Index in `days` */
  x: number[];
  y: number[];
}

const H = 320;
const PAD = { top: 14, right: 112, bottom: 26, left: 62 };
const NEAR = 18;

/** Mittlere Hälfte der Mitglieder je Tag: [Tag, unteres, oberes Viertel] */
function middle(lines: ChartLine[]): [number, number, number][] {
  const list = lines.filter((l) => !l.main);
  return (list[0]?.x ?? []).map((day, i) => {
    const v = list.map((l) => l.y[i]).sort((a, b) => a - b);
    const q = (p: number) => {
      const k = (v.length - 1) * p;
      const lo = Math.floor(k);
      return v[lo] + (v[Math.min(v.length - 1, lo + 1)] - v[lo]) * (k - lo);
    };
    return [day, q(0.25), q(0.75)];
  });
}

/** Wert einer Linie an einem Tag (zwischen zwei Stützstellen gerade verbunden) */
function valueAt(l: ChartLine, day: number): number {
  const i = l.x.findIndex((x) => x >= day);
  if (i < 0) return l.y[l.y.length - 1];
  if (l.x[i] === day || i === 0) return l.y[i];
  return l.y[i - 1] + ((l.y[i] - l.y[i - 1]) * (day - l.x[i - 1])) / (l.x[i] - l.x[i - 1]);
}

/** Verlauf: graue Linien für alle, farbige für die hervorgehobenen; Fadenkreuz und Werte beim Überfahren oder mit den Pfeiltasten */
export function TeamChart({ days, first, lines, metric, band }: { days: string[]; /** Erster gezeigter Tag */ first: number; lines: ChartLine[]; metric: string; band: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<{ day: number; y: number | null } | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const o = new ResizeObserver(([e]) => setWidth(Math.max(280, Math.round(e.contentRect.width))));
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const right = width < 520 ? 76 : PAD.right;
  const last = days.length - 1;
  const ticks = useMemo(() => axisTicks(metric, Math.max(0, ...lines.flatMap((l) => l.y))), [lines, metric]);
  const top = ticks.at(-1)!.v || 1;
  const px = (day: number) => PAD.left + ((day - first) / Math.max(1, last - first)) * (width - PAD.left - right);
  const py = (v: number) => PAD.top + (1 - v / top) * (H - PAD.top - PAD.bottom);
  const path = (l: ChartLine) => l.x.map((x, i) => `${i ? "L" : "M"}${px(x).toFixed(1)},${py(l.y[i]).toFixed(1)}`).join("");
  const area = useMemo(() => (band ? middle(lines) : []), [band, lines]);

  const marked = lines.filter((l) => l.color);
  // Namen am rechten Rand, mit Abstand zueinander
  const ends = marked.map((l) => ({ l, y: py(l.y[l.y.length - 1]) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 16);
  for (let i = ends.length - 1; i >= 0; i--) ends[i].y = Math.min(ends[i].y, H - PAD.bottom - (ends.length - 1 - i) * 16);

  // Nächste graue Linie unter dem Zeiger bekommt auch einen Namen
  const near =
    hover?.y == null
      ? null
      : (lines
          .filter((l) => !l.color)
          .map((l) => ({ l, off: Math.abs(py(valueAt(l, hover.day)) - hover.y!) }))
          .filter((x) => x.off < NEAR)
          .sort((a, b) => a.off - b.off)[0]?.l ?? null);
  const tip = hover ? [...marked, ...(near ? [near] : [])].map((l) => ({ l, v: valueAt(l, hover.day) })).sort((a, b) => b.v - a.v) : [];

  const move = (cx: number, cy: number) => {
    const r = box.current!.getBoundingClientRect();
    const day = first + Math.round(((cx - r.left - PAD.left) / (width - PAD.left - right)) * (last - first));
    setHover({ day: Math.max(first, Math.min(last, day)), y: cy - r.top });
  };
  const keys = (e: KeyboardEvent) => {
    const by = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!by) return;
    e.preventDefault();
    setHover((h) => ({ day: Math.max(first, Math.min(last, (h?.day ?? last) + by)), y: null }));
  };
  const date = (i: number) => new Date(`${days[i]}T00:00:00Z`);
  const every = width < 520 ? 28 : 14;

  return (
    <div className="tm-plot" ref={box} tabIndex={0} role="group" aria-label="Verlauf, Pfeiltasten zeigen die Werte je Tag" onPointerMove={(e) => move(e.clientX, e.clientY)} onPointerDown={(e) => move(e.clientX, e.clientY)} onPointerLeave={() => setHover(null)} onKeyDown={keys} onBlur={() => setHover(null)}>
      <svg width={width} height={H} role="img" aria-label={`Verlauf: ${marked.map((l) => `${l.label} zuletzt ${showValue(metric, l.y[l.y.length - 1])}`).join(", ")}`}>
        {ticks.map((t) => (
          <g key={t.v}>
            <line x1={PAD.left} x2={width - right} y1={py(t.v)} y2={py(t.v)} className="tm-grid" />
            <text x={PAD.left - 6} y={py(t.v) + 4} textAnchor="end">
              {t.label}
            </text>
          </g>
        ))}
        {days.map((_, i) => i >= first && (i - first) % every === 0 && <text key={i} x={px(i)} y={H - 6} textAnchor="middle">{utcDmFmt.format(date(i))}</text>)}
        {area.length > 0 && (
          <path className="tm-band" d={`${area.map(([d, , hi], i) => `${i ? "L" : "M"}${px(d)},${py(hi)}`).join("")}${[...area].reverse().map(([d, lo]) => `L${px(d)},${py(lo)}`).join("")}Z`}>
            <title>Die mittlere Hälfte der Mitglieder</title>
          </path>
        )}
        {lines.filter((l) => !l.color).map((l) => <path key={l.key} d={path(l)} className="tm-line" data-near={l === near || undefined} />)}
        {[...marked].sort((a, b) => Number(a.main) - Number(b.main)).map((l) => <path key={l.key} d={path(l)} className="tm-line tm-line--on" data-main={l.main || undefined} style={{ stroke: l.color! }} />)}
        {hover && <line x1={px(hover.day)} x2={px(hover.day)} y1={PAD.top} y2={H - PAD.bottom} className="tm-cross" />}
        {tip.map(({ l, v }) => <circle key={l.key} cx={px(hover!.day)} cy={py(v)} r={4} className="tm-dot" style={{ fill: l.color ?? "var(--ink)" }} />)}
        {ends.map(({ l, y }) => (
          <g key={l.key}>
            <rect x={width - right + 5} y={y - 5} width={8} height={8} style={{ fill: l.color! }} />
            <text x={width - right + 17} y={y + 4} className="tm-end" data-main={l.main || undefined}>
              {l.label.length > (width < 520 ? 8 : 13) ? `${l.label.slice(0, width < 520 ? 7 : 12)}…` : l.label}
            </text>
          </g>
        ))}
      </svg>
      {hover && (
        <div className="tm-tip" style={px(hover.day) > width / 2 ? { right: width - px(hover.day) + 12 } : { left: px(hover.day) + 12 }}>
          <span>{utcDayDmFmt.format(date(hover.day))}</span>
          {tip.map(({ l, v }) => (
            <span key={l.key}>
              <i style={{ background: l.color ?? "var(--tm-grey)" }} />
              <b className="num">{showValue(metric, v)}</b> {l.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
