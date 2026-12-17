"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { headUrl, num } from "@/lib/ui/format";
import { ROLE_LABEL, type Role } from "@/lib/community/groups";
import type { LinkKind } from "@/lib/community/connectionWeights";
import type { CommunityCtx } from "@/app/verbindungen/communityCtx";

/**
 * Netz in 3D (Vorschau): dieselben gefilterten Verbindungen und Gruppen wie die Netz-Ansicht von /verbindungen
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
};

/** Größe der vorgerechneten Kopf-Bilder in Pixeln und abgebildeter Ausschnitt in Skin-Pixeln */
const SPRITE = 112;
const EXTENT = 15.5;

/**
 * Kopf als festes 3D-Bild aus der 64×64-Skin-Textur, per Raycasting durch ein Voxel-Modell (keine Nähte zwischen
 * Flächen). Kopf = 8×8×8 Voxel, Koordinaten x rechts (vom Betrachter, der das Gesicht ansieht), y unten, z vom
 * Gesicht nach hinten. Die zweite Ebene steht wie bei „3D Skin Layers“ als eigene Voxel einen Pixel vom Kopf ab.
 * Blick schräg von vorn links oben: Gesicht, rechte Seite des Spielers und Oberseite sind zu sehen.
 */
function renderHead(tex: HTMLImageElement): HTMLCanvasElement | null {
  const src = document.createElement("canvas");
  src.width = 64;
  src.height = 64;
  const sctx = src.getContext("2d", { willReadFrequently: true });
  if (!sctx) return null;
  sctx.drawImage(tex, 0, 0);
  const px = sctx.getImageData(0, 0, 64, 64).data;
  const at = (u: number, v: number) => (v * 64 + u) * 4;
  // Alte Skins haben teils eine voll deckende, einfarbige Hut-Ebene: dann wie Minecraft ohne zweite Ebene
  let hatOn = false;
  for (let v = 0; v < 16 && !hatOn; v++)
    for (let u = 32; u < 64 && !hatOn; u++) {
      if ((v < 8 && (u < 40 || u >= 56)) || px[at(u, v) + 3] < 255) {
        if (!(v < 8 && (u < 40 || u >= 56))) hatOn = true;
        continue;
      }
      const a = at(u, v);
      const b = at(40, 8);
      if (px[a] !== px[b] || px[a + 1] !== px[b + 1] || px[a + 2] !== px[b + 2]) hatOn = true;
    }
  // Voxel-Gitter von −1 bis 8 je Achse: innen der Kopf, außen die Hut-Voxel
  const G = 10;
  const hat = new Int32Array(G * G * G).fill(-1);
  const vi = (x: number, y: number, z: number) => ((x + 1) * G + (y + 1)) * G + (z + 1);
  if (hatOn)
    for (let a = 0; a < 8; a++)
      for (let b = 0; b < 8; b++) {
        const put = (u: number, v: number, x: number, y: number, z: number) => {
          if (px[at(u, v) + 3] >= 128) hat[vi(x, y, z)] = at(u, v);
        };
        put(40 + a, 8 + b, a, b, -1); // Gesicht
        put(56 + 7 - a, 8 + b, a, b, 8); // hinten
        put(32 + 7 - a, 8 + b, -1, b, a); // rechte Seite des Spielers (x = −1)
        put(48 + a, 8 + b, 8, b, a); // linke Seite
        put(40 + a, 7 - b, a, -1, b); // oben
        put(48 + a, b, a, 8, b); // unten
      }
  // Farbe einer Kopf-Fläche nach ihrer Normale (Achse, Vorzeichen)
  const baseAt = (x: number, y: number, z: number, axis: number, sign: number) => {
    if (axis === 2) return sign < 0 ? at(8 + x, 8 + y) : at(24 + 7 - x, 8 + y);
    if (axis === 0) return sign < 0 ? at(7 - z, 8 + y) : at(16 + z, 8 + y);
    return sign < 0 ? at(8 + x, 7 - z) : at(16 + x, z);
  };
  const SHADE = [0.78, 1, 0.9]; // je Achse der getroffenen Fläche: Seite, oben/unten, vorn/hinten
  // Blickrichtung (vom Auge in die Szene), Bild-rechts und Bild-unten
  const d = [0.5, 0.42, 1];
  const dl = Math.hypot(d[0], d[1], d[2]);
  for (let k = 0; k < 3; k++) d[k] /= dl;
  const rl = Math.hypot(d[2], d[0]);
  const r = [d[2] / rl, 0, -d[0] / rl];
  const dn = [d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0]];
  const out = document.createElement("canvas");
  out.width = SPRITE;
  out.height = SPRITE;
  const octx = out.getContext("2d");
  if (!octx) return null;
  const img = octx.createImageData(SPRITE, SPRITE);
  const o = img.data;
  const inv = d.map((q) => (q === 0 ? 1e9 : 1 / q));
  for (let py = 0; py < SPRITE; py++)
    for (let pxl = 0; pxl < SPRITE; pxl++) {
      const sx = ((pxl + 0.5) / SPRITE - 0.5) * EXTENT;
      const sy = ((py + 0.5) / SPRITE - 0.5) * EXTENT;
      const pos = [4 + r[0] * sx + dn[0] * sy - d[0] * 30, 4 + r[1] * sx + dn[1] * sy - d[1] * 30, 4 + r[2] * sx + dn[2] * sy - d[2] * 30];
      // Eintritt in den Würfel −1 … 9
      let t0 = 0;
      let t1 = 1e9;
      for (let k = 0; k < 3; k++) {
        const a = (-1 - pos[k]) * inv[k];
        const b = (9 - pos[k]) * inv[k];
        t0 = Math.max(t0, Math.min(a, b));
        t1 = Math.min(t1, Math.max(a, b));
      }
      if (t0 > t1) continue;
      // Gitterschritte (Amanatides & Woo)
      const p0 = [pos[0] + d[0] * (t0 + 1e-6), pos[1] + d[1] * (t0 + 1e-6), pos[2] + d[2] * (t0 + 1e-6)];
      const cell = p0.map((q) => Math.min(8, Math.max(-1, Math.floor(q))));
      const step = d.map((q) => (q > 0 ? 1 : -1));
      const tMax = [0, 1, 2].map((k) => ((d[k] > 0 ? cell[k] + 1 : cell[k]) - p0[k]) * inv[k]);
      const tDelta = inv.map((q) => Math.abs(q));
      // Achse der Fläche, durch die der Strahl in die aktuelle Zelle kam
      let axis = 0;
      let best = -1e9;
      for (let k = 0; k < 3; k++) {
        const a = (-1 - pos[k]) * inv[k];
        const b = (9 - pos[k]) * inv[k];
        if (Math.min(a, b) > best) {
          best = Math.min(a, b);
          axis = k;
        }
      }
      for (let n = 0; n < 40; n++) {
        const [x, y, z] = cell;
        if (x < -1 || y < -1 || z < -1 || x > 8 || y > 8 || z > 8) break;
        let c = -1;
        if (x >= 0 && y >= 0 && z >= 0 && x < 8 && y < 8 && z < 8) c = baseAt(x, y, z, axis, -step[axis]); // Normale der Fläche zeigt dem Strahl entgegen
        else c = hat[vi(x, y, z)];
        if (c >= 0) {
          const f = SHADE[axis];
          const q = (py * SPRITE + pxl) * 4;
          o[q] = px[c] * f;
          o[q + 1] = px[c + 1] * f;
          o[q + 2] = px[c + 2] * f;
          o[q + 3] = 255;
          break;
        }
        axis = tMax[0] < tMax[1] ? (tMax[0] < tMax[2] ? 0 : 2) : tMax[1] < tMax[2] ? 1 : 2;
        cell[axis] += step[axis];
        tMax[axis] += tDelta[axis];
      }
    }
  octx.putImageData(img, 0, 0);
  return out;
}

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
      groups: s.groups ? analysis.groups.map((g) => ({ color: g.color, leader: all.find((nd) => nd.id === g.leader)?.name ?? g.leader, size: g.members.length })) : [],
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
  const [spin, setSpin] = useState(true);
  const focusIx = c.focus ? data.nodes.findIndex((nd) => nd.id === c.focus) : -1;
  const focus = focusIx >= 0 ? focusIx : null;
  const groupSel = group !== null && group < data.groups.length ? group : null;

  const view = useRef({ yaw: 0.6, pitch: -0.25, dist: 0, drag: null as null | { x: number; y: number; moved: boolean } });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  const projected = useRef<{ x: number; y: number; r: number; i: number }[]>([]);
  const heads = useRef(new Map<string, HTMLImageElement>());
  /** Vorgerechnete 3D-Köpfe je Spieler (bleiben beim Ändern der Einstellungen erhalten) */
  const sprites = useRef(new Map<string, HTMLCanvasElement>());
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
    const sprite = data.nodes.map((nd) => sprites.current.get(nd.id) ?? null);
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
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // Fehlende 3D-Köpfe nach und nach rechnen (wenige je Bild, damit nichts ruckelt)
      let budget = 4;
      for (let i = 0; i < sprite.length && budget > 0; i++) {
        const t = skin[i];
        if (sprite[i] || !t.complete || t.naturalWidth < 64) continue;
        budget--;
        const sp = renderHead(t);
        if (sp) {
          sprite[i] = sp;
          sprites.current.set(data.nodes[i].id, sp);
        }
      }

      // Köpfe von hinten nach vorn
      const order = pts.map((p, i) => ({ ...p, i })).sort((a, b) => b.z - a.z);
      const hit: { x: number; y: number; r: number; i: number }[] = [];
      for (const p of order) {
        const nd = data.nodes[p.i];
        const hb = nd.role === "anfuehrer" ? 13 : nd.role === "kern" ? 11 : 9;
        const r = hb * 1.45 * p.s;
        ctx.globalAlpha = active(p.i) ? 1 : 0.15;
        // Gruppenfarbe als Scheibe hinter dem Kopf
        ctx.fillStyle = nd.g >= 0 ? groupCol[nd.g] : "rgba(255,255,255,0.35)";
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
        if (p.i === o.hover || p.i === o.focus) {
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        const sp = sprite[p.i];
        if (sp) {
          // Kopf-Kante (8 Skin-Pixel) = 2·hb Welt-Einheiten
          const S = (EXTENT / 8) * 2 * hb * p.s;
          ctx.imageSmoothingEnabled = S < SPRITE;
          ctx.drawImage(sp, p.x - S / 2, p.y - S / 2, S, S);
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
        <canvas
          ref={canvas}
          className="n3-canvas"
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
