"use client";

import { useMemo, useRef, useState } from "react";
import { Seg } from "@/components/Seg";
import { headUrl } from "@/lib/ui/format";
import type { TrailLayer } from "@/lib/preview/trails";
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
type Dim = "ow" | "nether";

export function TrailMap({ g, ow, nether, bases, tiles, tileBase, v }: { g: number; ow: TrailLayer | null; nether: TrailLayer | null; bases: TrailBase[]; tiles: string[]; tileBase: string; v: number }) {
  const [dim, setDim] = useState<Dim>(ow ? "ow" : "nether");
  const L = (dim === "ow" ? ow : nether)!;
  const stageRef = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ key: string; x: number; y: number; left: boolean } | null>(null);

  const view = useMemo(() => {
    const pad = 150;
    const [x0, z0, x1, z1] = [L.box[0] - pad, L.box[1] - pad, L.box[2] + pad, L.box[3] + pad];
    const s = W / (x1 - x0);
    const H = Math.round((z1 - z0) * s);
    // Läufe je Stärkestufe als ein Pfad (Rasterzellen, Mitte = +0,5)
    const d: string[][] = Array.from({ length: STEPS }, () => []);
    const step = (p: number) => Math.min(STEPS - 1, Math.floor(Math.sqrt((p - L.minPlayers) / Math.max(1, L.maxPlayers - L.minPlayers)) * STEPS));
    for (let i = 0; i < L.runs.length; i += 4) d[step(L.runs[i + 3])].push(`M${L.runs[i + 1] + 0.5} ${L.runs[i] + 0.5}h${L.runs[i + 2] - 1}`);
    const range = Array.from({ length: STEPS }, (_, b) => {
      const f = (k: number) => Math.round(L.minPlayers + (k / STEPS) ** 2 * (L.maxPlayers - L.minPlayers));
      return [f(b), b === STEPS - 1 ? L.maxPlayers : f(b + 1) - 1];
    });
    return { x0, z0, s, H, paths: d.map((x) => x.join("")), range };
  }, [L]);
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
    return <b>{bases[i]?.label}</b>;
  };

  return (
    <div className="pd">
      <div className="pd-bar">
        {ow && nether && (
          <Seg
            label="Dimension"
            caption="Dimension"
            items={[
              { key: "ow", label: "Oberwelt" },
              { key: "nether", label: "Nether", hint: "Nether-Koordinaten, nicht umgerechnet" },
            ]}
            value={dim}
            onPick={(k) => {
              setDim(k);
              reset();
              setTip(null);
            }}
          />
        )}
        <ZoomButtons k={zoom.k} zoomBy={zoomBy} reset={reset} />
      </div>
      <div className="pd-stage" ref={stageRef}>
        <svg ref={svgRef} className={`pd-map${zoom.k > 1 ? " is-zoomed" : ""}`} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Trampelpfade auf der Weltkarte" onMouseLeave={() => setTip(null)} {...handlers}>
          <rect width={W} height={H} className={`pd-map__bg${dim === "nether" ? " is-nether" : ""}`} />
          <g transform={transform}>
            {dim === "ow" &&
              tiles.map((t) => {
                const [tx, tz] = t.split("_").map(Number);
                return <image key={t} href={`${tileBase}/8_${t}?v=${v}`} x={X(tx * 4096)} y={Z(tz * 4096)} width={4096 * s} height={4096 * s} className="pd-map__tile tp-tile" preserveAspectRatio="none" />;
              })}
            <g transform={`translate(${X(0)} ${Z(0)}) scale(${g * s})`}>
              {view.paths.map((d, b) =>
                d ? <path key={b} d={d} data-tip={`b:${b}`} className="tp-path" style={{ stroke: COLORS[b], strokeWidth: 1.1 + b * 0.45 }} /> : null,
              )}
            </g>
          </g>
          {dim === "ow" &&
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
        {view.range.map(([a, b], i) => (
          <li key={i}>
            <i className="pd-k" style={{ background: COLORS[i], height: 3 + i * 2 }} /> {a === b ? a : `${a}–${b}`}
          </li>
        ))}
        <li>Spieler je Weg</li>
      </ul>
    </div>
  );
}
