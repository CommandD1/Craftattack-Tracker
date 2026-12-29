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
function paths(ys: number[], x: (k: number) => number, yy: (v: number) => number, on?: (k: number) => boolean): string {
  let d = "";
  for (let k = 0; k < ys.length; k++) {
    if (ys[k] < 0 || (on && !on(k))) continue;
    const start = k === 0 || ys[k - 1] < 0 || (on !== undefined && !on(k - 1));
    if (start) d += `M${x(k).toFixed(1)},${yy(ys[k]).toFixed(1)}`;
    const xe = x(k + 1);
    const nx = k + 1 < ys.length && ys[k + 1] >= 0 && (!on || on(k + 1)) ? ys[k + 1] : ys[k];
    if (nx === ys[k]) d += `H${xe.toFixed(1)}`;
    else {
      const xm = x(k + 0.5);
      d += `H${xm.toFixed(1)}C${(xm + (xe - xm) * 0.6).toFixed(1)},${yy(ys[k]).toFixed(1)} ${(xe - (xe - xm) * 0.4).toFixed(1)},${yy(nx).toFixed(1)} ${(xe + 0.01).toFixed(1)},${yy(nx).toFixed(1)}`;
    }
  }
  return d;
}

export function StoryChart({ players, y, kind, groups, lanes, sel }: { players: { id: string; name: string }[]; y: number[][]; kind: string[]; groups: Group[]; lanes: number; sel: number | null }) {
  const [hov, setHover] = useState<number | null>(null);
  const hover = hov ?? sel;
  const H = TOP + (lanes + 1) * LANE + 10;
  const x = (k: number) => L + (k / SLOTS) * (W - L - R);
  const yy = (v: number) => TOP + v * LANE + LANE / 2;
  const hours = Array.from({ length: 25 }, (_, h) => h);

  // Namen am Anfang jeder Online-Strecke und jeder Gruppe ab 30 Min., höchstens alle 2 Std. je Spieler
  const labels: { i: number; k: number; v: number }[] = [];
  y.forEach((ys, i) => {
    let last = -99;
    ys.forEach((v, k) => {
      if (v < 0) return;
      const runStart = k === 0 || ys[k - 1] < 0;
      const grpStart = kind[i][k] !== "0" && (k === 0 || kind[i][k - 1] === "0");
      const len = runStart ? ys.slice(k, k + 6).every((w) => w >= 0) : kind[i].slice(k, k + 6) .split("").every((c) => c !== "0");
      if ((runStart || grpStart) && len && k - last >= 24) {
        labels.push({ i, k, v });
        last = k;
      }
    });
  });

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
        {y.map((ys, i) => {
          const st = hover === null ? "" : hover === i ? " is-on" : " is-off";
          return (
            <g key={players[i].id} onMouseEnter={() => setHover(i)}>
              <path d={paths(ys, x, yy)} className={`sl__line${st}`}>
                <title>{players[i].name}</title>
              </path>
              <path d={paths(ys, x, yy, (k) => kind[i][k] !== "0")} className={`sl__line sl__line--grp${st}`}>
                <title>{players[i].name}</title>
              </path>
            </g>
          );
        })}
        {labels.map(({ i, k, v }) => (
          <text key={`${i}-${k}`} x={x(k) + 2} y={yy(v) - 3} className={`sl__name${hover === i ? " is-on" : hover === null ? "" : " is-off"}`} onMouseEnter={() => setHover(i)}>
            {players[i].name}
          </text>
        ))}
      </svg>
    </div>
  );
}
