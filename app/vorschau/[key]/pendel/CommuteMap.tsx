"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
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
type Mode = "wege" | "luft";
const K_MAX = 16;
/** Ausschnitt: Vergrößerung k, linke obere Ecke (ox, oy) in Kartenpunkten der Grundansicht */
interface Zoom {
  k: number;
  ox: number;
  oy: number;
}
const Z0: Zoom = { k: 1, ox: 0, oy: 0 };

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
    return { shown, s, H, X, Z, load };
  }, [nodes, edges]);
  const { shown, s, H, X, Z, load } = view;
  const stageRef = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ key: string; x: number; y: number; left: boolean } | null>(null);
  const [zoom, setZoom] = useState<Zoom>(Z0);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; z: Zoom; moved: boolean } | null>(null);
  // Bildschirmpunkt (viewBox) eines Weltpunkts im aktuellen Ausschnitt
  const PX = (x: number) => (X(x) - zoom.ox) * zoom.k, PZ = (z: number) => (Z(z) - zoom.oy) * zoom.k;
  const clampZoom = (k: number, ox: number, oy: number): Zoom => {
    const kk = Math.max(1, Math.min(K_MAX, k));
    return { k: kk, ox: Math.max(0, Math.min(W - W / kk, ox)), oy: Math.max(0, Math.min(H - H / kk, oy)) };
  };
  /** Bildschirm → viewBox-Punkt */
  const toSvg = (cx: number, cy: number) => {
    const svg = svgRef.current, m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const p = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };
  const zoomAt = (z: Zoom, f: number, px: number, py: number) => {
    const k = Math.max(1, Math.min(K_MAX, z.k * f));
    const bx = px / z.k + z.ox, by = py / z.k + z.oy;
    return clampZoom(k, bx - px / k, by - py / k);
  };
  // Mausrad zoomt um den Zeiger; ganz herausgezoomt scrollt es weiter die Seite
  const zoomRef = useRef(zoom);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      const z = zoomRef.current;
      if (e.deltaY > 0 && z.k <= 1) return;
      const p = toSvg(e.clientX, e.clientY);
      if (!p) return;
      e.preventDefault();
      const next = zoomAt(z, Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0018)), p.x, p.y);
      zoomRef.current = next;
      setZoom(next);
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  });
  const onDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "touch") pointTip(e);
    if (e.button !== 0 || (e.pointerType === "touch" && zoom.k <= 1)) return;
    drag.current = { x: e.clientX, y: e.clientY, z: zoom, moved: false };
  };
  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || !d.moved) pointTip(e);
    if (!d) return;
    const a = toSvg(d.x, d.y), b = toSvg(e.clientX, e.clientY);
    if (!a || !b) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
    if (!d.moved) e.currentTarget.setPointerCapture(e.pointerId);
    d.moved = true;
    setTip(null);
    setZoom(clampZoom(d.z.k, d.z.ox - (b.x - a.x) / d.z.k, d.z.oy - (b.y - a.y) / d.z.k));
  };
  const onUp = () => {
    drag.current = null;
  };
  const zoomBtn = (f: number) => setZoom((z) => zoomAt(z, f, W / 2, view.H / 2));
  const maxSeg = Math.max(1, ...segs.map((g) => g[4]));
  const maxEdge = Math.max(1, ...edges.map((e) => e.trips));

  const hover = tip?.key.startsWith("n:") ? Number(tip.key.slice(2)) : null;
  // Tooltip: was unter dem Zeiger liegt (data-tip am Element), Lage relativ zur Karte
  const pointTip = (e: { clientX: number; clientY: number; target: EventTarget }) => {
    const el = e.target instanceof Element ? e.target.closest("[data-tip]") : null;
    const box = stageRef.current?.getBoundingClientRect();
    if (!el || !box) return setTip(null);
    setTip({ key: el.getAttribute("data-tip")!, x: e.clientX - box.left, y: e.clientY - box.top, left: e.clientX - box.left > box.width * 0.6 });
  };
  const tipBody = (key: string) => {
    const [t, raw] = key.split(":"), i = Number(raw);
    if (t === "n") {
      const n = nodes[i], es = edges.filter((e) => e.a === i || e.b === i).sort((x, y) => y.trips - x.trips);
      return (
        <>
          <b>{n.label}</b>
          <small>{n.kind === "base" ? "Basis" : n.kind === "hot" ? "Platz vieler Spieler" : "Halt unterwegs"}{load.get(i) ? ` · ${load.get(i)} Reisen` : ""}</small>
          {es.slice(0, 5).map((e) => (
            <span key={`${e.a}-${e.b}`}>
              ↔ {nodes[e.a === i ? e.b : e.a].label} <em>{e.trips}×</em>
            </span>
          ))}
        </>
      );
    }
    if (t === "e") {
      const e = edges[i];
      return (
        <>
          <b>{nodes[e.a].label} ↔ {nodes[e.b].label}</b>
          <small>{e.trips} Reisen{e.nether ? `, ${e.nether} durch den Nether` : ""}</small>
          {e.who.slice(0, 5).map(([p, c]) => (
            <span key={p}>
              {names[p] ?? p} <em>{c}×</em>
            </span>
          ))}
        </>
      );
    }
    if (t === "p") {
      const o = portals[i];
      return (
        <>
          <b>Nether-Portal {o.label}</b>
          <small>{o.uses}× benutzt · {o.players} Spieler</small>
        </>
      );
    }
    const g = segs[i];
    return g ? (
      <>
        <b>{g[4]} Reisen hier entlang</b>
        {g[5] > 0 && <small>{g[5]} davon im Nether</small>}
      </>
    ) : null;
  };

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
        <div className="pd-zoom" role="group" aria-label="Zoom">
          <button type="button" className="btn btn--small" onClick={() => zoomBtn(2)} title="Hineinzoomen (oder Mausrad, Doppelklick)">
            +
          </button>
          <button type="button" className="btn btn--small" onClick={() => zoomBtn(0.5)} disabled={zoom.k <= 1} title="Herauszoomen">
            −
          </button>
          <button type="button" className="btn btn--small" onClick={() => setZoom(Z0)} disabled={zoom.k <= 1} title="Ganze Karte">
            Ganze Karte
          </button>
          <span className="pd-zoom__k">{zoom.k > 1 ? `×${zoom.k.toFixed(1).replace(".", ",")}` : "Mausrad zoomt, ziehen verschiebt"}</span>
        </div>
      </div>
      <div className="pd-stage" ref={stageRef}>
      <svg
        ref={svgRef}
        className={`pd-map${zoom.k > 1 ? " is-zoomed" : ""}`}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Pendelströme auf der Weltkarte"
        onMouseLeave={() => setTip(null)}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={(e) => {
          const p = toSvg(e.clientX, e.clientY);
          if (p) setZoom((z) => zoomAt(z, e.shiftKey ? 0.5 : 2, p.x, p.y));
        }}
      >
        <rect width={W} height={H} className="pd-map__bg" />
        <g transform={`translate(${-zoom.ox * zoom.k} ${-zoom.oy * zoom.k}) scale(${zoom.k})`}>
        {tiles.map((t) => {
          const [tx, tz] = t.split("_").map(Number);
          return <image key={t} href={`${tileBase}/8_${t}?v=${v}`} x={X(tx * 4096)} y={Z(tz * 4096)} width={4096 * s} height={4096 * s} className="pd-map__tile" preserveAspectRatio="none" />;
        })}
        {mode === "wege"
          ? segs.map((g, i) => ({ g, i })).reverse().map(({ g, i }) => (
              <line
                key={i}
                data-tip={`s:${i}`}
                x1={X(g[0])}
                y1={Z(g[1])}
                x2={X(g[2])}
                y2={Z(g[3])}
                className={`pd-seg${g[5] * 2 >= g[4] ? " is-nether" : ""}`}
                style={{ strokeWidth: 1 + Math.sqrt(g[4] / maxSeg) * 7, strokeOpacity: 0.35 + 0.65 * Math.sqrt(g[4] / maxSeg) }}
              />
            ))
          : edges.map((e, ei) => {
              const A = nodes[e.a], B = nodes[e.b];
              const ax = X(A.x), az = Z(A.z), bx = X(B.x), bz = Z(B.z);
              const mx = (ax + bx) / 2 - (bz - az) * 0.15, mz = (az + bz) / 2 + (bx - ax) * 0.15;
              const on = hover === e.a || hover === e.b;
              return (
                <path
                  key={`${e.a}-${e.b}`}
                  data-tip={`e:${ei}`}
                  d={`M${ax},${az} Q${mx},${mz} ${bx},${bz}`}
                  className={`pd-arc${e.nether * 2 >= e.trips ? " is-nether" : ""}${on ? " is-on" : hover !== null ? " is-off" : ""}`}
                  style={{ strokeWidth: 1.5 + Math.sqrt(e.trips / maxEdge) * 10 }}
                />
              );
            })}
        </g>
        {portals.map((o, pi) => (
          <g key={`${o.x}|${o.z}`} className="pd-portal" data-tip={`p:${pi}`}>
            <rect x={PX(o.x) - 4} y={PZ(o.z) - 6} width={8} height={12} rx={1} />
          </g>
        ))}
        {shown.map((i) => {
          const n = nodes[i];
          const cx = PX(n.x), cz = PZ(n.z);
          if (cx < -30 || cx > W + 30 || cz < -30 || cz > H + 30) return null;
          return (
            <g key={i} className={`pd-node is-${n.kind}${hover === i ? " is-on" : ""}`} data-tip={`n:${i}`}>
              {n.heads.length ? (
                n.heads.map((h, k) => (
                  <image key={h.id} href={headUrl(h.uuid ?? undefined, 32, h.id)} x={cx - HEAD / 2 + k * 8} y={cz - HEAD / 2 - k * 4} width={HEAD} height={HEAD} className="pd-head" />
                ))
              ) : n.kind === "stop" ? (
                <rect x={cx - 5} y={cz - 5} width={10} height={10} />
              ) : (
                <circle cx={cx} cy={cz} r={n.kind === "hot" ? 8 : 6} />
              )}
            </g>
          );
        })}
      </svg>
      {tip && (
        <div className={`pd-tipbox${tip.left ? " is-left" : ""}`} style={{ left: tip.x, top: tip.y }} role="tooltip">
          {tipBody(tip.key)}
        </div>
      )}
      </div>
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
