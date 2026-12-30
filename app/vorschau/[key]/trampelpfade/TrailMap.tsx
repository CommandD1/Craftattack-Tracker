"use client";

import { useMemo, useRef, useState } from "react";
import { Seg } from "@/components/Seg";
import { headUrl } from "@/lib/ui/format";
import { dMonTimeFmt } from "@/lib/ui/dateFormats";
import type { Flight, TrailLayer } from "@/lib/preview/trails";
import { useMapZoom, ZoomButtons } from "../pendel/mapZoom";

export interface TrailBase {
  x: number;
  z: number;
  label: string;
  heads: { id: string; uuid: string | null }[];
}

const W = 1400;
const HEAD = 18;
const STEPS = 6;
/** dunkles bis helles Gold: schwach bis stark begangen */
const COLORS = ["#7a6420", "#9c7f22", "#bf9a24", "#dcb22a", "#f5ca3a", "#fff0a8"];
const FLY = { spawn: "#ffcc33", own: "#5fb3ff" };
type View = "ow" | "nether" | "fly";

export function TrailMap(props: {
  g: number;
  ow: TrailLayer | null;
  nether: TrailLayer | null;
  flights: Flight[];
  names: Record<string, string>;
  bases: TrailBase[];
  tiles: string[];
  tileBase: string;
  v: number;
}) {
  const { g, ow, nether, flights, names, bases, tiles, tileBase, v } = props;
  const [mode, setMode] = useState<View>(ow ? "ow" : nether ? "nether" : "fly");
  const L = mode === "ow" ? ow : mode === "nether" ? nether : null;
  const stageRef = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ key: string; x: number; y: number; left: boolean } | null>(null);

  const view = useMemo(() => {
    const pad = 150;
    let box: [number, number, number, number];
    if (L) box = L.box;
    else {
      // Flüge: 2.–98. Perzentil aller Punkte
      const xs: number[] = [], zs: number[] = [];
      for (const f of flights)
        for (let i = 0; i < f.pts.length; i += 2) {
          xs.push(f.pts[i]);
          zs.push(f.pts[i + 1]);
        }
      xs.sort((a, b) => a - b);
      zs.sort((a, b) => a - b);
      const q = (a: number[], f: number) => a[Math.floor(f * (a.length - 1))] ?? 0;
      box = [q(xs, 0.02), q(zs, 0.02), q(xs, 0.98), q(zs, 0.98)];
    }
    const [x0, z0, x1, z1] = [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad];
    const s = W / Math.max(1, x1 - x0);
    const H = Math.round((z1 - z0) * s);
    // Linien je Stärkestufe als ein Pfad (Zellen ·10), Stücke gleicher Stufe zusammenhängend
    const d: string[] = Array(STEPS).fill("");
    let range: [number, number][] = [];
    if (L) {
      const span = Math.max(1, L.maxPlayers - L.minPlayers);
      const step = (p: number) => Math.min(STEPS - 1, Math.floor(Math.sqrt(Math.max(0, p - L.minPlayers) / span) * STEPS));
      for (const l of L.lines) {
        let last = -1;
        for (let i = 3; i < l.length; i += 3) {
          const b = step((l[i - 1] + l[i + 2]) / 2);
          if (b !== last) d[b] += `M${l[i - 3]} ${l[i - 2]}`;
          d[b] += `L${l[i]} ${l[i + 1]}`;
          last = b;
        }
      }
      range = Array.from({ length: STEPS }, (_, b) => {
        const f = (k: number) => Math.round(L.minPlayers + (k / STEPS) ** 2 * span);
        return [f(b), b === STEPS - 1 ? L.maxPlayers : f(b + 1) - 1];
      });
    }
    return { x0, z0, s, H, paths: d, range };
  }, [L, flights]);
  const { x0, z0, s, H } = view;
  const X = (x: number) => (x - x0) * s, Z = (z: number) => (z - z0) * s;

  const pointTip = (e: { clientX: number; clientY: number; target: EventTarget }) => {
    const el = e.target instanceof Element ? e.target.closest("[data-tip]") : null;
    const box = stageRef.current?.getBoundingClientRect();
    if (!el || !box) return setTip(null);
    setTip({ key: el.getAttribute("data-tip")!, x: e.clientX - box.left, y: e.clientY - box.top, left: e.clientX - box.left > box.width * 0.6 });
  };
  const { zoom, unit: u, svgRef, handlers, transform, zoomBy, reset } = useMapZoom(W, H, { onPoint: (e) => pointTip(e), onDrag: () => setTip(null) });
  const PX = (x: number) => (X(x) - zoom.ox) * zoom.k, PZ = (z: number) => (Z(z) - zoom.oy) * zoom.k;

  const tipBody = (key: string) => {
    const [t, raw] = key.split(":"), i = Number(raw);
    if (t === "b") {
      const [a, b] = view.range[i];
      return (
        <>
          <b>{a === b ? a : `${a}–${b}`} Spieler</b>
          <small>gingen hier oder direkt daneben entlang</small>
        </>
      );
    }
    if (t === "f") {
      const f = flights[i];
      return (
        <>
          <b>{names[f.player] ?? f.player}</b>
          <small>
            {dMonTimeFmt.format(f.t * 1000)} · {f.len.toLocaleString("de-DE")} Blöcke
          </small>
          <em>{f.spawn ? "Spawn-Elytra" : "eigene Elytra"}</em>
        </>
      );
    }
    return <b>{bases[i]?.label}</b>;
  };

  const spawnN = flights.filter((f) => f.spawn).length;
  const items: { key: View; label: string; hint?: string }[] = [];
  if (ow) items.push({ key: "ow", label: "Wege" });
  if (nether) items.push({ key: "nether", label: "Nether", hint: "Nether-Koordinaten, nicht umgerechnet" });
  if (flights.length) items.push({ key: "fly", label: "Elytra-Flüge" });
  return (
    <div className="pd">
      <div className="pd-bar">
        <Seg
          label="Ansicht"
          caption="Ansicht"
          items={items}
          value={mode}
          onPick={(k) => {
            setMode(k);
            reset();
            setTip(null);
          }}
        />
        <ZoomButtons k={zoom.k} zoomBy={zoomBy} reset={reset} />
      </div>
      <div className="pd-stage" ref={stageRef}>
        <svg
          ref={svgRef}
          className={`pd-map${zoom.k > 1 ? " is-zoomed" : ""}`}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={mode === "fly" ? "Elytra-Flüge auf der Weltkarte" : "Trampelpfade auf der Weltkarte"}
          onMouseLeave={() => setTip(null)}
          {...handlers}
        >
          <rect width={W} height={H} className={`pd-map__bg${mode === "nether" ? " is-nether" : ""}`} />
          <g transform={transform}>
            {mode !== "nether" &&
              tiles.map((t) => {
                const [tx, tz] = t.split("_").map(Number);
                return <image key={t} href={`${tileBase}/8_${t}?v=${v}`} x={X(tx * 4096)} y={Z(tz * 4096)} width={4096 * s} height={4096 * s} className="pd-map__tile tp-tile" preserveAspectRatio="none" />;
              })}
            {L && (
              <g transform={`translate(${X(0)} ${Z(0)}) scale(${(g * s) / 10})`}>
                {view.paths.map((d, b) => (d ? <path key={b} d={d} data-tip={`b:${b}`} className="tp-path" style={{ stroke: COLORS[b], strokeWidth: 1.4 + b * 0.8 }} /> : null))}
              </g>
            )}
            {mode === "fly" &&
              flights.map((f, i) => {
                let d = "";
                for (let k = 0; k < f.pts.length; k += 2) d += `${k ? "L" : "M"}${X(f.pts[k]).toFixed(1)} ${Z(f.pts[k + 1]).toFixed(1)}`;
                return <path key={i} d={d} data-tip={`f:${i}`} className="tp-path tp-fly" style={{ stroke: f.spawn ? FLY.spawn : FLY.own }} />;
              })}
          </g>
          {mode === "fly" &&
            flights.map((f, i) => {
              // Landepunkt: Ende des Flugs
              const cx = PX(f.pts[f.pts.length - 2]), cz = PZ(f.pts[f.pts.length - 1]);
              if (cx < -10 || cx > W + 10 || cz < -10 || cz > H + 10) return null;
              return <circle key={i} cx={cx} cy={cz} r={2.5 * u} data-tip={`f:${i}`} className="tp-land" style={{ fill: f.spawn ? FLY.spawn : FLY.own }} />;
            })}
          {mode === "ow" &&
            bases.map((n, i) => {
              const cx = PX(n.x), cz = PZ(n.z);
              if (cx < -30 || cx > W + 30 || cz < -30 || cz > H + 30) return null;
              return (
                <g key={i} className="pd-node is-base" data-tip={`n:${i}`}>
                  {n.heads.map((h, k) => (
                    <image key={h.id} href={headUrl(h.uuid ?? undefined, 32, h.id)} x={cx - (HEAD / 2 - k * 8) * u} y={cz - (HEAD / 2 + k * 4) * u} width={HEAD * u} height={HEAD * u} className="pd-head tp-head" />
                  ))}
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
        {mode === "fly" ? (
          <>
            <li>
              <i className="pd-k" style={{ background: FLY.spawn }} /> Spawn-Elytra ({spawnN})
            </li>
            <li>
              <i className="pd-k" style={{ background: FLY.own }} /> eigene Elytra ({flights.length - spawnN})
            </li>
            <li>
              <i className="pd-k pd-k--land" /> Landung
            </li>
          </>
        ) : (
          <>
            {view.range.map(([a, b], i) => (
              <li key={i}>
                <i className="pd-k" style={{ background: COLORS[i], height: 2 + i }} /> {a === b ? a : `${a}–${b}`}
              </li>
            ))}
            <li>Spieler je Weg</li>
          </>
        )}
      </ul>
    </div>
  );
}
