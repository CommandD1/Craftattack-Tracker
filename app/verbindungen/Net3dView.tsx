"use client";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { onMotionChange, reducedMotion } from "@/lib/ui/reducedMotion";
import { headUrl, num } from "@/lib/ui/format";
import { ROLE_LABEL, type Role } from "@/lib/community/groups";
import { kindDash, type LinkKind } from "@/lib/community/connectionWeights";
import type { CommunityCtx } from "@/app/verbindungen/communityCtx";
import { HeadRenderer, type HeadInstance } from "./headsGl";

/**
 * Netz in 3D: dieselben gefilterten Verbindungen und Gruppen wie die Netz-Ansicht von /verbindungen
 * (Zeitraum, Verteilung, Filter, Gruppen aus der Seitenleiste), als drehbarer Raum. Canvas 2D mit Perspektive,
 * ohne 3D-Bibliothek. Die Anordnung rechnet der Browser; bei geänderten Einstellungen startet sie von der vorigen aus.
 */

type V3 = [number, number, number];

/** Farben der Arten wie in components/ConnectionGraph.tsx */
const KIND_VAR: Record<LinkKind, string> = {
  raid: "--twitch",
  shared: "--diamond",
  costream: "--redstone",
  voice: "--amethyst",
  title: "--grass",
  msgs: "--gold",
  shelf: "--pink",
  clan: "--dirt",
};

interface Input {
  nodes: { id: string; name: string; uuid: string; g: number; role: Role | null }[];
  groups: { color: string; leader: string; size: number }[];
  /** [Index a, Index b, Stärke, stärkste Art], stärkste zuerst */
  edges: [number, number, number, LinkKind][];
}

/** Fester Zufall, damit die Anordnung bei jedem Laden gleich ist */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Punkt i von n gleichmäßig auf einer Kugel mit Radius r */
function sphere(i: number, n: number, r: number): V3 {
  const y = 1 - (2 * (i + 0.5)) / n;
  const q = Math.sqrt(1 - y * y);
  const phi = i * Math.PI * (3 - Math.sqrt(5));
  return [Math.cos(phi) * q * r, y * r, Math.sin(phi) * q * r];
}

/**
 * Kräfte-Anordnung in 3D nach Art von d3-force-3d: Abstoßung aller Paare (wirkt weit), Federn entlang der
 * Verbindungen mit Stärke ∝ Gewicht / Grad des schwächer vernetzten Spielers (wer viele Verbindungen hat, wird von
 * keiner einzelnen festgehalten) und Geschwindigkeit mit Dämpfung. Kein Zug zur Mitte, nur Verschieben in die Mitte:
 * wenig Verbundene treiben nach außen statt in einen Ball. Gruppen spielen keine Rolle. Mit `prev` (Positionen nach
 * Spieler-ID) startet sie dort und rechnet weniger Schritte.
 */
function layout(data: Input, prev: Map<string, V3> | null): Map<string, V3> {
  const n = data.nodes.length;
  const rand = rng(14);
  const warm = !!prev && data.nodes.filter((nd) => prev.has(nd.id)).length >= n * 0.5;
  const p: V3[] = data.nodes.map((nd) => {
    const old = warm ? prev!.get(nd.id) : undefined;
    return old ? [...old] : sphere(Math.floor(rand() * 997), 997, 60 + rand() * 200);
  });
  const vel: V3[] = p.map(() => [0, 0, 0]);
  const maxW = Math.max(1, ...data.edges.map((e) => e[2]));
  const deg = new Array(n).fill(0);
  for (const [a, b] of data.edges) {
    deg[a]++;
    deg[b]++;
  }
  const springs = data.edges.map(([a, b, w]) => {
    const t = Math.log1p(w) / Math.log1p(maxW);
    return { a, b, k: (0.9 * t * t) / Math.min(deg[a], deg[b]), len: 40 + 60 * (1 - t) };
  });
  const steps = warm ? 120 : 320;
  for (let it = 0; it < steps; it++) {
    const alpha = 1 - it / steps;
    const f: V3[] = p.map(() => [0, 0, 0]);
    // Abstoßung ∝ 1/d², ohne Reichweitengrenze
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const dx = p[i][0] - p[j][0];
        const dy = p[i][1] - p[j][1];
        const dz = p[i][2] - p[j][2];
        const d2 = dx * dx + dy * dy + dz * dz + 1;
        const s = 900 / (d2 * Math.sqrt(d2));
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
    const m: V3 = [0, 0, 0];
    for (let i = 0; i < n; i++)
      for (let d = 0; d < 3; d++) {
        vel[i][d] = (vel[i][d] + f[i][d] * (0.2 + alpha)) * 0.6;
        p[i][d] += Math.max(-25, Math.min(25, vel[i][d]));
        m[d] += p[i][d] / Math.max(1, n);
      }
    // nur verschieben, nicht ziehen
    for (const q of p) for (let d = 0; d < 3; d++) q[d] -= m[d];
  }
  return new Map(data.nodes.map((nd, i) => [nd.id, p[i]]));
}

/** Aus den Daten der Verbindungs-Seite: nur verbundene Spieler, Gruppen nur, wenn eingeschaltet */
function useInput(c: CommunityCtx): Input {
  const { weighted, nodes: all, analysis, s } = c;
  return useMemo(() => {
    const edges = weighted.filter((e) => e.weight > 0).sort((a, b) => b.weight - a.weight);
    const used = new Set(edges.flatMap((e) => [e.a, e.b]));
    const nodes = all.filter((nd) => used.has(nd.id));
    const ix = new Map(nodes.map((nd, i) => [nd.id, i]));
    const role = new Map(analysis.groups.flatMap((g) => g.members.map((m) => [m.id, m.role] as const)));
    return {
      nodes: nodes.map((nd) => ({ id: nd.id, name: nd.name, uuid: nd.uuid, g: s.groups ? (analysis.groupOf.get(nd.id) ?? -1) : -1, role: s.groups ? (role.get(nd.id) ?? null) : null })),
      groups: s.groups ? analysis.groups.map((g) => ({ color: g.color, leader: (g.names ?? [g.leader]).map((id) => all.find((nd) => nd.id === id)?.name ?? id).join(", "), size: g.members.length })) : [],
      edges: edges.map((e) => [ix.get(e.a)!, ix.get(e.b)!, e.weight, e.kind]),
    };
  }, [weighted, all, analysis, s.groups]);
}

export default function Net3dView({ c }: { c: CommunityCtx }) {
  const data = useInput(c);
  // Anordnung neu, sobald sich die Daten ändern; warm von der vorigen aus (Zustand während des Renderns anpassen)
  const [lay, setLay] = useState<{ data: Input | null; pos: Map<string, V3> }>({ data: null, pos: new Map() });
  if (lay.data !== data) setLay({ data, pos: layout(data, lay.pos.size ? lay.pos : null) });
  const pos = lay.pos;

  const canvas = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const [group, setGroup] = useState<number | null>(null);
  const [showLines, setShowLines] = useState(true);
  // null = noch nicht gewählt: dreht sich, außer das System will weniger Bewegung
  const calm = useSyncExternalStore(onMotionChange, reducedMotion, () => false);
  const [spinSel, setSpin] = useState<boolean | null>(null);
  const spin = spinSel ?? !calm;
  const focusIx = c.focus ? data.nodes.findIndex((nd) => nd.id === c.focus) : -1;
  const focus = focusIx >= 0 ? focusIx : null;
  const groupSel = group !== null && group < data.groups.length ? group : null;

  const view = useRef({ yaw: Math.PI + 0.6, pitch: 0.3, dist: 0, drag: null as null | { x: number; y: number; moved: boolean } });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  const projected = useRef<{ x: number; y: number; r: number; i: number }[]>([]);
  const heads = useRef(new Map<string, HTMLImageElement>());
  /** Köpfe in WebGL über dem Canvas (null = kein WebGL 2, dann flache Köpfe im Canvas) */
  const glCanvas = useRef<HTMLCanvasElement>(null);
  const heads3d = useRef<HeadRenderer | null | undefined>(undefined);
  const opts = useRef({ focus, group: groupSel, showLines, spin, hover: null as number | null });
  useEffect(() => {
    opts.current = { focus, group: groupSel, showLines, spin, hover: hover?.i ?? null };
  }, [focus, groupSel, showLines, spin, hover]);

  // So weit weg, dass 90 % der Spieler die Fläche füllen; nur beim ersten Mal setzen, Zoom danach behalten
  const fitDist = useMemo(() => {
    const r = [...pos.values()].map((q) => Math.hypot(q[0], q[1], q[2])).sort((x, y) => x - y);
    return 2.7 * Math.max(120, r[Math.floor(r.length * 0.9)] ?? 0);
  }, [pos]);
  useEffect(() => {
    if (!view.current.dist) view.current.dist = fitDist;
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
    const P = data.nodes.map((nd) => pos.get(nd.id) ?? ([0, 0, 0] as V3));
    const load = (key: string, src: string) => {
      let h = heads.current.get(key);
      if (!h) {
        h = new Image();
        h.src = src;
        heads.current.set(key, h);
      }
      return h;
    };
    // flacher Kopf, bis die Skin-Textur da ist (oder wenn sie fehlt)
    const img = data.nodes.map((nd) => load(nd.id, headUrl(nd.uuid, 64, nd.id)));
    const skin = data.nodes.map((nd) => load(`skin:${nd.id}`, `/api/skintex/${encodeURIComponent(nd.id)}?u=${encodeURIComponent(nd.uuid)}`));
    if (heads3d.current === undefined) heads3d.current = glCanvas.current ? HeadRenderer.create(glCanvas.current) : null;
    const gl = heads3d.current;
    // Aura je Farbe einmal als Bild (weicher Verlauf), dann nur noch skaliert zeichnen
    const auras = new Map<string, HTMLCanvasElement>();
    const auraOf = (color: string) => {
      let a = auras.get(color);
      if (!a) {
        a = document.createElement("canvas");
        a.width = a.height = 128;
        const actx = a.getContext("2d")!;
        const grad = actx.createRadialGradient(64, 64, 64 * 0.15, 64, 64, 64);
        grad.addColorStop(0, color);
        grad.addColorStop(0.45, color);
        grad.addColorStop(1, "transparent");
        actx.fillStyle = grad;
        actx.fillRect(0, 0, 128, 128);
        auras.set(color, a);
      }
      return a;
    };
    // Blickziel: stärkste Verbindung (Kanten sind nach Stärke sortiert: die erste je Spieler)
    const strongest = data.nodes.map(() => -1);
    for (const [a, b] of data.edges) {
      if (strongest[a] < 0) strongest[a] = b;
      if (strongest[b] < 0) strongest[b] = a;
    }
    /** Gieren/Nicken, damit das Gesicht (−z) von x nach y zeigt; Nicken begrenzt */
    const aim = (x: number, y: number) => {
      const dx = P[y][0] - P[x][0];
      const dy = P[y][1] - P[x][1];
      const dz = P[y][2] - P[x][2];
      const len = Math.hypot(dx, dy, dz) || 1;
      return { yaw: Math.atan2(-dx, -dz), pitch: Math.max(-1.2, Math.min(1.2, Math.asin(dy / len))) };
    };
    // aktuelle Blickrichtung, weich zum Ziel nachgeführt
    const look = data.nodes.map((_, x) => (strongest[x] >= 0 ? aim(x, strongest[x]) : { yaw: 0, pitch: 0 }));
    const neighbours = data.nodes.map(() => new Set<number>());
    for (const [a, b] of data.edges) {
      neighbours[a].add(b);
      neighbours[b].add(a);
    }
    const members = data.groups.map((_, g) => data.nodes.map((nd, i) => (nd.g === g ? i : -1)).filter((i) => i >= 0));
    let raf = 0;
    let last = performance.now();

    const draw = (now: number) => {
      const o = opts.current;
      const v = view.current;
      if (o.spin && !v.drag && pointers.current.size === 0) v.yaw += (now - last) * 0.00012;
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
        const s = fl / Math.max(1, z2 + v.dist);
        return { x: W / 2 + x1 * s, y: H / 2 + y2 * s, s, z: z2 };
      };
      const pts = P.map(proj);
      const unit = v.dist / fl;
      const active = (i: number) => {
        if (o.focus !== null) return i === o.focus || neighbours[o.focus].has(i);
        if (o.group !== null) return data.nodes[i].g === o.group;
        return true;
      };

      // Gruppen-Wolken: weicher Fleck um die Mitglieder, hinten zuerst
      const clouds = members
        .map((ids, g) => {
          if (!ids.length) return null;
          const m: V3 = [0, 0, 0];
          for (const i of ids) for (let d = 0; d < 3; d++) m[d] += P[i][d] / ids.length;
          const spread = Math.sqrt(ids.reduce((a, i) => a + (P[i][0] - m[0]) ** 2 + (P[i][1] - m[1]) ** 2 + (P[i][2] - m[2]) ** 2, 0) / ids.length);
          return { g, p: proj(m), r: spread * 1.35 + 30 };
        })
        .filter((x) => x !== null)
        .sort((a, b) => b.p.z - a.p.z);
      for (const { g, p, r } of clouds) {
        const rr = r * p.s;
        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rr);
        grad.addColorStop(0, groupCol[g]);
        grad.addColorStop(1, "transparent");
        ctx.globalAlpha = 0.4 * (o.group !== null && o.group !== g ? 0.25 : 1);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Linien: die stärksten 700, bei gewähltem Spieler alle seine
      if (o.showLines || o.focus !== null) {
        let drawn = 0;
        ctx.lineCap = "round";
        for (const [a, b, w, kind] of data.edges) {
          const mine = o.focus !== null && (a === o.focus || b === o.focus);
          if (o.focus !== null && !mine) continue;
          if (o.focus === null && o.group !== null && (data.nodes[a].g !== o.group || data.nodes[b].g !== o.group)) continue;
          if (o.focus === null && drawn++ >= 700) break;
          const t = Math.log1p(w) / Math.log1p(maxW);
          const pa = pts[a];
          const pb = pts[b];
          const sc = ((pa.s + pb.s) / 2) * unit;
          ctx.globalAlpha = (mine ? 0.35 + 0.6 * t : 0.06 + 0.5 * t) * Math.min(1, Math.max(0.25, sc));
          ctx.strokeStyle = kindCol[kind];
          ctx.lineWidth = (0.6 + 3.4 * t) * Math.sqrt(sc);
          const dash = kindDash(kind, ctx.lineWidth);
          ctx.setLineDash(dash);
          ctx.lineCap = dash.length ? "butt" : "round";
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }

      // Köpfe von hinten nach vorn
      const order = pts.map((p, i) => ({ ...p, i })).sort((a, b) => b.z - a.z);
      const hit: { x: number; y: number; r: number; i: number }[] = [];
      const inst: HeadInstance[] = [];
      for (const p of order) {
        const nd = data.nodes[p.i];
        const hb = nd.role === "anfuehrer" ? 13 : nd.role === "kern" ? 11 : 9;
        const r = hb * 1.45 * p.s;
        ctx.globalAlpha = active(p.i) ? 1 : 0.15;
        // Aura in der Gruppenfarbe: weiches Leuchten um den Kopf, beim Überfahren/Auswählen heller und größer
        const lit = p.i === o.hover || p.i === o.focus;
        const ar = r * (lit ? 2.1 : 1.7);
        const base = ctx.globalAlpha;
        ctx.globalAlpha = base * (lit ? 0.95 : nd.g >= 0 ? 0.6 : 0.25);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(auraOf(nd.g >= 0 ? groupCol[nd.g] : "#ffffff"), p.x - ar, p.y - ar, ar * 2, ar * 2);
        ctx.globalAlpha = base;
        if (gl?.has(nd.id, skin[p.i])) {
          // 3D-Kopf in WebGL; Kopf-Kante (8 Skin-Pixel) = 2·hb Welt-Einheiten
          // gewählter Spieler: seine Verbindungen schauen zu ihm, sonst zur eigenen stärksten Verbindung
          const target = o.focus !== null && p.i !== o.focus && neighbours[o.focus].has(p.i) ? o.focus : strongest[p.i];
          if (target >= 0) {
            const want = aim(p.i, target);
            const lk = look[p.i];
            let dyaw = want.yaw - lk.yaw;
            dyaw -= Math.round(dyaw / (2 * Math.PI)) * 2 * Math.PI; // kürzester Weg
            lk.yaw += dyaw * 0.12;
            lk.pitch += (want.pitch - lk.pitch) * 0.12;
          }
          inst.push({ id: nd.id, pos: P[p.i], scale: hb / 4, dim: active(p.i) ? 0 : 0.8, ...look[p.i] });
        } else {
          const size = hb * 2 * p.s;
          const h = img[p.i];
          ctx.imageSmoothingEnabled = false;
          if (h.complete && h.naturalWidth) ctx.drawImage(h, p.x - size / 2, p.y - size / 2, size, size);
          else {
            ctx.fillStyle = ink;
            ctx.fillRect(p.x - size / 2, p.y - size / 2, size, size);
          }
        }
        hit.push({ x: p.x, y: p.y, r, i: p.i });
      }
      ctx.globalAlpha = 1;
      gl?.draw(inst, { yaw: v.yaw, pitch: v.pitch, dist: v.dist, fl, W, H, dpr });
      projected.current = hit.reverse();
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [data, pos]);

  const pick = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const h = projected.current.find((p) => (p.x - x) ** 2 + (p.y - y) ** 2 <= p.r * p.r);
    return h ? { i: h.i, x, y } : null;
  };
  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  const sel = focus !== null ? data.nodes[focus] : null;
  const selLinks = useMemo(
    () =>
      focus === null
        ? []
        : data.edges
            .filter(([a, b]) => a === focus || b === focus)
            .slice(0, 8)
            .map(([a, b, w]) => ({ other: data.nodes[a === focus ? b : a], w })),
    [data, focus],
  );

  return (
    <div className="n3">
      <div className="n3-bar">
        <label>
          <input type="checkbox" checked={showLines} onChange={(e) => setShowLines(e.target.checked)} /> Linien
        </label>
        <label>
          <input type="checkbox" checked={spin} onChange={(e) => setSpin(e.target.checked)} /> Drehen
        </label>
        <span className="n3-hint" title="Ziehen = drehen, Mausrad oder zwei Finger = zoomen, Klick auf Kopf = seine Verbindungen">
          ?
        </span>
        <span className="muted num">
          {num(data.nodes.length)} Spieler · {num(data.edges.length)} Verbindungen
        </span>
      </div>
      <div className="n3-stage">
        <canvas ref={glCanvas} className="n3-gl" aria-hidden="true" />
        <canvas
          ref={canvas}
          className="n3-canvas"
          tabIndex={0}
          role="application"
          aria-label="Netz der Spieler in 3D. Pfeiltasten drehen, Plus und Minus zoomen. Spieler über die Suche wählen."
          onKeyDown={(e) => {
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const v = view.current;
            const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
            const f = e.key === "+" || e.key === "=" ? 0.85 : e.key === "-" ? 1.18 : 0;
            if (d) {
              v.yaw += d[0] * 0.12;
              v.pitch = Math.max(-1.4, Math.min(1.4, v.pitch + d[1] * 0.12));
            } else if (f) v.dist = Math.max(fitDist * 0.25, Math.min(fitDist * 2.5, v.dist * f));
            else return;
            e.preventDefault();
          }}
          onPointerDown={(e) => {
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (pointers.current.size === 2) {
              pinch.current = spread();
              view.current.drag = null;
            } else view.current.drag = { x: e.clientX, y: e.clientY, moved: false };
          }}
          onPointerMove={(e) => {
            if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (pointers.current.size === 2 && pinch.current) {
              // zwei Finger: Abstand der Finger = Zoom
              const d = spread();
              view.current.dist = Math.max(fitDist * 0.25, Math.min(fitDist * 2.5, (view.current.dist * pinch.current) / Math.max(1, d)));
              pinch.current = d;
              return;
            }
            const d = view.current.drag;
            if (d) {
              const dx = e.clientX - d.x;
              const dy = e.clientY - d.y;
              if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
              view.current.yaw += dx * 0.006;
              view.current.pitch = Math.max(-1.4, Math.min(1.4, view.current.pitch + dy * 0.006));
              d.x = e.clientX;
              d.y = e.clientY;
              setHover(null);
            } else if (e.pointerType === "mouse") setHover(pick(e));
          }}
          onPointerUp={(e) => {
            pointers.current.delete(e.pointerId);
            if (pointers.current.size < 2) pinch.current = null;
            const d = view.current.drag;
            view.current.drag = null;
            if (d && !d.moved) {
              const h = pick(e);
              c.select(h ? (h.i === focus ? "" : data.nodes[h.i].id) : "");
            }
          }}
          onPointerCancel={(e) => {
            pointers.current.delete(e.pointerId);
            pinch.current = null;
            view.current.drag = null;
          }}
          onPointerLeave={() => setHover(null)}
        />
        {hover && data.nodes[hover.i] && (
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
      {data.groups.length > 0 && (
        <ul className="n3-groups" aria-label="Gruppen">
          {data.groups.map((g, i) => (
            <li key={i}>
              <button
                type="button"
                aria-pressed={groupSel === i}
                style={{ "--c": `var(${g.color})` } as React.CSSProperties}
                onClick={() => {
                  c.select("");
                  setGroup(groupSel === i ? null : i);
                }}
              >
                {g.leader} <span className="num">{g.size}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
