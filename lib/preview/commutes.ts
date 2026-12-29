import "server-only";
import { getWorldTravel } from "../world/worldTravel";
import { pointsBetween } from "../world/worldNear";
import { createSwrCache } from "../core/swrCache";
import { getState } from "../core/store";
import { TOUR } from "../world/serverTour";

/**
 * Pendelströme (/vorschau/<key>/pendel): Reisen zwischen Orten der Oberwelt und die Wege, die dabei wirklich genommen
 * wurden.
 *
 * Orte: Basen und benannte Orte von Gustafs Karte (lib/world/serverTour.ts), für Spieler ohne Marker der häufigste Ort
 * aus den Minimaps (lib/world/worldTravel.ts), gemeinsame Orte vieler Spieler (Spawn …) und Zwischenhalte: Stellen, an
 * denen mehrere Spieler unterwegs länger stehen blieben.
 *
 * Reise: Ein Spieler ist an Ort A (höchstens RADIUS Blöcke entfernt), danach – ohne Lücke über MAX_GAP und ohne Halt über
 * STOP_S an einer Stelle, die kein Ort ist – an Ort B. Der Weg dazwischen sind seine Koordinaten (etwa jede Minute
 * gelesen); Nether-Punkte ×8 auf die Oberwelt umgerechnet. Portale: letzter Oberwelt-Punkt vor und erster nach dem Nether.
 * Punkte gibt es nur, solange jemand mit Koordinatenanzeige live war.
 */
const RADIUS = 96;
/** Basen näher als das: ein Ort */
const MERGE = 160;
/** Längere Lücke in den Koordinaten beendet eine mögliche Reise (Sekunden) */
const MAX_GAP = 20 * 60;
/** Gemeinsame Orte näher als das: ein Ort */
const HOT_MERGE = 300;
/** Reisen kürzer als das zählen nicht (Blöcke Luftlinie zwischen den Orten) */
const MIN_DIST = 250;
/** Marker der Servertour näher als das: ein Ort */
const TOUR_MERGE = 60;
/** gemeinsamer Ort so nah am Ursprung: Spawn */
const SPAWN_R = 400;
/** gemeinsamer Ort mit so vielen Spielern: nie in eine Basis legen */
const HOT_OWN = 15;
/** Halt: so lange (Sekunden) innerhalb STOP_R Blöcken */
const STOP_S = 8 * 60;
const STOP_R = 48;
/** Zwischenhalt wird ein Ort ab so vielen Spielern (Raster STOP_CELL Blöcke) */
const STOP_PLAYERS = 3;
const STOP_CELL = 128;
/** Zwischenhalt näher als das an einem Ort: kein eigener */
const STOP_MERGE = 250;
/** Portale näher als das: dasselbe */
const PORTAL_MERGE = 48;
/** Vereinfachung der Wege (Blöcke Abweichung) */
const SIMPLIFY = 24;

export interface CommuteNode {
  x: number;
  z: number;
  /** Spieler mit Basis hier; leer = gemeinsamer Ort */
  owners: string[];
  /** gemeinsamer Ort: Spieler dort */
  players: number;
  /** Name des Orts von Gustafs Karte (Tempel, Trading Hall …) */
  note?: string;
  /** Art: Basis, gemeinsamer Ort, Zwischenhalt */
  kind: "base" | "hot" | "stop";
  /** Anzeige: Besitzer und Name, sonst Spawn / „bei …“ */
  label: string;
}
export interface Trip {
  p: string;
  a: number;
  b: number;
  /** Sekunden */
  t0: number;
  t1: number;
  /** Weg flach: x, z, 1 = im Nether (Koordinaten ×8) */
  route: Int32Array;
}
export interface Portal {
  x: number;
  z: number;
  uses: number;
  players: number;
  label: string;
}
export interface Commutes {
  nodes: CommuteNode[];
  trips: Trip[];
  portals: Portal[];
}

const swr = createSwrCache("preview/commutes", { maxEntries: 1, idleMs: 2 * 3600_000 });

export function getCommutes(): Promise<Commutes | null> {
  return swr("all", 60 * 60_000, compute);
}

type Pt = [number, number, number, number];

async function compute(): Promise<Commutes | null> {
  const travel = await getWorldTravel();
  if (!travel) return null;
  const state = await getState();
  const nm = (id: string) => state.players[id]?.name ?? id;
  const nodes: CommuteNode[] = [];
  // 1. Basen und benannte Orte von Gustafs Karte (Servertour); Marker ohne Zuordnung als unbekannte Basis
  for (const [, , x, z, who, sure, , note] of TOUR) {
    const owner = who && sure >= 1 ? who : null;
    const near = nodes.find((n) => Math.hypot(n.x - x, n.z - z) < TOUR_MERGE);
    if (near) {
      if (owner && !near.owners.includes(owner)) near.owners.push(owner);
      continue;
    }
    nodes.push({ x, z, owners: owner ? [owner] : [], players: 0, kind: "base", label: "", note: note?.replace(/\s*\(.*\)$/, "").replace(/,.*$/, "") ?? (owner ? undefined : "Basis (unbekannt)") });
  }
  // 2. Basen aus den Minimaps (häufigster Ort) für alle ohne Marker
  const marked = new Set(nodes.flatMap((n) => n.owners));
  for (const p of travel.players) {
    if (!p.base || p.base.hot || marked.has(p.id)) continue;
    const near = nodes.find((n) => Math.hypot(n.x - p.base!.x, n.z - p.base!.z) < MERGE);
    if (near) near.owners.push(p.id);
    else nodes.push({ x: p.base.x, z: p.base.z, owners: [p.id], players: 0, kind: "base", label: "" });
  }
  // 3. gemeinsame Orte vieler Spieler, die keine Basis sind (Spawn …)
  const shared: CommuteNode[] = [];
  for (const h of travel.hotspots) {
    const base = nodes.find((n) => Math.hypot(n.x - h.x, n.z - h.z) < (h.players >= HOT_OWN ? TOUR_MERGE : MERGE));
    if (base) {
      base.players = Math.max(base.players, h.players);
      continue;
    }
    const near = shared.find((n) => Math.hypot(n.x - h.x, n.z - h.z) < HOT_MERGE);
    if (near) near.players = Math.max(near.players, h.players);
    else shared.push({ x: h.x, z: h.z, owners: [], players: h.players, kind: "hot", label: "" });
  }
  nodes.push(...shared);

  const pts = await pointsBetween(travel.from, travel.until + 1);
  // 4. Zwischenhalte: Halte unterwegs außerhalb bekannter Orte, an denen mehrere Spieler standen
  const stopCells = new Map<string, { sx: number; sz: number; n: number; who: Set<string> }>();
  for (const [p, list] of pts)
    for (const s of stops(list)) {
      if (at(nodes, s[0], s[1]) >= 0) continue;
      const k = `${Math.floor(s[0] / STOP_CELL)}|${Math.floor(s[1] / STOP_CELL)}`;
      const c = stopCells.get(k) ?? stopCells.set(k, { sx: 0, sz: 0, n: 0, who: new Set() }).get(k)!;
      c.sx += s[0];
      c.sz += s[1];
      c.n++;
      c.who.add(p);
    }
  for (const c of [...stopCells.values()].filter((c) => c.who.size >= STOP_PLAYERS).sort((a, b) => b.who.size - a.who.size)) {
    const x = Math.round(c.sx / c.n), z = Math.round(c.sz / c.n);
    if (nodes.some((n) => Math.hypot(n.x - x, n.z - z) < STOP_MERGE)) continue;
    nodes.push({ x, z, owners: [], players: c.who.size, kind: "stop", label: "" });
  }

  // 5. Reisen und Portale
  const trips: Trip[] = [];
  const portalPts: { x: number; z: number; p: string }[] = [];
  for (const [p, list] of pts) {
    let last = -1, from = 0, lastT = 0;
    const stopAt = new Set(stops(list).map((s) => s[2]));
    for (let i = 0; i < list.length; i++) {
      const [t, x, z, dim] = list[i];
      if (i && dim !== list[i - 1][3] && (dim === 1 || list[i - 1][3] === 1)) {
        const ow = dim === 1 ? list[i - 1] : list[i];
        if (ow[3] === 0 && t - list[i - 1][0] <= 180) portalPts.push({ x: ow[1], z: ow[2], p });
      }
      if (t - lastT > MAX_GAP || dim === 2) last = -1;
      lastT = t;
      if (dim !== 0) continue;
      const n = at(nodes, x, z);
      if (n < 0) {
        // Halt außerhalb eines Orts: keine Reise von A nach B
        if (stopAt.has(i)) last = -1;
        continue;
      }
      if (last >= 0 && n !== last && Math.hypot(nodes[n].x - nodes[last].x, nodes[n].z - nodes[last].z) >= MIN_DIST)
        trips.push({ p, a: last, b: n, t0: list[from][0], t1: t, route: route(list, from, i) });
      last = n;
      from = i;
    }
  }

  // Portale zusammenlegen
  const portals: (Portal & { who: Set<string> })[] = [];
  for (const q of portalPts) {
    const near = portals.find((o) => Math.hypot(o.x - q.x, o.z - q.z) < PORTAL_MERGE);
    if (near) {
      near.x = Math.round((near.x * near.uses + q.x) / (near.uses + 1));
      near.z = Math.round((near.z * near.uses + q.z) / (near.uses + 1));
      near.uses++;
      near.who.add(q.p);
    } else portals.push({ x: q.x, z: q.z, uses: 1, players: 0, label: "", who: new Set([q.p]) });
  }

  for (const n of nodes) n.label = labelOf(n, nodes, nm);
  const nearLabel = (x: number, z: number) => {
    const b = nodes.map((m) => ({ m, d: Math.hypot(m.x - x, m.z - z) })).sort((u, v) => u.d - v.d)[0];
    return b && b.d < 400 ? `bei ${b.m.label}` : `${x} / ${z}`;
  };
  return {
    nodes,
    trips,
    portals: portals
      .filter((o) => o.who.size >= 2)
      .map(({ who, ...o }) => ({ ...o, players: who.size, label: nearLabel(o.x, o.z) }))
      .sort((a, b) => b.uses - a.uses),
  };
}

function labelOf(n: CommuteNode, nodes: CommuteNode[], nm: (id: string) => string): string {
  const who = n.owners.map(nm);
  if (who.length) return (who.length > 2 ? `${who.slice(0, 2).join(", ")} +${who.length - 2}` : who.join(" & ")) + (n.note ? ` · ${n.note}` : "");
  if (n.note) return n.note;
  if (n.kind === "hot" && Math.hypot(n.x, n.z) < SPAWN_R) return "Spawn";
  const b = nodes.filter((m) => m.owners.length).sort((u, v) => Math.hypot(u.x - n.x, u.z - n.z) - Math.hypot(v.x - n.x, v.z - n.z))[0];
  const near = b && Math.hypot(b.x - n.x, b.z - n.z) < 600 ? ` bei ${nm(b.owners[0])}` : ` ${n.x} / ${n.z}`;
  return (n.kind === "stop" ? "Halt" : "Treffpunkt") + near;
}

/** nächster Ort höchstens RADIUS entfernt, sonst -1 */
function at(nodes: CommuteNode[], x: number, z: number): number {
  let best = -1, bd = RADIUS;
  nodes.forEach((n, i) => {
    const d = Math.hypot(n.x - x, n.z - z);
    if (d <= bd) [best, bd] = [i, d];
  });
  return best;
}

/** Halte in der Oberwelt: [x, z, Index des letzten Punkts] je Stelle, an der jemand mindestens STOP_S blieb */
function stops(list: Pt[]): [number, number, number][] {
  const out: [number, number, number][] = [];
  let s = 0;
  for (let i = 1; i <= list.length; i++) {
    const end =
      i === list.length || list[i][3] !== 0 || list[s][3] !== 0 || Math.hypot(list[i][1] - list[s][1], list[i][2] - list[s][2]) > STOP_R || list[i][0] - list[i - 1][0] > MAX_GAP;
    if (!end) continue;
    if (list[s][3] === 0 && list[i - 1][0] - list[s][0] >= STOP_S) out.push([list[s][1], list[s][2], i - 1]);
    s = i;
  }
  return out;
}

/** Weg von Punkt a bis b, vereinfacht (Douglas-Peucker), Nether ×8, Wechsel der Dimension bleiben erhalten */
function route(list: Pt[], a: number, b: number): Int32Array {
  const raw: [number, number, number][] = [];
  for (let i = a; i <= b; i++) {
    const [, x, z, dim] = list[i];
    if (dim === 2) continue;
    raw.push(dim === 1 ? [x * 8, z * 8, 1] : [x, z, 0]);
  }
  const keep = new Uint8Array(raw.length);
  keep[0] = keep[raw.length - 1] = 1;
  for (let i = 1; i < raw.length - 1; i++) if (raw[i][2] !== raw[i - 1][2] || raw[i][2] !== raw[i + 1][2]) keep[i] = 1;
  const stack: [number, number][] = [];
  for (let s = 0, i = 1; i < raw.length; i++)
    if (keep[i]) {
      stack.push([s, i]);
      s = i;
    }
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let md = 0, mi = -1;
    const [x1, z1] = raw[s], [x2, z2] = raw[e];
    const L = Math.hypot(x2 - x1, z2 - z1) || 1;
    for (let i = s + 1; i < e; i++) {
      const d = Math.abs((x2 - x1) * (z1 - raw[i][1]) - (x1 - raw[i][0]) * (z2 - z1)) / L;
      if (d > md) [md, mi] = [d, i];
    }
    if (mi >= 0 && md > SIMPLIFY) {
      keep[mi] = 1;
      stack.push([s, mi], [mi, e]);
    }
  }
  const out: number[] = [];
  raw.forEach((r, i) => {
    if (keep[i]) out.push(r[0], r[1], r[2]);
  });
  return Int32Array.from(out);
}
