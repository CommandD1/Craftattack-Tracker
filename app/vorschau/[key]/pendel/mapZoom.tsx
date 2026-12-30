"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

/**
 * Zoom und Verschieben für die SVG-Karten der Vorschau (Pendel, Trampelpfade): Mausrad um den Zeiger (ganz
 * herausgezoomt scrollt es die Seite weiter), Doppelklick, Ziehen, Knöpfe. `unit` = viewBox-Einheiten je
 * Bildschirmpixel: Köpfe, Symbole und Schrift damit malnehmen, dann bleiben sie auf jeder Bildschirmbreite gleich groß.
 */
const K_MAX = 24;
export interface Zoom {
  k: number;
  ox: number;
  oy: number;
}
export const Z0: Zoom = { k: 1, ox: 0, oy: 0 };

type Pt = { clientX: number; clientY: number; target: EventTarget };

export function useMapZoom(W: number, H: number, opts: { onPoint?: (e: Pt) => void; onDrag?: () => void } = {}) {
  const [zoom, setZoom] = useState<Zoom>(Z0);
  const [unit, setUnit] = useState(1);
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomRef = useRef(zoom);
  const optsRef = useRef(opts);
  const drag = useRef<{ x: number; y: number; z: Zoom; moved: boolean } | null>(null);
  useEffect(() => {
    zoomRef.current = zoom;
    optsRef.current = opts;
  });

  const clampZoom = (k: number, ox: number, oy: number): Zoom => {
    const kk = Math.max(1, Math.min(K_MAX, k));
    return { k: kk, ox: Math.max(0, Math.min(W - W / kk, ox)), oy: Math.max(0, Math.min(H - H / kk, oy)) };
  };
  const toSvg = (cx: number, cy: number) => {
    const m = svgRef.current?.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };
  const zoomAt = (z: Zoom, f: number, px: number, py: number) => {
    const k = Math.max(1, Math.min(K_MAX, z.k * f));
    return clampZoom(k, px / z.k + z.ox - px / k, py / z.k + z.oy - py / k);
  };

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      const a = svg.getScreenCTM()?.a;
      if (a) setUnit(1 / a);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(svg);
    measure();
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
    return () => {
      ro.disconnect();
      svg.removeEventListener("wheel", onWheel);
    };
    // W/H fest je Karte; toSvg/zoomAt lesen nur Refs und W/H
  }, [W, H]); // eslint-disable-line react-hooks/exhaustive-deps

  const handlers = {
    onPointerDown: (e: ReactPointerEvent<SVGSVGElement>) => {
      if (e.pointerType === "touch") optsRef.current.onPoint?.(e);
      if (e.button !== 0 || (e.pointerType === "touch" && zoom.k <= 1)) return;
      drag.current = { x: e.clientX, y: e.clientY, z: zoom, moved: false };
    },
    onPointerMove: (e: ReactPointerEvent<SVGSVGElement>) => {
      const d = drag.current;
      if (!d || !d.moved) optsRef.current.onPoint?.(e);
      if (!d) return;
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
      const a = toSvg(d.x, d.y), b = toSvg(e.clientX, e.clientY);
      if (!a || !b) return;
      if (!d.moved) e.currentTarget.setPointerCapture(e.pointerId);
      d.moved = true;
      optsRef.current.onDrag?.();
      setZoom(clampZoom(d.z.k, d.z.ox - (b.x - a.x) / d.z.k, d.z.oy - (b.y - a.y) / d.z.k));
    },
    onPointerUp: () => {
      drag.current = null;
    },
    onPointerCancel: () => {
      drag.current = null;
    },
    onDoubleClick: (e: React.MouseEvent<SVGSVGElement>) => {
      const p = toSvg(e.clientX, e.clientY);
      if (p) setZoom((z) => zoomAt(z, e.shiftKey ? 0.5 : 2, p.x, p.y));
    },
  };
  return {
    zoom,
    unit,
    svgRef,
    handlers,
    /** viewBox-Punkt der Grundansicht → Punkt im aktuellen Ausschnitt */
    P: (x: number, y: number): [number, number] => [(x - zoom.ox) * zoom.k, (y - zoom.oy) * zoom.k],
    transform: `translate(${-zoom.ox * zoom.k} ${-zoom.oy * zoom.k}) scale(${zoom.k})`,
    zoomBy: (f: number) => setZoom((z) => zoomAt(z, f, W / 2, H / 2)),
    /** viewBox-Punkt (x, y) mittig mit Zoom k zeigen; h = Höhe der Karte, falls sie gleich wechselt */
    focus: (x: number, y: number, k: number, h = H) => {
      const kk = Math.max(1, Math.min(K_MAX, k));
      setZoom({ k: kk, ox: Math.max(0, Math.min(W - W / kk, x - W / (2 * kk))), oy: Math.max(0, Math.min(h - h / kk, y - h / (2 * kk))) });
    },
    reset: () => setZoom(Z0),
  };
}

export function ZoomButtons({ k, zoomBy, reset }: { k: number; zoomBy: (f: number) => void; reset: () => void }) {
  return (
    <div className="pd-zoom" role="group" aria-label="Zoom">
      <button type="button" className="btn btn--small" onClick={() => zoomBy(2)} title="Hineinzoomen (oder Mausrad, Doppelklick)">
        +
      </button>
      <button type="button" className="btn btn--small" onClick={() => zoomBy(0.5)} disabled={k <= 1} title="Herauszoomen">
        −
      </button>
      <button type="button" className="btn btn--small" onClick={reset} disabled={k <= 1} title="Ganze Karte">
        Ganze Karte
      </button>
      <span className="pd-zoom__k">{k > 1 ? `×${k.toFixed(1).replace(".", ",")}` : "Mausrad zoomt, ziehen verschiebt"}</span>
    </div>
  );
}
