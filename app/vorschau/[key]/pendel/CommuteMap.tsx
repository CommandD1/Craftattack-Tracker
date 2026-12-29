"use client";

import { useMemo, useState } from "react";
import { PlayerSearch, type PickPlayer } from "@/components/PlayerSearch";

interface Node {
  x: number;
  z: number;
  owners: string[];
  players: number;
}
interface Edge {
  a: number;
  b: number;
  trips: number;
  nether: number;
  who: [string, number][];
}

const W = 1000;
/** Ohne Spielerwahl nur die häufigsten Wege */
const TOP = 60;
/** Beschriftet werden nur die Orte mit den meisten Wegen */
const LABELS = 22;

export function CommuteMap({ nodes, edges, names, tiles, tileBase, v, pick }: { nodes: Node[]; edges: Edge[]; names: Record<string, string>; tiles: string[]; tileBase: string; v: number; pick: PickPlayer[] }) {
  const [who, setWho] = useState("");
  const [hover, setHover] = useState<number | null>(null);
  const shown = useMemo(
    () =>
      edges
        .map((e) => {
          if (!who) return e;
          const n = e.who.find(([p]) => p === who)?.[1] ?? 0;
          return n ? { ...e, trips: n, nether: Math.round((e.nether / e.trips) * n) } : null;
        })
        .filter((e): e is Edge => !!e)
        .slice(0, who ? 200 : TOP),
    [edges, who],
  );
  // Ausschnitt: alle Orte mit Wegen, etwas Rand
  const used = new Set(shown.flatMap((e) => [e.a, e.b]));
  const pts = nodes.filter((_, i) => used.has(i));
  const xs = pts.map((n) => n.x), zs = pts.map((n) => n.z);
  const pad = 300;
  let x0 = Math.min(...xs, 0) - pad, x1 = Math.max(...xs, 0) + pad, z0 = Math.min(...zs, 0) - pad, z1 = Math.max(...zs, 0) + pad;
  if (!pts.length) [x0, x1, z0, z1] = [-1000, 1000, -1000, 1000];
  const s = W / (x1 - x0);
  const H = Math.round((z1 - z0) * s);
  const X = (x: number) => (x - x0) * s, Z = (z: number) => (z - z0) * s;
  const max = Math.max(1, ...shown.map((e) => e.trips));
  const label = (n: Node) => (n.owners.length ? n.owners.slice(0, 2).map((p) => names[p] ?? p).join(" & ") + (n.owners.length > 2 ? ` +${n.owners.length - 2}` : "") : Math.hypot(n.x, n.z) < 400 ? "Spawn" : `Treffpunkt ${n.x} / ${n.z}`);
  const h = hover !== null ? shown[hover] : null;
  const load = new Map<number, number>();
  for (const e of shown) for (const n of [e.a, e.b]) load.set(n, (load.get(n) ?? 0) + e.trips);
  const labelled = new Set([...load].sort((a, b) => b[1] - a[1]).slice(0, LABELS).map(([n]) => n));
  if (hover !== null && h) [h.a, h.b].forEach((n) => labelled.add(n));

  return (
    <div className="pd">
      <div className="pd-bar">
        <PlayerSearch players={pick} value={who} label="Spieler" placeholder="Spieler suchen …" empty={{ label: "Alle Spieler" }} onChange={setWho} />
      </div>
      <p className="pd-tip" aria-live="polite">
        {h ? (
          <>
            <b>{label(nodes[h.a])}</b> ↔ <b>{label(nodes[h.b])}</b>: {h.trips} Wege{h.nether ? `, ${h.nether} durch den Nether` : ""}
            {!who && ` – ${h.who.slice(0, 5).map(([p, n]) => `${names[p] ?? p} ${n}`).join(", ")}${h.who.length > 5 ? " …" : ""}`}
          </>
        ) : (
          "Linie antippen für Details"
        )}
      </p>
      <svg className="pd-map" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Pendelströme auf der Weltkarte" onMouseLeave={() => setHover(null)}>
        <rect width={W} height={H} className="pd-map__bg" />
        {tiles.map((t) => {
          const [tx, tz] = t.split("_").map(Number);
          return <image key={t} href={`${tileBase}/8_${t}?v=${v}`} x={X(tx * 4096)} y={Z(tz * 4096)} width={4096 * s} height={4096 * s} className="pd-map__tile" preserveAspectRatio="none" />;
        })}
        {shown.map((e, i) => {
          const A = nodes[e.a], B = nodes[e.b];
          const ax = X(A.x), az = Z(A.z), bx = X(B.x), bz = Z(B.z);
          // leicht gebogen, damit sich Hin- und Gegenlinien nicht decken
          const mx = (ax + bx) / 2 - (bz - az) * 0.15, mz = (az + bz) / 2 + (bx - ax) * 0.15;
          const nether = e.nether / e.trips >= 0.5;
          return (
            <path
              key={`${e.a}-${e.b}`}
              d={`M${ax},${az} Q${mx},${mz} ${bx},${bz}`}
              className={`pd-arc${nether ? " is-nether" : ""}${hover === i ? " is-on" : hover !== null ? " is-off" : ""}`}
              style={{ strokeWidth: 1.5 + Math.sqrt(e.trips / max) * 12 }}
              onMouseEnter={() => setHover(i)}
              onClick={() => setHover(i)}
            />
          );
        })}
        {nodes.map((n, i) =>
          used.has(i) ? (
            <g key={i} className={`pd-node${n.owners.length ? "" : " is-hot"}`}>
              <circle cx={X(n.x)} cy={Z(n.z)} r={n.owners.length ? 5 : 8} />
              <title>{label(n)}</title>
              {labelled.has(i) && (
                <text x={X(n.x) + 9} y={Z(n.z) + 4}>
                  {label(n)}
                </text>
              )}
            </g>
          ) : null,
        )}
      </svg>
      <ul className="pd-legend" aria-label="Legende">
        <li><i className="pd-k" /> Oberwelt</li>
        <li><i className="pd-k is-nether" /> meist durch den Nether</li>
        <li>Dicke = Anzahl Wege</li>
      </ul>
    </div>
  );
}
