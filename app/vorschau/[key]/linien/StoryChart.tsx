"use client";

import { useState } from "react";

interface Group {
  c: number;
  k: number;
  m: number[];
  s0: number;
  s1: number;
}

const W = 1400;
const LABEL = 130;
const R = 8;
const TOP = 22;
const LANE = 20;
const SLOTS = 288;
/** Gruppenfarben (feste Reihenfolge) */
export const GROUP_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const KIND = ["", "Voicechat", "nah beieinander", "Voicechat und nah beieinander"];
/** Verbinder zwischen den Mitgliedern: bei jeder Änderung und sonst so oft (Felder) */
const TIE_EVERY = 12;

/** Strecken gleichen Werts einer Zeile: [Wert, erstes Feld, letztes Feld] */
function runs(row: number[]): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let k = 0; k < row.length; k++) {
    if (out.length && out.at(-1)![0] === row[k] && out.at(-1)![2] === k - 1) out.at(-1)![2] = k;
    else out.push([row[k], k, k]);
  }
  return out.filter(([v]) => v !== -2);
}

export function StoryChart({ players, g, groups, sel }: { players: { id: string; name: string }[]; g: number[][]; groups: Group[]; sel: number | null }) {
  const [hov, setHover] = useState<number | null>(null);
  const [hg, setHg] = useState<number | null>(null);
  const hover = hov ?? sel;
  const H = TOP + players.length * LANE + 12;
  const x = (k: number) => LABEL + (k / SLOTS) * (W - LABEL - R);
  const y = (i: number) => TOP + i * LANE + LANE / 2;
  const hours = Array.from({ length: 25 }, (_, h) => h);

  // Verbinder: senkrechter Strich durch alle Mitglieder einer Gruppe, wenn sie sich ändert, und jede Stunde
  const ties: { k: number; gi: number; m: number[] }[] = [];
  groups.forEach((gr, gi) => {
    let last = "", lastK = -99;
    for (let k = gr.s0; k <= gr.s1; k++) {
      const m = gr.m.filter((i) => g[i][k] === gi);
      const key = m.join(",");
      if (m.length > 1 && (key !== last || k - lastK >= TIE_EVERY)) {
        ties.push({ k, gi, m });
        lastK = k;
      }
      last = key;
    }
  });
  const dim = (i: number) => (hover === null ? "" : hover === i ? " is-on" : " is-off");
  const gdim = (gi: number) => (hg === null ? "" : hg === gi ? " is-on" : " is-off");

  return (
    <div className="sl-wrap" onMouseLeave={() => {
        setHover(null);
        setHg(null);
      }}>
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
        {players.map((p, i) => (
          <g key={p.id} className={`sl__row${dim(i)}`} onMouseEnter={() => setHover(i)}>
            <rect x={0} y={y(i) - LANE / 2} width={W} height={LANE} className="sl__hit" />
            <text x={LABEL - 8} y={y(i) + 4} textAnchor="end" className="sl__name">
              {p.name}
            </text>
            {runs(g[i]).map(([v, a, b]) =>
              v < 0 ? (
                <line key={a} x1={x(a)} x2={x(b + 1)} y1={y(i)} y2={y(i)} className="sl__alone" />
              ) : (
                <line
                  key={a}
                  x1={x(a)}
                  x2={x(b + 1)}
                  y1={y(i)}
                  y2={y(i)}
                  className={`sl__grp${gdim(v)}`}
                  style={{ stroke: GROUP_COLORS[groups[v].c] }}
                  onMouseEnter={() => setHg(v)}
                  onMouseLeave={() => setHg(null)}
                >
                  <title>{`${KIND[groups[v].k]}: ${groups[v].m.map((m) => players[m].name).join(", ")}`}</title>
                </line>
              ),
            )}
          </g>
        ))}
        {ties.map((t) => (
          <g key={`${t.gi}-${t.k}`} className={`sl__tie${gdim(t.gi)}`} style={{ stroke: GROUP_COLORS[groups[t.gi].c], fill: GROUP_COLORS[groups[t.gi].c] }}>
            <line x1={x(t.k + 0.5)} x2={x(t.k + 0.5)} y1={y(t.m[0])} y2={y(t.m.at(-1)!)} />
            {t.m.map((i) => (
              <circle key={i} cx={x(t.k + 0.5)} cy={y(i)} r={3} />
            ))}
          </g>
        ))}
      </svg>
    </div>
  );
}
