"use client";

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type PointerEvent } from "react";
import { Move, ZoomIn } from "lucide-react";
import { grid, world, type View, type WorldTiles } from "@/app/weltkarte/worldDraw";
import type { TerritoryData } from "@/lib/preview/territories";

/**
 * Gebiete der Spieler über der rekonstruierten Oberwelt; dazu die vor dem Start eingezeichneten Bauplätze (umschaltbar).
 */
const clampK = (k: number) => Math.max(0.02, Math.min(6, k));
/** Farbe je Spieler (stabil aus der ID) */
export function hueOf(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 360;
}
export function inClaim(c: { k: string; x0: number; z0: number; x1: number; z1: number }, x: number, z: number) {
  if (c.k === "b") return x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1;
  const cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2, rx = (c.x1 - c.x0) / 2, rz = (c.z1 - c.z0) / 2;
  return ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2 <= 1;
}
const PLACE = { o: "#ffffff", e: "#ffd966", n: "#ff9b9b" } as Record<string, string>;

export function TerritoryMap({ data, names, world: w }: { data: TerritoryData; names: Record<string, string>; world: { one: string[]; eight: string[]; base: string } | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ x: 700, z: -300, k: 0.15 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(false);
  const frame = useRef(0);
  const [showTerr, setShowTerr] = useState(true);
  const [showClaims, setShowClaims] = useState(false);
  const [showWorld, setShowWorld] = useState(true);
  const [hover, setHover] = useState<string | null>(null);
  const tiles = useMemo<WorldTiles | null>(() => (w && (w.one.length || w.eight.length) ? { one: new Set(w.one), eight: new Set(w.eight), href: (l, x, z) => `${w.base}/${l}_${x}_${z}` } : null), [w]);
  const owner = useMemo(() => new Map(data.cells.map(([x, z, p]) => [`${x},${z}`, p])), [data.cells]);
  // Beschriftung: je Spieler das größte Gebiet groß, weitere klein
  const labels = useMemo(() => {
    const best = new Map<string, number>();
    for (const r of data.regions) best.set(r.p, Math.max(best.get(r.p) ?? 0, r.pts));
    return data.regions.filter((r) => r.pts >= 60).map((r) => ({ ...r, main: best.get(r.p) === r.pts }));
  }, [data.regions]);
  const name = useCallback((id: string) => names[id] ?? id, [names]);

  const repaintRef = useRef<() => void>(() => {});
  const repaint = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(() => repaintRef.current());
  }, []);
  const paint = useEffectEvent(() => {
    frame.current = 0;
    const c = canvas.current;
    if (!c) return;
    const r = window.devicePixelRatio || 1, cw = c.clientWidth, ch = c.clientHeight;
    if (c.width !== Math.round(cw * r) || c.height !== Math.round(ch * r)) [c.width, c.height] = [Math.round(cw * r), Math.round(ch * r)];
    const g = c.getContext("2d");
    if (!g) return;
    g.setTransform(r, 0, 0, r, 0, 0);
    g.fillStyle = "#14111c";
    g.fillRect(0, 0, cw, ch);
    const v = view.current, X = (x: number) => (x - v.x) * v.k + cw / 2, Z = (z: number) => (z - v.z) * v.k + ch / 2;
    if (tiles && showWorld) {
      world(g, tiles, v, cw, ch, repaint);
      g.fillStyle = "rgb(20 17 28 / 0.35)";
      g.fillRect(0, 0, cw, ch);
    }
    const text = (t: string, x: number, y: number, size: number, col: string, weight = 600, align: CanvasTextAlign = "center") => {
      g.font = `${weight} ${size}px system-ui, sans-serif`;
      g.textAlign = align;
      g.lineJoin = "round";
      g.lineWidth = 4;
      g.strokeStyle = "rgb(0 0 0 / 0.85)";
      g.strokeText(t, x, y);
      g.fillStyle = col;
      g.fillText(t, x, y);
    };
    // Viertel (gestrichelt), nur weit weg beschriftet
    g.setLineDash([7, 5]);
    g.lineWidth = 1.5;
    g.strokeStyle = "rgb(255 255 255 / 0.45)";
    for (const [, x0, z0, x1, z1] of data.viertel) g.strokeRect(X(x0), Z(z0), (x1 - x0) * v.k, (z1 - z0) * v.k);
    g.setLineDash([]);
    if (showTerr) {
      const s = data.cell * v.k;
      for (const [x, z, p] of data.cells) {
        const px = X(x), pz = Z(z);
        if (px + s < 0 || pz + s < 0 || px > cw || pz > ch) continue;
        const h = hueOf(p);
        g.fillStyle = `hsl(${h} 85% 55% / ${hover === p ? 0.75 : 0.45})`;
        g.fillRect(px, pz, s, s);
        if (s > 6) {
          g.strokeStyle = `hsl(${h} 90% 65% / 0.9)`;
          g.lineWidth = 1;
          g.strokeRect(px + 0.5, pz + 0.5, s - 1, s - 1);
        }
      }
    }
    if (showClaims) {
      g.lineWidth = 2.5;
      for (const c of data.claims) {
        g.strokeStyle = hover === `c:${c.n}` ? "#fff" : "#ff3b3b";
        g.fillStyle = hover === `c:${c.n}` ? "rgb(255 59 59 / 0.25)" : "rgb(255 59 59 / 0.08)";
        g.beginPath();
        if (c.k === "b") g.rect(X(c.x0), Z(c.z0), (c.x1 - c.x0) * v.k, (c.z1 - c.z0) * v.k);
        else g.ellipse(X((c.x0 + c.x1) / 2), Z((c.z0 + c.z1) / 2), ((c.x1 - c.x0) / 2) * v.k, ((c.z1 - c.z0) / 2) * v.k, 0, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
      for (const c of data.claims) if ((c.x1 - c.x0) * v.k > 60) text(c.n, X((c.x0 + c.x1) / 2), Z((c.z0 + c.z1) / 2) + 4, 12, "#ffb3b3", 700);
    }
    if (showTerr) for (const l of labels) if ((l.main && v.k >= 0.1) || v.k > 0.3) text(name(l.p), X(l.x), Z(l.z) + 5, l.main ? 14 : 11, `hsl(${hueOf(l.p)} 90% 78%)`, l.main ? 700 : 500);
    for (const [n, x, z, k] of data.places) {
      g.beginPath();
      g.arc(X(x), Z(z), 3.5, 0, Math.PI * 2);
      g.fillStyle = PLACE[k] ?? "#fff";
      g.fill();
      if (v.k > 0.25) text(n, X(x), Z(z) - 8, 11, PLACE[k] ?? "#fff", 600);
    }
    if (v.k < 0.1 || (!showTerr && !showClaims)) for (const [n, x0, z0] of data.viertel) text(n, X(x0) + 4, Z(z0) + 15, 13, "#e8f0ff", 700, "left");
    grid(g, v, cw, ch);
  });
  useEffect(() => {
    repaintRef.current = () => paint();
  }, []);
  useEffect(repaint, [showTerr, showClaims, showWorld, hover, repaint]);

  // Startansicht: die Viertel (ohne einzelne Felder weit draußen)
  useEffect(() => {
    const c = canvas.current;
    if (c && data.viertel.length) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [, a, b, cc, d] of data.viertel) [x0, z0, x1, z1] = [Math.min(x0, a), Math.min(z0, b), Math.max(x1, cc), Math.max(z1, d)];
      view.current = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, k: clampK(Math.min(c.clientWidth / (x1 - x0 + 300), c.clientHeight / (z1 - z0 + 300))) };
    }
    repaint();
  }, [data.viertel, repaint]);

  const zoom = useCallback(
    (f: number, px?: number, py?: number) => {
      const c = canvas.current;
      if (!c) return;
      const v = view.current, dx = (px ?? c.clientWidth / 2) - c.clientWidth / 2, dy = (py ?? c.clientHeight / 2) - c.clientHeight / 2;
      const k = clampK(v.k * f);
      view.current = { x: v.x + dx / v.k - dx / k, z: v.z + dy / v.k - dy / k, k };
      repaint();
    },
    [repaint],
  );
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoom(Math.exp(-e.deltaY * 0.004), e.offsetX, e.offsetY);
    };
    c.addEventListener("wheel", wheel, { passive: false });
    const size = new ResizeObserver(repaint);
    size.observe(c);
    return () => {
      c.removeEventListener("wheel", wheel);
      size.disconnect();
    };
  }, [repaint, zoom]);

  const at = (e: PointerEvent<HTMLCanvasElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  };
  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    if (!pointers.current.size) moved.current = false;
    pointers.current.set(e.pointerId, at(e));
  };
  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = at(e), old = pointers.current.get(e.pointerId), c = e.currentTarget, v = view.current;
    if (!old) {
      const x = v.x + (p.x - c.clientWidth / 2) / v.k, z = v.z + (p.y - c.clientHeight / 2) / v.k;
      const cl = showClaims ? data.claims.find((k) => inClaim(k, x, z)) : undefined;
      const own = showTerr ? owner.get(`${Math.floor(x / data.cell) * data.cell},${Math.floor(z / data.cell) * data.cell}`) : undefined;
      setHover(own ?? (cl ? `c:${cl.n}` : null));
      return;
    }
    if (!moved.current && Math.hypot(p.x - old.x, p.y - old.y) < 4) return;
    moved.current = true;
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const a = Math.hypot(old.x - other.x, old.y - other.y), b = Math.hypot(p.x - other.x, p.y - other.y);
      view.current = { ...v, x: v.x - (p.x - old.x) / 2 / v.k, z: v.z - (p.y - old.y) / 2 / v.k };
      if (a > 0) zoom(b / a, (p.x + other.x) / 2, (p.y + other.y) / 2);
    } else view.current = { ...v, x: v.x - (p.x - old.x) / v.k, z: v.z - (p.y - old.y) / v.k };
    pointers.current.set(e.pointerId, p);
    repaint();
  };
  const onUp = (e: PointerEvent<HTMLCanvasElement>) => void pointers.current.delete(e.pointerId);
  const hoverClaim = hover?.startsWith("c:") ? data.claims.find((c) => `c:${c.n}` === hover) : undefined;
  const hoverRegion = hover && !hoverClaim ? data.regions.filter((r) => r.p === hover).sort((a, b) => b.pts - a.pts)[0] : undefined;

  return (
    <div className="wm">
      <div className="wm-bar">
        <div className="gb__seg" role="group" aria-label="Ebenen">
          <button type="button" aria-pressed={showTerr} onClick={() => setShowTerr(!showTerr)} title="Wo Spieler laut Koordinaten wohnen und bauen">Gebiete</button>
          <button type="button" aria-pressed={showClaims} onClick={() => setShowClaims(!showClaims)} title="Vor dem Start (10.10.) eingezeichnete Bauplätze">Geplant 10.10.</button>
          {tiles && (
            <button type="button" aria-pressed={showWorld} onClick={() => setShowWorld(!showWorld)}>Landschaft</button>
          )}
        </div>
        <div className="gb__seg" role="group" aria-label="Zoom">
          <button type="button" aria-label="Kleiner" onClick={() => zoom(1 / 1.6)}>−</button>
          <button type="button" aria-label="Größer" onClick={() => zoom(1.6)}>+</button>
        </div>
      </div>
      <div className="wm-map">
        <canvas ref={canvas} role="img" aria-label="Karte der Gebiete" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => setHover(null)} />
        <p className="wm-read" aria-hidden="true">
          {hoverClaim
            ? `Geplant: ${hoverClaim.n}${hoverClaim.real.length ? ` · tatsächlich: ${hoverClaim.real.slice(0, 3).map(([id]) => name(id)).join(", ")}` : " · blieb leer"}`
            : hoverRegion
              ? `${name(hoverRegion.p)} · ${hoverRegion.n} Felder · ${hoverRegion.days} Tage${hoverRegion.w.length ? ` · mit ${hoverRegion.w.map(([id]) => name(id)).join(", ")}` : ""}`
              : `${data.regions.length} Gebiete · ${new Set(data.cells.map(([, , p]) => p)).size} Spieler`}
        </p>
      </div>
      <p className="wm-hints">
        <span title="Ziehen verschiebt die Karte"><Move size={16} aria-hidden /> ziehen</span>
        <span title="Strg + Mausrad oder zwei Finger zoomen"><ZoomIn size={16} aria-hidden /> Strg + Rad</span>
      </p>
    </div>
  );
}
