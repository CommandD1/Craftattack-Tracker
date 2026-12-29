"use client";

import { useMemo, useState } from "react";
import { Seg } from "@/components/Seg";
import { headUrl } from "@/lib/ui/format";

export interface MapNode {
  x: number;
  z: number;
  kind: "base" | "hot" | "stop";
  label: string;
  heads: { id: string; uuid: string | null }[];
  show: boolean;
}
/** Abschnitt: x1, z1, x2, z2, Reisen, davon im Nether */
export type MapSeg = [number, number, number, number, number, number];
export interface MapEdge {
  a: number;
  b: number;
  trips: number;
  nether: number;
  who: [string, number][];
}
interface Portal {
  x: number;
  z: number;
  uses: number;
  players: number;
  label: string;
}

const W = 1400;
const HEAD = 18;
const FONT = 11;
type Mode = "wege" | "luft";

export function CommuteMap({
  nodes,
  segs,
  edges,
  portals,
  names,
  tiles,
  tileBase,
  v,
}: {
  nodes: MapNode[];
  segs: MapSeg[];
  edges: MapEdge[];
  portals: Portal[];
  names: Record<string, string>;
  tiles: string[];
  tileBase: string;
  v: number;
}) {
  const [mode, setMode] = useState<Mode>("wege");
  const [hover, setHover] = useState<number | null>(null);

  const view = useMemo(() => {
    const shown = nodes.map((n, i) => (n.show ? i : -1)).filter((i) => i >= 0);
    // Ausschnitt: alle gezeigten Orte und Wege, etwas Rand
    // nur die Orte bestimmen den Ausschnitt; einzelne weite Ausflüge laufen über den Rand
    const xs = shown.map((i) => nodes[i].x);
    const zs = shown.map((i) => nodes[i].z);
    const pad = 200;
    let x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, z0 = Math.min(...zs) - pad, z1 = Math.max(...zs) + pad;
    if (!xs.length) [x0, x1, z0, z1] = [-1000, 1000, -1000, 1000];
    const s = W / (x1 - x0);
    const H = Math.round((z1 - z0) * s);
    const X = (x: number) => (x - x0) * s, Z = (z: number) => (z - z0) * s;
    const load = new Map<number, number>();
    for (const e of edges) for (const n of [e.a, e.b]) load.set(n, (load.get(n) ?? 0) + e.trips);
    // Beschriftung: wichtigste Orte zuerst, rechts/links/oben/unten, sonst nur beim Überfahren
    const boxes: [number, number, number, number][] = shown.map((i) => [X(nodes[i].x) - 10, Z(nodes[i].z) - 10, X(nodes[i].x) + 10, Z(nodes[i].z) + 10]);
    const labels = new Map<number, { x: number; y: number; anchor: "start" | "end" | "middle" }>();
    const order = [...shown].sort((a, b) => (load.get(b) ?? 0) - (load.get(a) ?? 0) || nodes[b].heads.length - nodes[a].heads.length);
    for (const i of order) {
      const cx = X(nodes[i].x), cz = Z(nodes[i].z), w = nodes[i].label.length * FONT * 0.56, h = FONT + 2;
      const opts: [number, number, number, number, "start" | "end" | "middle", number, number][] = [
        [cx + 13, cz - h / 2, cx + 13 + w, cz + h / 2, "start", cx + 13, cz + 4],
        [cx - 13 - w, cz - h / 2, cx - 13, cz + h / 2, "end", cx - 13, cz + 4],
        [cx - w / 2, cz - 14 - h, cx + w / 2, cz - 14, "middle", cx, cz - 17],
        [cx - w / 2, cz + 14, cx + w / 2, cz + 14 + h, "middle", cx, cz + 25],
      ];
      const ok = opts.find(([a, b, c, d]) => a >= 0 && c <= W && b >= 0 && d <= H && !boxes.some(([p, q, r, t]) => a < r && c > p && b < t && d > q));
      if (!ok) continue;
      boxes.push([ok[0], ok[1], ok[2], ok[3]]);
      labels.set(i, { x: ok[5], y: ok[6], anchor: ok[4] });
    }
    return { shown, s, H, X, Z, labels };
  }, [nodes, edges]);
  const { shown, s, H, X, Z, labels } = view;
  const maxSeg = Math.max(1, ...segs.map((g) => g[4]));
  const maxEdge = Math.max(1, ...edges.map((e) => e.trips));

  const hn = hover !== null ? nodes[hover] : null;
  const hEdges = hover !== null ? edges.filter((e) => e.a === hover || e.b === hover).slice(0, 5) : [];

  return (
    <div className="pd">
      <div className="pd-bar">
        <Seg
          label="Ansicht"
          caption="Ansicht"
          items={[
            { key: "wege", label: "Wege", hint: "Tatsächlich gegangene Wege" },
            { key: "luft", label: "Verbindungen", hint: "Reisen als Luftlinie zwischen den Orten" },
          ]}
          value={mode}
          onPick={setMode}
        />
      </div>
      <p className="pd-tip" aria-live="polite">
        {hn ? (
          <>
            <b>{hn.label}</b>
            {hEdges.length > 0 && <>: {hEdges.map((e) => `${nodes[e.a === hover ? e.b : e.a].label} ${e.trips}×`).join(" · ")}</>}
          </>
        ) : (
          "Ort überfahren für Details"
        )}
      </p>
      <svg className="pd-map" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Pendelströme auf der Weltkarte" onMouseLeave={() => setHover(null)}>
        <rect width={W} height={H} className="pd-map__bg" />
        {tiles.map((t) => {
          const [tx, tz] = t.split("_").map(Number);
          return <image key={t} href={`${tileBase}/8_${t}?v=${v}`} x={X(tx * 4096)} y={Z(tz * 4096)} width={4096 * s} height={4096 * s} className="pd-map__tile" preserveAspectRatio="none" />;
        })}
        {mode === "wege"
          ? [...segs].reverse().map((g, i) => (
              <line
                key={i}
                x1={X(g[0])}
                y1={Z(g[1])}
                x2={X(g[2])}
                y2={Z(g[3])}
                className={`pd-seg${g[5] * 2 >= g[4] ? " is-nether" : ""}`}
                style={{ strokeWidth: 1 + Math.sqrt(g[4] / maxSeg) * 7, strokeOpacity: 0.35 + 0.65 * Math.sqrt(g[4] / maxSeg) }}
              />
            ))
          : edges.map((e) => {
              const A = nodes[e.a], B = nodes[e.b];
              const ax = X(A.x), az = Z(A.z), bx = X(B.x), bz = Z(B.z);
              const mx = (ax + bx) / 2 - (bz - az) * 0.15, mz = (az + bz) / 2 + (bx - ax) * 0.15;
              const on = hover === e.a || hover === e.b;
              return (
                <path
                  key={`${e.a}-${e.b}`}
                  d={`M${ax},${az} Q${mx},${mz} ${bx},${bz}`}
                  className={`pd-arc${e.nether * 2 >= e.trips ? " is-nether" : ""}${on ? " is-on" : hover !== null ? " is-off" : ""}`}
                  style={{ strokeWidth: 1.5 + Math.sqrt(e.trips / maxEdge) * 10 }}
                >
                  <title>{`${A.label} ↔ ${B.label}: ${e.trips} Reisen${e.nether ? `, ${e.nether} durch den Nether` : ""} – ${e.who.map(([p, n]) => `${names[p] ?? p} ${n}`).join(", ")}`}</title>
                </path>
              );
            })}
        {portals.map((o) => (
          <g key={`${o.x}|${o.z}`} className="pd-portal">
            <rect x={X(o.x) - 4} y={Z(o.z) - 6} width={8} height={12} rx={1} />
            <title>{`Nether-Portal ${o.label}: ${o.uses}× benutzt, ${o.players} Spieler`}</title>
          </g>
        ))}
        {shown.map((i) => {
          const n = nodes[i];
          const cx = X(n.x), cz = Z(n.z);
          const l = labels.get(i);
          return (
            <g key={i} className={`pd-node is-${n.kind}${hover === i ? " is-on" : ""}`} onMouseEnter={() => setHover(i)}>
              {n.heads.length ? (
                n.heads.map((h, k) => (
                  <image key={h.id} href={headUrl(h.uuid ?? undefined, 32, h.id)} x={cx - HEAD / 2 + k * 8} y={cz - HEAD / 2 - k * 4} width={HEAD} height={HEAD} className="pd-head" />
                ))
              ) : n.kind === "stop" ? (
                <rect x={cx - 5} y={cz - 5} width={10} height={10} />
              ) : (
                <circle cx={cx} cy={cz} r={n.kind === "hot" ? 8 : 6} />
              )}
              <title>{n.label}</title>
              {(l || hover === i) && (
                <text x={l?.x ?? cx + 13} y={l?.y ?? cz + 4} textAnchor={l?.anchor ?? "start"}>
                  {n.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <ul className="pd-legend" aria-label="Legende">
        <li><i className="pd-k" /> Oberwelt</li>
        <li><i className="pd-k is-nether" /> durch den Nether (×8)</li>
        <li><i className="pd-k pd-k--portal" /> Nether-Portal</li>
        <li><i className="pd-k pd-k--hot" /> Platz vieler Spieler</li>
        <li><i className="pd-k pd-k--stop" /> Halt unterwegs</li>
        <li>Dicke = Anzahl Reisen</li>
      </ul>
    </div>
  );
}
