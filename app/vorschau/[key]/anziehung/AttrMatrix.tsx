"use client";

import { useMemo, useState } from "react";
import { Seg } from "@/components/Seg";
import { decodeCell, type AttrPair } from "./cellCode";

export type AttrMode = "mit" | "kommen" | "zusammen" | "weg";
const CELL = 13;
const LABEL = 116;
const fmt = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 1 });
const directed = (m: AttrMode) => m === "mit" || m === "weg";

/** Farbe: mehr als erwartet blau, weniger rot, dazwischen grau; Deckkraft nach Deutlichkeit. Abstoßen ist umgekehrt gefärbt. */
function fill(c: [number, number], mode: AttrMode): { fill: string; opacity: number } {
  const l = (mode === "weg" ? -c[0] : c[0]) / 2;
  const t = Math.min(1, Math.abs(l) / 2);
  const pole = l >= 0 ? "var(--az-pos)" : "var(--az-neg)";
  return { fill: `color-mix(in oklab, ${pole} ${Math.round(t * 100)}%, var(--az-mid))`, opacity: 0.25 + 0.75 * (c[1] / 3) };
}
const SURE_LABEL = ["unsicher", "schwach", "deutlich", "sehr deutlich"];

type SortKey = "naehe" | "staerke" | "name";
const SORTS: { key: SortKey; label: string; hint: string }[] = [
  { key: "naehe", label: "Gruppen", hint: "Ähnliche Spieler nebeneinander" },
  { key: "staerke", label: "Stärke", hint: "Deutlichste Bindungen oben" },
  { key: "name", label: "Name", hint: "Alphabetisch" },
];

export function AttrMatrix({
  ids,
  names,
  cells,
  pairs,
  orders,
  info,
}: {
  ids: string[];
  names: string[];
  cells: Record<AttrMode, string>;
  pairs: Record<AttrMode, AttrPair[]>;
  orders: Record<AttrMode, Record<"naehe" | "staerke", number[]>>;
  info: Record<AttrMode, { label: string; head: string; hint: string }>;
}) {
  const [mode, setMode] = useState<AttrMode>("mit");
  const [sort, setSort] = useState<SortKey>("naehe");
  const [hover, setHover] = useState<[number, number] | null>(null);
  const N = ids.length;
  const ord = useMemo(() => (sort === "name" ? ids.map((_, i) => i).sort((a, b) => names[a].localeCompare(names[b], "de")) : orders[mode][sort]), [sort, mode, ids, names, orders]);
  const n = ord.length;
  const size = LABEL + n * CELL;
  const cur = useMemo(() => ord.flatMap((a) => ord.map((b) => (a === b ? null : decodeCell(cells[mode][a * N + b])))), [ord, cells, mode, N]);
  // Zellen nur neu zeichnen, wenn Art oder Sortierung wechseln, nicht bei jedem Überfahren
  const rects = useMemo(() => {
    // ein Pfad je Farbstufe statt einer Fläche je Zelle: bei über 100 Spielern sonst über 1 MB HTML
    const by = new Map<string, string[]>();
    cur.forEach((c, k) => {
      if (!c) return;
      const a = Math.floor(k / n), b = k % n;
      const key = `${c[0]}|${c[1]}`;
      (by.get(key) ?? by.set(key, []).get(key)!).push(`M${LABEL + b * CELL + 1} ${LABEL + a * CELL + 1}h${CELL - 2}v${CELL - 2}h-${CELL - 2}z`);
    });
    return [...by].map(([key, d]) => {
      const f = fill(key.split("|").map(Number) as [number, number], mode);
      return <path key={key} d={d.join("")} style={{ fill: f.fill, opacity: f.opacity }} />;
    });
  }, [cur, n, mode]);
  const onMove = (ev: React.MouseEvent<SVGSVGElement>) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const sc = size / r.width;
    const b = Math.floor(((ev.clientX - r.left) * sc - LABEL) / CELL), a = Math.floor(((ev.clientY - r.top) * sc - LABEL) / CELL);
    setHover(a >= 0 && b >= 0 && a < n && b < n && a !== b ? [a, b] : null);
  };
  const h = hover ? cur[hover[0] * n + hover[1]] : null;
  const nm = ord.map((i) => names[i]);
  const id = ord.map((i) => ids[i]);

  return (
    <div className="az">
      <div className="az-bar">
        <Seg label="Art" caption="Art" items={(Object.keys(info) as AttrMode[]).map((k) => ({ key: k, label: info[k].label, hint: info[k].hint }))} value={mode} onPick={setMode} />
        <Seg label="Sortierung" caption="Sortierung" items={SORTS} value={sort} onPick={setSort} />
      </div>
      <p className="az-tip" aria-live="polite">
        {hover && h ? (
          <>
            <b>{nm[hover[0]]}</b> {directed(mode) ? "→" : "·"} <b>{nm[hover[1]]}</b>: etwa ×{fmt(2 ** (h[0] / 2))} ({SURE_LABEL[h[1]]})
          </>
        ) : (
          info[mode].hint
        )}
      </p>
      <div className="az-wrap">
        <svg className="az-svg" viewBox={`0 0 ${size} ${size}`} width={size} role="img" aria-label={`${info[mode].label}: Matrix ${n} × ${n}`} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
          {nm.map((label, i) => (
            <g key={id[i]}>
              <text x={LABEL - 4} y={LABEL + i * CELL + CELL * 0.72} textAnchor="end" className={`az-lab${hover?.[0] === i ? " is-on" : ""}`}>
                {label}
              </text>
              <text transform={`translate(${LABEL + i * CELL + CELL * 0.72},${LABEL - 4}) rotate(-60)`} className={`az-lab${hover?.[1] === i ? " is-on" : ""}`}>
                {label}
              </text>
            </g>
          ))}
          <g className="az-cell">{rects}</g>
          {hover && (
            <g className="az-hl">
              <rect x={LABEL} y={LABEL + hover[0] * CELL} width={n * CELL} height={CELL} />
              <rect x={LABEL + hover[1] * CELL} y={LABEL} width={CELL} height={n * CELL} />
            </g>
          )}
        </svg>
      </div>
      <ul className="az-legend" aria-label="Legende">
        <li>
          <i style={{ background: "var(--az-neg)" }} /> {mode === "weg" ? "bleiben eher" : "seltener als erwartet"}
        </li>
        <li>
          <i style={{ background: "var(--az-mid)" }} /> wie erwartet
        </li>
        <li>
          <i style={{ background: "var(--az-pos)" }} /> {mode === "weg" ? "gehen öfter" : "öfter als erwartet"}
        </li>
        {directed(mode) && <li>Zeile = wer kommt, Spalte = wer reagiert</li>}
      </ul>
      {pairs[mode].length > 0 && (
        <ol className="az-pairs" aria-label={`Deutlichste Paare: ${info[mode].label}`}>
          {pairs[mode].map((p) => (
            <li key={`${p.a}-${p.b}`} title={`${fmt(p.o)}${mode === "zusammen" ? " × 5 Min." : " mal"}, erwartet ${fmt(p.e)}`}>
              <b>{names[p.a]}</b> {directed(mode) ? "→" : "·"} <b>{names[p.b]}</b> <span className="az-pairs__x">×{fmt(p.l)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
