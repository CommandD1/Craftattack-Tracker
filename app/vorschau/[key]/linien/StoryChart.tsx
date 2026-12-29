"use client";

import { useState } from "react";

interface Group {
  s: number;
  y0: number;
  y1: number;
  k: number;
}

const W = 1400;
const L = 8;
const R = 8;
const TOP = 22;
const LANE = 18;
const SLOTS = 288;
const KIND = ["", "Voicechat", "In der Welt nah beieinander", "Voicechat und nah beieinander"];

/** Linie je Spieler: weiche Übergänge zwischen den Feldern, Unterbrechung, wenn offline */
function paths(ys: number[], x: (k: number) => number, yy: (v: number) => number): string {
  let d = "";
  for (let k = 0; k < ys.length; k++) {
    if (ys[k] < 0) continue;
    const start = k === 0 || ys[k - 1] < 0;
    if (start) d += `M${x(k).toFixed(1)},${yy(ys[k]).toFixed(1)}`;
    const xe = x(k + 1);
    const nx = k + 1 < ys.length && ys[k + 1] >= 0 ? ys[k + 1] : ys[k];
    if (nx === ys[k]) d += `H${xe.toFixed(1)}`;
    else {
      const xm = x(k + 0.5);
      d += `H${xm.toFixed(1)}C${(xm + (xe - xm) * 0.6).toFixed(1)},${yy(ys[k]).toFixed(1)} ${(xe - (xe - xm) * 0.4).toFixed(1)},${yy(nx).toFixed(1)} ${(xe + 0.01).toFixed(1)},${yy(nx).toFixed(1)}`;
    }
  }
  return d;
}

export function StoryChart({ players, y, groups, lanes }: { players: { id: string; name: string }[]; y: number[][]; groups: Group[]; lanes: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const H = TOP + (lanes + 1) * LANE + 10;
  const x = (k: number) => L + (k / SLOTS) * (W - L - R);
  const yy = (v: number) => TOP + v * LANE + LANE / 2;
  const hours = Array.from({ length: 25 }, (_, h) => h);

  // Namen am Anfang jeder Online-Strecke
  const labels: { i: number; k: number; v: number }[] = [];
  // nur an Strecken ab 30 Min., sonst überdecken sich die Namen
  y.forEach((ys, i) => ys.forEach((v, k) => v >= 0 && (k === 0 || ys[k - 1] < 0) && ys.slice(k, k + 6).every((w) => w >= 0) && labels.push({ i, k, v })));

  return (
    <div className="sl-wrap" onMouseLeave={() => setHover(null)}>
      <svg className="sl" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Gemeinsam-Linien des Tages">
        {hours.map((h) => (
          <g key={h}>
            <line x1={x(h * 12)} x2={x(h * 12)} y1={TOP - 4} y2={H} className="sl__grid" />
            {h < 24 && h % 2 === 0 && (
              <text x={x(h * 12) + 3} y={TOP - 8} className="sl__tick">
                {`${h} Uhr`}
              </text>
            )}
          </g>
        ))}
        {groups.map((g, n) => (
          <rect key={n} x={x(g.s)} width={x(g.s + 1) - x(g.s) + 0.4} y={yy(g.y0) - LANE / 2 + 1} height={(g.y1 - g.y0 + 1) * LANE - 2} className={`sl__band sl__band--${g.k}`}>
            <title>{KIND[g.k]}</title>
          </rect>
        ))}
        {y.map((ys, i) => (
          <path
            key={players[i].id}
            d={paths(ys, x, yy)}
            className={`sl__line${hover === null ? "" : hover === i ? " is-on" : " is-off"}`}
            onMouseEnter={() => setHover(i)}
          >
            <title>{players[i].name}</title>
          </path>
        ))}
        {labels.map(({ i, k, v }) => (
          <text key={`${i}-${k}`} x={x(k) + 2} y={yy(v) - 3} className={`sl__name${hover === i ? " is-on" : hover === null ? "" : " is-off"}`} onMouseEnter={() => setHover(i)}>
            {players[i].name}
          </text>
        ))}
      </svg>
    </div>
  );
}
