"use client";

import { FORMATTERS } from "@/lib/players/playerStats";
import { timeFmt } from "@/lib/ui/dateFormats";
import { GapLines, GapTip, useDataGaps, visibleGaps } from "@/components/DataGaps";
import { gapAt, mostlyGap } from "@/lib/ui/dataGaps";
import { useRef, useState } from "react";

function niceTicks(min: number, max: number, count = 3, minStep = 0): number[] {
  const span = Math.max(1, max - min);
  const raw = span / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  // Ganze Zähler: nie Schritte unter 1, sonst stünde „28, 28, 27“ an der Achse
  const step = Math.max(minStep, [1, 2, 5, 10].map((f) => f * pow).find((s) => s >= raw) ?? raw);
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= max + step * 0.001; v += step) out.push(v);
  return out;
}

/**
 * Verlauf eines Werts rund um ein Ereignis (±3 Std): Linie (Datenlücken gestrichelt), senkrechte Markierung beim Ereignis,
 * Fadenkreuz mit Tooltip. Eine Reihe, eine Achse.
 */
type Format = "num" | "distance" | "duration" | "hearts";


export function EventWindowChart({
  points,
  from,
  to,
  at,
  label,
  format = "num",
  tone = "var(--twitch)",
  step = false,
  href,
  marks = [],
  others = [],
}: {
  points: [number, number | null][];
  from: number;
  to: number;
  at: number;
  label: string;
  format?: Format;
  /** Linienfarbe (CSS) */
  tone?: string;
  /** Treppe (Zähler) statt Linie */
  step?: boolean;
  /** Klick öffnet diesen Verlauf im Graphen (/graph) */
  href?: string;
  /** Zugehörige Ereignisse (Meilensteine, Ränge) als anklickbare Rauten oben im Diagramm */
  marks?: { t: number; label: string; href: string }[];
  /** Weitere Spieler zum Vergleich (z. B. beim Rang die Überholten), gestrichelt in der zweiten Farbe */
  others?: { name: string; points: [number, number][] }[];
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [hoverT, setHoverT] = useState(0);
  const allHoles = useDataGaps();
  const fmt = FORMATTERS[format];
  const W = 600;
  const H = 180;
  const L = 64;
  const R = 10;
  const T = 12;
  const B = 24;
  const vals = [...points.map(([, v]) => v), ...others.flatMap((o) => o.points.map(([, v]) => v))].filter((v): v is number => v !== null);
  if (vals.length < 2) return <p className="muted">In diesem Zeitraum keine Werte.</p>;
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const ticks = niceTicks(lo, hi === lo ? lo + 1 : hi, 3, format === "num" ? 1 : 0);
  const yMin = ticks[0];
  const yMax = ticks[ticks.length - 1] === yMin ? yMin + 1 : ticks[ticks.length - 1];
  const x = (t: number) => L + ((t - from) / (to - from)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - yMin) / (yMax - yMin)) * (H - T - B);
  const holes = visibleGaps(allHoles, x, from, to);
  // Pfad: über Datenlücken hinweg verbunden (dort gestrichelt), sonst Pausen ohne Werte frei lassen
  let d = "";
  let pen = false;
  let last = 0;
  for (const [t, v] of points) {
    if (v === null) {
      pen = false;
      continue;
    }
    const X = x(t).toFixed(1);
    const Y = y(v).toFixed(1);
    if (!pen && !(d && mostlyGap(allHoles, last, t))) d += `M${X},${Y}`;
    else d += step ? `H${X}V${Y}` : `L${X},${Y}`;
    pen = true;
    last = t;
  }
  // Lücke bis über den Rand des Fensters: letzten bzw. ersten Wert waagerecht (gestrichelt) weiterführen
  const known = points.filter((p): p is [number, number] => p[1] !== null);
  const [head, tail] = [known[0], known[known.length - 1]];
  if (d && holes.some((g) => g.to >= to && mostlyGap([g], tail[0], to))) d += `M${x(tail[0]).toFixed(1)},${y(tail[1]).toFixed(1)}H${x(to).toFixed(1)}`;
  if (d && holes.some((g) => g.from <= from && mostlyGap([g], from, head[0]))) d = `M${x(from).toFixed(1)},${y(head[1]).toFixed(1)}H${x(head[0]).toFixed(1)}${d}`;
  const hours: number[] = [];
  for (let t = Math.ceil(from / 3600_000) * 3600_000; t <= to; t += 3600_000) hours.push(t);
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const t = from + (((e.clientX - r.left) / r.width) * W - L) / (W - L - R) * (to - from);
    let best = 0;
    for (let i = 1; i < known.length; i++) if (Math.abs(known[i][0] - t) < Math.abs(known[best][0] - t)) best = i;
    setHover(best);
    setHoverT(t);
  };
  const h = hover !== null ? known[hover] : null;
  const hole = h ? gapAt(holes, hoverT) : null;
  const cx = hole ? x(hoverT) : h ? x(h[0]) : 0;
  const atVal = known.reduce<[number, number] | null>((m, p) => (p[0] <= at + 60_000 && (!m || p[0] > m[0]) ? p : m), null);
  return (
    <div className="ewc">
      {/* Ein Klick aufs Diagramm öffnet den Graphen (kein eigener Link mehr, der Platz geht ans Diagramm) */}
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} width="100%" role={href ? "link" : "img"} aria-label={href ? `${label} – im Graphen öffnen` : label} onPointerMove={onMove} onPointerLeave={() => setHover(null)} onClick={href ? () => (window.location.href = href) : undefined} style={href ? { cursor: "pointer" } : undefined}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="ewc__grid" />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" className="ewc__tick">
              {fmt(v)}
            </text>
          </g>
        ))}
        {hours.map((t) => (
          <text key={t} x={x(t)} y={H - 6} textAnchor="middle" className="ewc__tick">
            {timeFmt.format(t)}
          </text>
        ))}
        <line x1={x(at)} x2={x(at)} y1={T} y2={H - B} className="ewc__mark" />
        {marks
          .filter((m) => m.t >= from && m.t <= to)
          .map((m) => (
            <a key={`${m.t}-${m.label}`} href={m.href} onClick={(ev) => ev.stopPropagation()}>
              <title>{m.label}</title>
              <line x1={x(m.t)} x2={x(m.t)} y1={T + 6} y2={H - B} className="ewc__rel" />
              <path d={`M${x(m.t)},${T - 4} l6,6 l-6,6 l-6,-6 Z`} className="ewc__diamond" />
            </a>
          ))}
        {others.map((o) => {
          if (o.points.length < 1) return null;
          const od = o.points.map(([t, v], i) => `${i ? (step ? `H${x(t).toFixed(1)}V` : `L${x(t).toFixed(1)},`) : `M${x(t).toFixed(1)},`}${y(v).toFixed(1)}`).join("");
          const last = o.points[o.points.length - 1];
          return (
            <g key={o.name}>
              <path d={od} fill="none" className="ewc__other" />
              <text x={Math.min(W - R - 4, x(last[0]))} y={y(last[1]) - 5} textAnchor="end" className="ewc__tick ewc__other-label">
                {o.name}
              </text>
            </g>
          );
        })}
        <GapLines gaps={holes} x={x} width={W} height={H}>
          <path d={d} fill="none" stroke={tone} strokeWidth={2} strokeLinejoin="round" />
        </GapLines>
        {atVal && <circle cx={x(atVal[0])} cy={y(atVal[1])} r={4.5} fill={tone} className="ewc__dot" />}
        {h && (
          <>
            <line x1={cx} x2={cx} y1={T} y2={H - B} className="ewc__cross" />
            {!hole && <circle cx={x(h[0])} cy={y(h[1])} r={4} fill={tone} className="ewc__dot" />}
          </>
        )}
      </svg>
      {hole && (
        <div className="ewc__tip" style={{ left: `${(cx / W) * 100}%` }} role="status">
          <GapTip gap={hole} />
        </div>
      )}
      {h && !hole && (
        <div className="ewc__tip" style={{ left: `${(x(h[0]) / W) * 100}%` }} role="status">
          <b>{fmt(h[1])}</b> {timeFmt.format(h[0])} Uhr
          {Math.abs(h[0] - at) < 90_000 ? " · Ereignis" : h[0] < at ? ` · ${Math.round((at - h[0]) / 60_000)} Min davor` : ` · ${Math.round((h[0] - at) / 60_000)} Min danach`}
          {href ? " · Klick: im Graphen öffnen" : ""}
          {others.map((o) => {
            // Wert des anderen Spielers zur selben Zeit (letzte Messung davor)
            const v = o.points.reduce<number | null>((m, [t, val]) => (t <= h[0] + 30_000 ? val : m), null);
            return v === null ? null : (
              <span key={o.name} style={{ display: "block" }}>
                {o.name}: {fmt(v)}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
