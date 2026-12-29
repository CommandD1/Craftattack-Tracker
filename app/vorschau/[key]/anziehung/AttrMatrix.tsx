"use client";

import { useState } from "react";
import { Seg } from "@/components/Seg";

export type AttrMode = "mit" | "kommen" | "zusammen" | "weg";
/** [beobachtet, erwartet, Gelegenheiten] oder null auf der Diagonale */
export type AttrCellData = [number, number, number] | null;

const CELL = 16;
const LABEL = 116;
const fmt = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 1 });
const lift = (o: number, e: number) => (o + 1) / (e + 1);
const sure = (o: number, e: number) => Math.abs(o - e) / Math.sqrt(e + 1);
const directed = (m: AttrMode) => m === "mit" || m === "weg";

/** Farbe: mehr als erwartet blau, weniger rot, dazwischen grau; Deckkraft nach Deutlichkeit. Abstoßen ist umgekehrt gefärbt. */
function fill(c: AttrCellData, mode: AttrMode): { fill: string; opacity: number } {
  if (!c) return { fill: "transparent", opacity: 0 };
  const [o, e] = c;
  let l = Math.log2(lift(o, e));
  if (mode === "weg") l = -l;
  const t = Math.min(1, Math.abs(l) / 2);
  const pole = l >= 0 ? "var(--az-pos)" : "var(--az-neg)";
  return { fill: `color-mix(in oklab, ${pole} ${Math.round(t * 100)}%, var(--az-mid))`, opacity: 0.25 + 0.75 * Math.min(1, sure(o, e) / 3) };
}

type SortKey = "naehe" | "staerke" | "name";
const SORTS: { key: SortKey; label: string; hint: string }[] = [
  { key: "naehe", label: "Gruppen", hint: "Ähnliche Spieler nebeneinander" },
  { key: "staerke", label: "Stärke", hint: "Deutlichste Bindungen oben" },
  { key: "name", label: "Name", hint: "Alphabetisch" },
];
/** So viele deutlichste Paare unter der Matrix */
const TOP_PAIRS = 12;

export function AttrMatrix({
  ids,
  names,
  cells,
  orders,
  info,
}: {
  ids: string[];
  names: string[];
  cells: Record<AttrMode, AttrCellData[]>;
  orders: Record<AttrMode, Record<"naehe" | "staerke", number[]>>;
  info: Record<AttrMode, { label: string; head: string; hint: string }>;
}) {
  const [mode, setMode] = useState<AttrMode>("mit");
  const [sort, setSort] = useState<SortKey>("naehe");
  const [hover, setHover] = useState<[number, number] | null>(null);
  const N = ids.length;
  const ord = sort === "name" ? ids.map((_, i) => i).sort((a, b) => names[a].localeCompare(names[b], "de")) : orders[mode][sort];
  const n = ord.length;
  const size = LABEL + n * CELL;
  const cur = ord.flatMap((a) => ord.map((b) => cells[mode][a * N + b]));
  const h = hover ? cur[hover[0] * n + hover[1]] : null;
  const nm = ord.map((i) => names[i]);
  const id = ord.map((i) => ids[i]);
  // deutlichste Paare dieser Art (mehr als erwartet; bei Abstoßen: gehen öfter)
  const pairs: { a: number; b: number; l: number; s: number }[] = [];
  cells[mode].forEach((c, k) => {
    if (!c) return;
    const a = Math.floor(k / N), b = k % N;
    if (!directed(mode) && a > b) return;
    const l = lift(c[0], c[1]), s = sure(c[0], c[1]);
    if (s >= 2.5 && l > 1.5) pairs.push({ a, b, l, s });
  });
  pairs.sort((x, y) => y.l * Math.min(1, y.s / 4) - x.l * Math.min(1, x.s / 4));

  return (
    <div className="az">
      <div className="az-bar">
        <Seg label="Art" caption="Art" items={(Object.keys(info) as AttrMode[]).map((k) => ({ key: k, label: info[k].label, hint: info[k].hint }))} value={mode} onPick={setMode} />
        <Seg label="Sortierung" caption="Sortierung" items={SORTS} value={sort} onPick={setSort} />
      </div>
      <p className="az-tip" aria-live="polite">
        {hover && h ? (
          <>
            <b>{nm[hover[0]]}</b> {directed(mode) ? "→" : "·"} <b>{nm[hover[1]]}</b>: ×{fmt(lift(h[0], h[1]))} ({fmt(h[0])}
            {mode === "zusammen" ? " × 5 Min." : " mal"}, erwartet {fmt(h[1])}
            {mode !== "zusammen" && `, bei ${h[2]} Gelegenheiten`})
          </>
        ) : (
          info[mode].hint
        )}
      </p>
      <div className="az-wrap">
        <svg className="az-svg" viewBox={`0 0 ${size} ${size}`} width={size} role="img" aria-label={`${info[mode].label}: Matrix ${n} × ${n}`} onMouseLeave={() => setHover(null)}>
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
          {cur.map((c, k) => {
            const a = Math.floor(k / n), b = k % n;
            if (!c) return null;
            const f = fill(c, mode);
            return (
              <rect
                key={k}
                x={LABEL + b * CELL + 1}
                y={LABEL + a * CELL + 1}
                width={CELL - 2}
                height={CELL - 2}
                rx={2}
                style={{ fill: f.fill, opacity: f.opacity }}
                className={hover && (hover[0] === a || hover[1] === b) ? "az-cell is-line" : "az-cell"}
                onMouseEnter={() => setHover([a, b])}
              />
            );
          })}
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
      {pairs.length > 0 && (
        <ol className="az-pairs" aria-label={`Deutlichste Paare: ${info[mode].label}`}>
          {pairs.slice(0, TOP_PAIRS).map((p) => (
            <li key={`${p.a}-${p.b}`}>
              <b>{names[p.a]}</b> {directed(mode) ? "→" : "·"} <b>{names[p.b]}</b> <span className="az-pairs__x">×{fmt(p.l)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
