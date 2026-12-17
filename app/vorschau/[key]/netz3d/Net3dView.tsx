"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { headUrl, num } from "@/lib/ui/format";
import type { Net3d } from "@/lib/preview/net3d";
import { ROLE_LABEL } from "@/lib/community/groups";

type V3 = [number, number, number];

/** Farben der Arten wie in components/ConnectionGraph.tsx */
const KIND_VAR: Record<string, string> = {
  raid: "--twitch",
  shared: "--diamond",
  costream: "--redstone",
  voice: "--amethyst",
  title: "--grass",
  msgs: "--gold",
  shelf: "--pink",
};

/** Fester Zufall, damit die Anordnung bei jedem Laden gleich ist */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Kräfte-Anordnung in 3D: Abstoßung aller Paare, Federn entlang der Verbindungen (stärker = kürzer) und ein Zug zur
 * Mitte der eigenen Gruppe. Gruppen-Mitten liegen anfangs gleichmäßig auf einer Kugel.
 */
function layout(data: Net3d): V3[] {
  const n = data.nodes.length;
  const rand = rng(14);
  const G = Math.max(1, data.groups.length);
  const R = 420;
  const centers: V3[] = Array.from({ length: G + 1 }, (_, i) => {
    if (i === G) return [0, 0, 0];
    const y = 1 - (2 * (i + 0.5)) / G;
    const r = Math.sqrt(1 - y * y);
    const phi = i * Math.PI * (3 - Math.sqrt(5));
    return [Math.cos(phi) * r * R, y * R, Math.sin(phi) * r * R];
  });
  const cOf = (i: number) => centers[data.nodes[i].g >= 0 ? data.nodes[i].g : G];
  const p: V3[] = data.nodes.map((_, i) => {
    const c = cOf(i);
    return [c[0] + (rand() - 0.5) * 120, c[1] + (rand() - 0.5) * 120, c[2] + (rand() - 0.5) * 120];
  });
  const maxW = Math.max(1, ...data.edges.map((e) => e[2]));
  // Verbindungen zwischen Gruppen ziehen schwächer, damit die Gruppen als eigene Wolken auseinanderliegen
  const springs = data.edges.map(([a, b, w]) => {
    const t = Math.log1p(w) / Math.log1p(maxW);
    const same = data.nodes[a].g >= 0 && data.nodes[a].g === data.nodes[b].g;
    return { a, b, k: (0.004 + 0.03 * t) * (same ? 1 : 0.2), len: (140 - 90 * t) * (same ? 1 : 1.8) };
  });
  const steps = 360;
  for (let it = 0; it < steps; it++) {
    const cool = 1 - it / steps;
    const f: V3[] = p.map(() => [0, 0, 0]);
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const dx = p[i][0] - p[j][0];
        const dy = p[i][1] - p[j][1];
        const dz = p[i][2] - p[j][2];
        const d2 = dx * dx + dy * dy + dz * dz + 25;
        const s = 1800 / d2 / Math.sqrt(d2);
        f[i][0] += dx * s;
        f[i][1] += dy * s;
        f[i][2] += dz * s;
        f[j][0] -= dx * s;
        f[j][1] -= dy * s;
        f[j][2] -= dz * s;
      }
    for (const { a, b, k, len } of springs) {
      const dx = p[b][0] - p[a][0];
      const dy = p[b][1] - p[a][1];
      const dz = p[b][2] - p[a][2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      const s = (k * (d - len)) / d;
      f[a][0] += dx * s;
      f[a][1] += dy * s;
      f[a][2] += dz * s;
      f[b][0] -= dx * s;
      f[b][1] -= dy * s;
      f[b][2] -= dz * s;
    }
    for (let i = 0; i < n; i++) {
      const c = cOf(i);
      const pull = data.nodes[i].g >= 0 ? 0.035 : 0.004;
      for (let d = 0; d < 3; d++) {
        f[i][d] += (c[d] - p[i][d]) * pull;
        const step = Math.max(-12, Math.min(12, f[i][d])) * (0.3 + cool);
        p[i][d] += step;
      }
    }
  }
  // Mittelpunkt in den Ursprung
  const m: V3 = [0, 0, 0];
  for (const q of p) for (let d = 0; d < 3; d++) m[d] += q[d] / Math.max(1, n);
  return p.map((q) => [q[0] - m[0], q[1] - m[1], q[2] - m[2]]);
}

export function Net3dView({ data }: { data: Net3d }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pos = useMemo(() => layout(data), [data]);
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const [group, setGroup] = useState<number | null>(null);
  const [showClouds, setShowClouds] = useState(true);
  const [showLines, setShowLines] = useState(true);
  const [spin, setSpin] = useState(true);
  const view = useRef({ yaw: 0.6, pitch: -0.25, dist: 900, drag: null as null | { x: number; y: number; moved: boolean } });
  const projected = useRef<{ x: number; y: number; r: number; i: number }[]>([]);
  const opts = useRef({ focus, group, showClouds, showLines, spin, hover: hover?.i ?? null });
  useEffect(() => {
    opts.current = { focus, group, showClouds, showLines, spin, hover: hover?.i ?? null };
  }, [focus, group, showClouds, showLines, spin, hover]);

  // Anfangs so weit weg, dass das ganze Netz die Fläche füllt
  const fitDist = useMemo(() => {
    // 90 % der Spieler im Bild, einzelne Ausreißer dürfen am Rand liegen
    const r = pos.map((q) => Math.hypot(q[0], q[1], q[2])).sort((x, y) => x - y);
    return 2.1 * Math.max(120, r[Math.floor(r.length * 0.9)] ?? 0);
  }, [pos]);
  useEffect(() => {
    view.current.dist = fitDist;
    const cv = canvas.current;
    if (!cv) return;
    // eigener Listener, weil React onWheel passiv ist und die Seite sonst mitscrollt
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      view.current.dist = Math.max(fitDist * 0.25, Math.min(fitDist * 2.5, view.current.dist * (e.deltaY > 0 ? 1.08 : 0.92)));
    };
    cv.addEventListener("wheel", onWheel, { passive: false });
    return () => cv.removeEventListener("wheel", onWheel);
  }, [fitDist]);

  // Köpfe einmal laden
  const heads = useMemo(() => {
    if (typeof window === "undefined") return [];
    return data.nodes.map((nd) => {
      const img = new Image();
      img.src = headUrl(nd.uuid, 64, nd.id);
      return img;
    });
  }, [data]);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const ctx = cv.getContext("2d")!;
    const css = getComputedStyle(document.documentElement);
    const col = (v: string) => css.getPropertyValue(v).trim() || "#888";
    const kindCol = Object.fromEntries(Object.entries(KIND_VAR).map(([k, v]) => [k, col(v)]));
    const groupCol = data.groups.map((g) => col(g.color));
    const ink = col("--ink") || "#1a1418";
    const maxW = Math.max(1, ...data.edges.map((e) => e[2]));
    const neighbours = new Map<number, Set<number>>();
    for (const [a, b] of data.edges) {
      (neighbours.get(a) ?? neighbours.set(a, new Set()).get(a)!).add(b);
      (neighbours.get(b) ?? neighbours.set(b, new Set()).get(b)!).add(a);
    }
    let raf = 0;
    let last = performance.now();

    const draw = (now: number) => {
      const o = opts.current;
      const v = view.current;
      if (o.spin && !v.drag) v.yaw += (now - last) * 0.00012;
      last = now;
      const dpr = window.devicePixelRatio || 1;
      const W = cv.clientWidth;
      const H = cv.clientHeight;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
        cv.width = Math.round(W * dpr);
        cv.height = Math.round(H * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const cy = Math.cos(v.yaw);
      const sy = Math.sin(v.yaw);
      const cp = Math.cos(v.pitch);
      const sp = Math.sin(v.pitch);
      const fl = Math.min(W, H) * 1.1;
      const proj = (q: V3) => {
        const x1 = q[0] * cy - q[2] * sy;
        const z1 = q[0] * sy + q[2] * cy;
        const y2 = q[1] * cp - z1 * sp;
        const z2 = q[1] * sp + z1 * cp;
        const s = fl / (z2 + v.dist);
        return { x: W / 2 + x1 * s, y: H / 2 + y2 * s, s, z: z2 };
      };
      const pts = pos.map(proj);
      const active = (i: number) => {
        if (o.focus !== null) return i === o.focus || !!neighbours.get(o.focus)?.has(i);
        if (o.group !== null) return data.nodes[i].g === o.group;
        return true;
      };

      // Gruppen-Wolken: weicher Fleck um die Mitglieder, nach Tiefe sortiert
      if (o.showClouds) {
        const clouds = data.groups.map((_, g) => {
          const ids = data.nodes.map((nd, i) => (nd.g === g ? i : -1)).filter((i) => i >= 0);
          const c: V3 = [0, 0, 0];
          for (const i of ids) for (let d = 0; d < 3; d++) c[d] += pos[i][d] / ids.length;
          const spread = Math.sqrt(ids.reduce((a, i) => a + (pos[i][0] - c[0]) ** 2 + (pos[i][1] - c[1]) ** 2 + (pos[i][2] - c[2]) ** 2, 0) / Math.max(1, ids.length));
          return { g, p: proj(c), r: spread * 1.35 + 30 };
        });
        clouds.sort((a, b) => b.p.z - a.p.z);
        for (const { g, p, r } of clouds) {
          const rr = r * p.s;
          const dim = o.group !== null && o.group !== g ? 0.25 : 1;
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rr);
          grad.addColorStop(0, groupCol[g]);
          grad.addColorStop(1, "transparent");
          ctx.globalAlpha = 0.4 * dim;
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, rr, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // Linien: die stärksten zuerst begrenzt, bei Auswahl alle des Spielers
      if (o.showLines || o.focus !== null) {
        const limit = o.focus !== null ? Infinity : 700;
        let drawn = 0;
        ctx.lineCap = "round";
        for (const [a, b, w, kind] of data.edges) {
          const mine = o.focus !== null && (a === o.focus || b === o.focus);
          if (o.focus !== null && !mine) continue;
          if (o.focus === null && o.group !== null && (data.nodes[a].g !== o.group || data.nodes[b].g !== o.group)) continue;
          if (drawn++ >= limit) break;
          const t = Math.log1p(w) / Math.log1p(maxW);
          const pa = pts[a];
          const pb = pts[b];
          const depth = Math.min(1, Math.max(0.25, ((pa.s + pb.s) / 2) * (v.dist / fl)));
          ctx.globalAlpha = (mine ? 0.35 + 0.6 * t : 0.06 + 0.5 * t) * depth;
          ctx.strokeStyle = kindCol[kind];
          ctx.lineWidth = (0.6 + 3.4 * t) * Math.sqrt((pa.s + pb.s) / 2 / (fl / v.dist));
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // Köpfe von hinten nach vorn
      const order = pts.map((p, i) => ({ ...p, i })).sort((a, b) => b.z - a.z);
      const hit: { x: number; y: number; r: number; i: number }[] = [];
      ctx.imageSmoothingEnabled = false;
      for (const p of order) {
        const nd = data.nodes[p.i];
        const lead = nd.role === "anfuehrer";
        const size = Math.max(6, (lead ? 30 : nd.role === "kern" ? 24 : 20) * p.s * (v.dist / fl));
        const on = active(p.i);
        ctx.globalAlpha = on ? 1 : 0.15;
        const x = p.x - size / 2;
        const y = p.y - size / 2;
        ctx.fillStyle = nd.g >= 0 ? groupCol[nd.g] : ink;
        ctx.fillRect(x - 2, y - 2, size + 4, size + 4);
        const img = heads[p.i];
        if (img?.complete && img.naturalWidth) ctx.drawImage(img, x, y, size, size);
        else {
          ctx.fillStyle = ink;
          ctx.fillRect(x, y, size, size);
        }
        if (p.i === o.hover || p.i === o.focus) {
          ctx.strokeStyle = ink;
          ctx.lineWidth = 2;
          ctx.strokeRect(x - 4, y - 4, size + 8, size + 8);
        }
        hit.push({ x: p.x, y: p.y, r: size / 2 + 3, i: p.i });
      }
      ctx.globalAlpha = 1;
      projected.current = hit.reverse();
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [data, pos, heads]);

  const pick = (e: React.PointerEvent | React.MouseEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const h = projected.current.find((p) => (p.x - x) ** 2 + (p.y - y) ** 2 <= p.r * p.r);
    return h ? { i: h.i, x, y } : null;
  };

  const sel = focus !== null ? data.nodes[focus] : null;
  const selLinks = useMemo(() => {
    if (focus === null) return [];
    return data.edges
      .filter(([a, b]) => a === focus || b === focus)
      .slice(0, 8)
      .map(([a, b, w]) => ({ other: data.nodes[a === focus ? b : a], w }));
  }, [data, focus]);

  return (
    <div className="n3">
      <div className="n3-bar">
        <label>
          <input type="checkbox" checked={showClouds} onChange={(e) => setShowClouds(e.target.checked)} /> Gruppen
        </label>
        <label>
          <input type="checkbox" checked={showLines} onChange={(e) => setShowLines(e.target.checked)} /> Linien
        </label>
        <label>
          <input type="checkbox" checked={spin} onChange={(e) => setSpin(e.target.checked)} /> Drehen
        </label>
        <span className="n3-hint" title="Ziehen = drehen, Mausrad = zoomen, Klick auf Kopf = Verbindungen zeigen">
          ?
        </span>
      </div>
      <div className="n3-stage">
        <canvas
          ref={canvas}
          className="n3-canvas"
          onPointerDown={(e) => {
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            view.current.drag = { x: e.clientX, y: e.clientY, moved: false };
          }}
          onPointerMove={(e) => {
            const d = view.current.drag;
            if (d) {
              const dx = e.clientX - d.x;
              const dy = e.clientY - d.y;
              if (Math.abs(dx) + Math.abs(dy) > 2) d.moved = true;
              view.current.yaw += dx * 0.006;
              view.current.pitch = Math.max(-1.4, Math.min(1.4, view.current.pitch + dy * 0.006));
              d.x = e.clientX;
              d.y = e.clientY;
              setHover(null);
            } else setHover(pick(e));
          }}
          onPointerUp={(e) => {
            const d = view.current.drag;
            view.current.drag = null;
            if (d && !d.moved) {
              const h = pick(e);
              setFocus(h ? (h.i === focus ? null : h.i) : null);
            }
          }}
          onPointerLeave={() => setHover(null)}
        />
        {hover && (
          <div className="n3-tip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
            <b>{data.nodes[hover.i].name}</b>
            {data.nodes[hover.i].g >= 0 && (
              <span>
                {" "}
                · Gruppe um {data.groups[data.nodes[hover.i].g].leader}
                {data.nodes[hover.i].role ? ` · ${ROLE_LABEL[data.nodes[hover.i].role!]}` : ""}
              </span>
            )}
          </div>
        )}
        {sel && (
          <div className="n3-card box">
            <img src={headUrl(sel.uuid, 32, sel.id)} alt="" width={24} height={24} />
            <b>{sel.name}</b>
            <ol>
              {selLinks.map(({ other, w }) => (
                <li key={other.id}>
                  {other.name} <span className="num">{num(Math.round(w))}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
      <ul className="n3-groups" aria-label="Gruppen">
        {data.groups.map((g, i) => (
          <li key={i}>
            <button type="button" aria-pressed={group === i} style={{ "--c": `var(${g.color})` } as React.CSSProperties} onClick={() => { setFocus(null); setGroup(group === i ? null : i); }}>
              {g.leader} <span className="num">{g.size}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
