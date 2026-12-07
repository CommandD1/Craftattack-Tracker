"use client";

import type { ReactNode } from "react";
import { numberFmt } from "@/lib/ui/format";

/** Bausteine der Zuschauer-Diagramme (Aussehen: `.mig` in app/styles/zuschauer.css) */

const short = (v: number) => (v >= 10_000 ? `${numberFmt.format(Math.round(v / 1000))} Tsd.` : numberFmt.format(Math.round(v)));

/** Zeigerposition im SVG-Koordinatensystem (viewBox) */
export function svgX(svg: SVGSVGElement, clientX: number, width: number) {
  const r = svg.getBoundingClientRect();
  return ((clientX - r.left) / r.width) * width;
}

/** Waagerechte Linien mit Werten links; `strong` hebt Bezugslinien hervor */
export function MigTicks({ ticks, y, left, right, text = short, strong }: { ticks: number[]; y: (v: number) => number; left: number; right: number; text?: (v: number) => string; strong?: (v: number) => boolean }) {
  return ticks.map((v) => (
    <g key={v}>
      <line x1={left} x2={right} y1={y(v)} y2={y(v)} className={strong?.(v) ? "mig__ref" : "mig__grid"} />
      <text x={left - 6} y={y(v) + 4} textAnchor="end" className="mig__tick">
        {text(v)}
      </text>
    </g>
  ));
}

/** Anzeige am Fadenkreuz; `at` = Stelle von links, 0–1 */
export function MigTip({ at, title, children }: { at: number; title: ReactNode; children: ReactNode }) {
  return (
    <div className="mig__tip" style={{ left: `${at * 100}%` }} role="status">
      <b>{title}</b>
      {children}
    </div>
  );
}
