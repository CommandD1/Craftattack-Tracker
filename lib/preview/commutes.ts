import "server-only";
import { getWorldTravel } from "../world/worldTravel";
import { pointsBetween } from "../world/worldNear";
import { createSwrCache } from "../core/swrCache";
import { getState } from "../core/store";
import { TOUR } from "../world/serverTour";

/**
 * Pendelströme (/vorschau/<key>/pendel): Wege zwischen Orten der Oberwelt – Basen und benannte Orte von Gustafs Karte
 * (lib/world/serverTour.ts), für Spieler ohne Marker der häufigste Ort aus den Minimaps (lib/world/worldTravel.ts), dazu
 * gemeinsame Orte vieler Spieler, die keine Basis sind (Spawn …).
 *
 * Ein Weg: Ein Spieler ist an Ort A (höchstens RADIUS Blöcke entfernt), danach – ohne Lücke über MAX_GAP in seinen
 * Koordinaten – an Ort B. Lag dazwischen ein Punkt im Nether, ging der Weg durch den Nether. Gezählt je Ortspaar in beide
 * Richtungen zusammen; Punkte gibt es nur, solange jemand mit Koordinatenanzeige live war.
 */
const RADIUS = 96;
/** Basen näher als das: ein Ort */
const MERGE = 160;
/** Längere Lücke in den Koordinaten beendet einen möglichen Weg (Sekunden) */
const MAX_GAP = 20 * 60;
/** Gemeinsame Orte näher als das: ein Ort */
const HOT_MERGE = 300;
/** Wege kürzer als das zählen nicht (Blöcke Luftlinie zwischen den Orten) */
const MIN_DIST = 250;
/** Marker der Servertour näher als das: ein Ort */
const TOUR_MERGE = 60;
/** gemeinsamer Ort so nah am Ursprung: Spawn */
const SPAWN_R = 400;
/** gemeinsamer Ort mit so vielen Spielern: nie in eine Basis legen */
const HOT_OWN = 15;

export interface CommuteNode {
  x: number;
  z: number;
  /** Spieler mit Basis hier; leer = gemeinsamer Ort */
  owners: string[];
  /** gemeinsamer Ort: Spieler dort */
  players: number;
  /** Name des Orts von Gustafs Karte (Tempel, Trading Hall …) */
  note?: string;
  /** Anzeige: Besitzer und Name, sonst Spawn / „bei …“ */
  label?: string;
}
export interface CommuteEdge {
  a: number;
  b: number;
  trips: number;
  /** davon durch den Nether */
  nether: number;
  /** Spieler, die den Weg gingen, mit Anzahl */
  who: [string, number][];
}
export interface Commutes {
  nodes: CommuteNode[];
  edges: CommuteEdge[];
}

const swr = createSwrCache("preview/commutes", { maxEntries: 1, idleMs: 2 * 3600_000 });

export function getCommutes(): Promise<Commutes | null> {
  return swr("all", 60 * 60_000, compute);
}

async function compute(): Promise<Commutes | null> {
  const travel = await getWorldTravel();
  if (!travel) return null;
  const state = await getState();
  const nm = (id: string) => state.players[id]?.name ?? id;
  const nodes: CommuteNode[] = [];
  // 1. Basen und benannte Orte von Gustafs Karte (Servertour), nur sichere/vermutete Zuordnungen
  for (const [, , x, z, who, sure, , note] of TOUR) {
    if (who ? sure < 1 : !note) continue;
    const near = nodes.find((n) => Math.hypot(n.x - x, n.z - z) < TOUR_MERGE);
    if (near) {
      if (who && !near.owners.includes(who)) near.owners.push(who);
      continue;
    }
    nodes.push({ x, z, owners: who ? [who] : [], players: 0, note: note?.replace(/\s*\(.*\)$/, "") });
  }
  // 2. Basen aus den Minimaps (häufigster Ort) für alle ohne Marker
  const marked = new Set(nodes.flatMap((n) => n.owners));
  for (const p of travel.players) {
    if (!p.base || p.base.hot || marked.has(p.id)) continue;
    const near = nodes.find((n) => Math.hypot(n.x - p.base!.x, n.z - p.base!.z) < MERGE);
    if (near) near.owners.push(p.id);
    else nodes.push({ x: p.base.x, z: p.base.z, owners: [p.id], players: 0 });
  }
  // 3. gemeinsame Orte vieler Spieler, die keine Basis sind (Spawn …), nahe zusammengelegt
  const shared: CommuteNode[] = [];
  for (const h of travel.hotspots) {
    // Orte vieler Spieler bleiben eigen (der Spawn liegt neben Pumis Basis), nur fast deckungsgleiche gehören zur Basis
    const base = nodes.find((n) => Math.hypot(n.x - h.x, n.z - h.z) < (h.players >= HOT_OWN ? TOUR_MERGE : MERGE));
    if (base) {
      base.players = Math.max(base.players, h.players);
      continue;
    }
    const near = shared.find((n) => Math.hypot(n.x - h.x, n.z - h.z) < HOT_MERGE);
    if (near) near.players = Math.max(near.players, h.players);
    else shared.push({ x: h.x, z: h.z, owners: [], players: h.players });
  }
  nodes.push(...shared);
  for (const n of nodes) {
    const who = n.owners.map(nm);
    if (who.length) n.label = (who.length > 2 ? `${who.slice(0, 2).join(", ")} +${who.length - 2}` : who.join(" & ")) + (n.note ? ` · ${n.note}` : "");
    else if (n.note) n.label = n.note;
    else if (Math.hypot(n.x, n.z) < SPAWN_R) n.label = "Spawn";
    else {
      // nächste Basis als Orientierung
      const b = nodes.filter((m) => m.owners.length).sort((u, v) => Math.hypot(u.x - n.x, u.z - n.z) - Math.hypot(v.x - n.x, v.z - n.z))[0];
      n.label = b && Math.hypot(b.x - n.x, b.z - n.z) < 600 ? `bei ${nm(b.owners[0])}` : `Ort ${n.x} / ${n.z}`;
    }
  }
  const at = (x: number, z: number) => {
    let best = -1, bd = RADIUS;
    nodes.forEach((n, i) => {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d <= bd) [best, bd] = [i, d];
    });
    return best;
  };
  const pts = await pointsBetween(travel.from, travel.until + 1);
  const edges = new Map<string, CommuteEdge & { whoM: Map<string, number> }>();
  for (const [p, list] of pts) {
    let last = -1, lastT = 0, viaNether = false;
    for (const [t, x, z, dim] of list) {
      if (t - lastT > MAX_GAP) {
        last = -1;
        viaNether = false;
      }
      lastT = t;
      if (dim === 1) {
        viaNether = true;
        continue;
      }
      if (dim !== 0) continue;
      const n = at(x, z);
      if (n < 0) continue;
      if (last >= 0 && n !== last && Math.hypot(nodes[n].x - nodes[last].x, nodes[n].z - nodes[last].z) >= MIN_DIST) {
        const [a, b] = last < n ? [last, n] : [n, last];
        const k = `${a}|${b}`;
        const e = edges.get(k) ?? edges.set(k, { a, b, trips: 0, nether: 0, who: [], whoM: new Map() }).get(k)!;
        e.trips++;
        if (viaNether) e.nether++;
        e.whoM.set(p, (e.whoM.get(p) ?? 0) + 1);
      }
      last = n;
      viaNether = false;
    }
  }
  const out = [...edges.values()].map(({ whoM, ...e }) => ({ ...e, who: [...whoM].sort((x, y) => y[1] - x[1]) }));
  out.sort((x, y) => y.trips - x.trips);
  return { nodes, edges: out };
}
