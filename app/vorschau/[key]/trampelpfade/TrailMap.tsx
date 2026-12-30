"use client";

import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Seg } from "@/components/Seg";
import { headUrl } from "@/lib/ui/format";
import { dMonTimeFmt } from "@/lib/ui/dateFormats";
import type { Flight, SectionDetail, TrailLayer } from "@/lib/preview/trails";
import { linePoints } from "@/lib/preview/trailsShared";
import { useMapZoom, ZoomButtons } from "../pendel/mapZoom";
import { SectionPanel, type People } from "./SectionPanel";

export interface TrailBase {
  x: number;
  z: number;
  label: string;
  heads: { id: string; uuid: string | null }[];
}
export interface TrailPortal {
  /** Oberwelt-Koordinaten */
  x: number;
  z: number;
  /** Nether-Koordinaten */
  nx: number;
  nz: number;
  uses: number;
  players: number;
  label: string;
}

const W = 1400;
const HEAD = 18;
const STEPS = 6;
/** dunkles bis helles Gold: schwach bis stark begangen */
const COLORS = ["#7a6420", "#9c7f22", "#bf9a24", "#dcb22a", "#f5ca3a", "#fff0a8"];
const FLY = { spawn: "#ffcc33", own: "#5fb3ff" };
/** Abschnitt anklicken: höchstens so viele Bildschirmpixel daneben */
const PICK_PX = 10;
/** Zoom nach dem Sprung durchs Portal */
const PORTAL_K = 6;
type View = "ow" | "nether" | "fly";

/** Ausschnitt einer Ansicht: Blöcke → viewBox */
function geometry(L: TrailLayer | null, flights: Flight[]) {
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
  return { x0, z0, s, H: Math.round((z1 - z0) * s) };
}

/** Netherdecke: Übersicht (1 px je 8 Blöcke), beim Hineinzoomen die sichtbaren Kacheln in voller Schärfe */
function RoofTiles({ roof, X, Z, s, h, zoom }: { roof: { one: string[]; eight: string[]; v: number }; h: number; X: (x: number) => number; Z: (z: number) => number; s: number; zoom: { k: number; ox: number; oy: number } }) {
  const fine = zoom.k * s >= 0.5;
  const vx0 = zoom.ox, vy0 = zoom.oy, vx1 = zoom.ox + W / zoom.k, vy1 = zoom.oy + h / zoom.k;
  const tile = (lvl: 1 | 8, t: string) => {
    const [tx, tz] = t.split("_").map(Number), size = lvl === 1 ? 512 : 4096;
    const x = X(tx * size), y = Z(tz * size), w = size * s;
    if (lvl === 1 && (x + w < vx0 || x > vx1 || y + w < vy0 || y > vy1)) return null;
    return <image key={`${lvl}_${t}`} href={`/weltkarte/decke/${lvl}_${t}?v=${roof.v}`} x={x} y={y} width={w} height={w} className="pd-map__tile tp-roof" preserveAspectRatio="none" />;
  };
  return <g>{roof.eight.map((t) => tile(8, t))}{fine && roof.one.map((t) => tile(1, t))}</g>;
}

export function TrailMap(props: {
  g: number;
  ow: TrailLayer | null;
  nether: TrailLayer | null;
  flights: Flight[];
  portals: TrailPortal[];
  people: People;
  bases: TrailBase[];
  tiles: string[];
  tileBase: string;
  v: number;
  /** Netherdecke aus Minimap-Bildern (Kacheln unter /weltkarte/decke) */
  roof: { one: string[]; eight: string[]; v: number } | null;
}) {
  const { g, ow, nether, flights, portals, people, bases, tiles, tileBase, v, roof } = props;
  const [mode, setMode] = useState<View>(ow ? "ow" : nether ? "nether" : "fly");
  const layerOf = (m: View) => (m === "ow" ? ow : m === "nether" ? nether : null);
  const L = layerOf(mode);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);
  const [tip, setTip] = useState<{ key: string; x: number; y: number; left: boolean } | null>(null);
  const [pick, setPick] = useState<number>(-1);
  const [detail, setDetail] = useState<{ key: string; d: SectionDetail | null } | null>(null);

  const view = useMemo(() => {
    const geo = geometry(L, flights);
    // je Abschnitt ein Pfad in halben Zellen (relativ), Farbe und Dicke nach Spielern
    let range: [number, number][] = [];
    let lines: { d: string; pts: [number, number][] }[] = [];
    const paths: string[] = Array(STEPS).fill("");
    if (L) {
      const span = Math.max(1, L.maxPlayers - L.minPlayers);
      const step = (p: number) => Math.min(STEPS - 1, Math.floor(Math.sqrt(Math.max(0, p - L.minPlayers) / span) * STEPS));
      lines = L.lines.map((l) => {
        let d = `M${l[1]} ${l[2]}`;
        if (l.length > 3) d += `l${l.slice(3).join(" ")}`;
        paths[step(l[0])] += d;
        return { d, pts: linePoints(l) };
      });
      range = Array.from({ length: STEPS }, (_, b) => {
        const f = (k: number) => Math.round(L.minPlayers + (k / STEPS) ** 2 * span);
        return [f(b), b === STEPS - 1 ? L.maxPlayers : f(b + 1) - 1];
      });
    }
    return { ...geo, lines, paths, range };
  }, [L, flights]);
  const { x0, z0, s, H } = view;
  const X = (x: number) => (x - x0) * s, Z = (z: number) => (z - z0) * s;

  const pointTip = (e: { clientX: number; clientY: number; target: EventTarget }) => {
    const el = e.target instanceof Element ? e.target.closest("[data-tip]") : null;
    const box = stageRef.current?.getBoundingClientRect();
    if (!el || !box) return setTip(null);
    setTip({ key: el.getAttribute("data-tip")!, x: e.clientX - box.left, y: e.clientY - box.top, left: e.clientX - box.left > box.width * 0.6 });
  };
  const { zoom, unit: u, svgRef, handlers, transform, zoomBy, reset, focus } = useMapZoom(W, H, {
    onPoint: (e) => pointTip(e),
    onDrag: () => {
      dragged.current = true;
      setTip(null);
    },
  });
  const PX = (x: number) => (X(x) - zoom.ox) * zoom.k, PZ = (z: number) => (Z(z) - zoom.oy) * zoom.k;

  const pickKey = `${mode}:${pick}`;
  // Einzelheiten zum gewählten Abschnitt
  useEffect(() => {
    if (pick < 0 || mode === "fly") return;
    const ctl = new AbortController();
    fetch(`${window.location.pathname.replace(/\/$/, "")}/abschnitt`, { method: "POST", headers: { "content-type": "application/json" }, signal: ctl.signal, body: JSON.stringify({ dim: mode === "nether" ? 1 : 0, line: pick }) })
      .then((r) => (r.ok ? (r.json() as Promise<SectionDetail>) : null))
      .then((d) => setDetail({ key: pickKey, d }))
      .catch(() => {});
    return () => ctl.abort();
  }, [pick, mode, pickKey]);

  const switchTo = (m: View) => {
    setMode(m);
    setPick(-1);
    setTip(null);
    reset();
  };

  /** Klick: Portal → andere Dimension an dieser Stelle; sonst nächster Abschnitt */
  const onClick = (e: ReactMouseEvent<SVGSVGElement>) => {
    if (dragged.current) return;
    const el = e.target instanceof Element ? e.target.closest("[data-portal]") : null;
    if (el) {
      const o = portals[Number(el.getAttribute("data-portal"))];
      const to: View = mode === "nether" ? "ow" : "nether";
      const T = layerOf(to);
      if (!o || !T) return;
      const geo = geometry(T, flights);
      const [bx, bz] = to === "nether" ? [o.nx, o.nz] : [o.x, o.z];
      setMode(to);
      setPick(-1);
      setTip(null);
      focus((bx - geo.x0) * geo.s, (bz - geo.z0) * geo.s, PORTAL_K, geo.H);
      return;
    }
    if (!L) return;
    const m = svgRef.current?.getScreenCTM();
    if (!m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    // Grundansicht → Blöcke → Zellen
    const cx = ((p.x / zoom.k + zoom.ox) / s + x0) / g, cz = ((p.y / zoom.k + zoom.oy) / s + z0) / g;
    const tol = (PICK_PX * u) / zoom.k / s / g;
    let best = -1, bd = tol;
    view.lines.forEach((l, i) => {
      const q = l.pts;
      for (let k = 0; k < q.length; k++) {
        const [ax, az] = q[k], [bx, bz] = q[Math.min(k + 1, q.length - 1)];
        const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
        const t = len2 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cz - az) * dz) / len2)) : 0;
        const d = Math.hypot(cx - ax - t * dx, cz - az - t * dz);
        if (d < bd) [best, bd] = [i, d];
      }
    });
    setPick(best === pick ? -1 : best);
  };

  const tipBody = (key: string) => {
    const [t, raw] = key.split(":"), i = Number(raw);
    if (t === "b") {
      const [a, b] = view.range[i];
      return (
        <>
          <b>{a === b ? a : `${a}–${b}`} Spieler</b>
          <small>gingen hier oder direkt daneben entlang</small>
          <em>anklicken für Einzelheiten</em>
        </>
      );
    }
    if (t === "f") {
      const f = flights[i];
      return (
        <>
          <b>{people[f.player]?.name ?? f.player}</b>
          <small>
            {dMonTimeFmt.format(f.t * 1000)} · {f.len.toLocaleString("de-DE")} Blöcke
          </small>
          <em>{f.spawn ? "Spawn-Elytra" : "eigene Elytra"}</em>
        </>
      );
    }
    if (t === "p") {
      const o = portals[i];
      return (
        <>
          <b>Nether-Portal {o.label}</b>
          <small>
            {o.uses}× benutzt · {o.players} Spieler
          </small>
          <em>anklicken: {mode === "nether" ? "in die Oberwelt" : "in den Nether"}</em>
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
  const sel = pick >= 0 ? view.lines[pick] : null;
  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    dragged.current = false;
    handlers.onPointerDown(e);
  };
  return (
    <div className="pd">
      <div className="pd-bar">
        <Seg label="Ansicht" caption="Ansicht" items={items} value={mode} onPick={switchTo} />
        <ZoomButtons k={zoom.k} zoomBy={zoomBy} reset={reset} />
      </div>
      <div className="pd-stage" ref={stageRef}>
        <svg
          ref={svgRef}
          className={`pd-map${zoom.k > 1 ? " is-zoomed" : ""}${L ? " is-pick" : ""}${mode === "nether" ? " is-nether" : ""}`}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={mode === "fly" ? "Elytra-Flüge auf der Weltkarte" : "Trampelpfade auf der Weltkarte"}
          onMouseLeave={() => setTip(null)}
          {...handlers}
          onPointerDown={onPointerDown}
          onClick={onClick}
        >
          <rect width={W} height={H} className={`pd-map__bg${mode === "nether" ? " is-nether" : ""}`} />
          <g transform={transform}>
            {mode !== "nether" &&
              tiles.map((t) => {
                const [tx, tz] = t.split("_").map(Number);
                return <image key={t} href={`${tileBase}/8_${t}?v=${v}`} x={X(tx * 4096)} y={Z(tz * 4096)} width={4096 * s} height={4096 * s} className="pd-map__tile tp-tile" preserveAspectRatio="none" />;
              })}
            {mode === "nether" && roof && <RoofTiles roof={roof} X={X} Z={Z} s={s} h={H} zoom={zoom} />}
            {L && (
              <g transform={`translate(${X(0)} ${Z(0)}) scale(${(g * s) / 2})`}>
                {view.paths.map((d, b) => (d ? <path key={b} d={d} data-tip={`b:${b}`} className="tp-path" style={{ stroke: COLORS[b], strokeWidth: 1.4 + b * 0.8 }} /> : null))}
                {sel && <path d={sel.d} className="tp-path tp-sel" />}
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
          {mode !== "fly" &&
            portals.map((o, i) => {
              const cx = PX(mode === "nether" ? o.nx : o.x), cz = PZ(mode === "nether" ? o.nz : o.z);
              if (cx < -10 || cx > W + 10 || cz < -10 || cz > H + 10) return null;
              return (
                <g key={i} className="pd-portal tp-portal" data-tip={`p:${i}`} data-portal={i}>
                  <rect x={cx - 4 * u} y={cz - 6 * u} width={8 * u} height={12 * u} rx={u} style={{ strokeWidth: 1.5 * u }} />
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
            {portals.length > 0 && (
              <li>
                <i className="pd-k pd-k--portal" /> Portal (anklicken wechselt die Dimension)
              </li>
            )}
          </>
        )}
      </ul>
      {pick >= 0 && L && <SectionPanel d={detail?.key === pickKey ? detail.d : undefined} people={people} nether={mode === "nether"} onClose={() => setPick(-1)} />}
    </div>
  );
}
