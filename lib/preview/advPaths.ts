import "server-only";
import { getAdvancementGroup, advTime } from "../players/playerAdvancements";
import { ADVANCEMENTS, ADV_BY_ID, type AdvCategory } from "../players/advancements";
import type { PlayerState } from "../core/types";
import { createSwrCache } from "../core/swrCache";

/**
 * Fortschritts-Pfade (/vorschau/<key>/fortschritt-pfade): In welcher Reihenfolge die Spieler ihre Fortschritte holen.
 *
 * Nur Fortschritte mit Zeitpunkt (Feed oder im Ingame-Chat gelesen), nur solche, die mindestens MIN_PLAYERS Spieler mit
 * Zeitpunkt haben. Lage: Median der Tage seit dem ersten Fortschritt der Staffel. Pfeil X → Y: Von den Spielern mit
 * beiden hatten mindestens RULE X zuerst – ohne die Paare, die das Spiel ohnehin vorgibt (Y liegt im Baum unter X), und
 * ohne Umwege (gibt es X → Z → Y, entfällt X → Y), und nur, wenn die Reihenfolge deutlich fester ist, als die
 * üblichen Zeitpunkte erwarten lassen (Spieler A gegen Spieler B verglichen) – sonst hieße der Pfeil nur „früh vor spät“. Abkürzung eines Spielers: Y vor X gegen so eine Regel.
 */
const MIN_PLAYERS = 10;
const MIN_PAIR = 8;
const RULE = 0.85;
/** So viel häufiger als allein durch die üblichen Zeitpunkte zu erwarten (Anteil), sonst ist die Reihenfolge nur „früh vor spät“ */
const LIFT = 0.2;
/** Höchstens so viele Pfeile, die festesten zuerst */
const MAX_EDGES = 28;

export interface PathNode {
  id: string;
  title: string;
  cat: AdvCategory;
  icon: number;
  /** Spieler mit Zeitpunkt */
  n: number;
  /** Median, unteres und oberes Viertel, 10 und 90 % (Tage seit Beginn) */
  med: number;
  q1: number;
  q3: number;
  p10: number;
  p90: number;
}
export interface PathEdge {
  a: string;
  b: string;
  n: number;
  /** Anteil mit a vor b */
  share: number;
  /** wie viel fester als allein durch die Zeitpunkte erwartet */
  lift: number;
}
export interface AdvPaths {
  start: number;
  nodes: PathNode[];
  edges: PathEdge[];
  /** Zeitpunkte je Spieler: Fortschritt → ms */
  times: Record<string, Record<string, number>>;
}

const swr = createSwrCache("preview/advPaths", { maxEntries: 1, idleMs: 2 * 3600_000 });

export function getAdvPaths(players: Record<string, PlayerState>): Promise<AdvPaths> {
  return swr("all", 30 * 60_000, () => compute(players));
}

export function isAncestor(a: string, b: string): boolean {
  for (let p = ADV_BY_ID.get(b)?.parent; p; p = ADV_BY_ID.get(p)?.parent) if (p === a) return true;
  return false;
}

async function compute(players: Record<string, PlayerState>): Promise<AdvPaths> {
  const { status } = await getAdvancementGroup(Object.keys(players), players);
  const times: Record<string, Record<string, number>> = {};
  let start = Infinity;
  for (const [p, st] of Object.entries(status)) {
    const t: Record<string, number> = {};
    for (const [aid, s] of Object.entries(st)) {
      const v = advTime(s);
      if (v !== undefined) {
        t[aid] = v;
        start = Math.min(start, v);
      }
    }
    if (Object.keys(t).length) times[p] = t;
  }
  const day = (ms: number) => (ms - start) / 86_400_000;
  const q = (s: number[], f: number) => s[Math.min(s.length - 1, Math.floor(f * (s.length - 1) + 0.5))];
  const nodes: PathNode[] = [];
  for (const a of ADVANCEMENTS) {
    if (!a.parent) continue;
    const ds = Object.values(times).flatMap((t) => (t[a.id] !== undefined ? [day(t[a.id])] : [])).sort((x, y) => x - y);
    if (ds.length < MIN_PLAYERS) continue;
    nodes.push({ id: a.id, title: a.title, cat: a.cat, icon: a.icon, n: ds.length, med: q(ds, 0.5), q1: q(ds, 0.25), q3: q(ds, 0.75), p10: q(ds, 0.1), p90: q(ds, 0.9) });
  }
  const ids = nodes.map((n) => n.id);
  const strong = new Map<string, PathEdge>();
  const list = Object.values(times);
  for (const a of ids)
    for (const b of ids) {
      if (a === b || isAncestor(a, b) || isAncestor(b, a)) continue;
      let n = 0, before = 0;
      const ta: number[] = [], tb: number[] = [];
      for (const t of list)
        if (t[a] !== undefined && t[b] !== undefined) {
          n++;
          if (t[a] < t[b]) before++;
          ta.push(t[a]);
          tb.push(t[b]);
        }
      if (n < MIN_PAIR || before / n < RULE) continue;
      // Erwartung allein aus dem Zeitpunkt: a des einen Spielers vor b eines anderen
      let x = 0, m = 0;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++)
          if (i !== j) {
            m++;
            if (ta[i] < tb[j]) x++;
          }
      if (before / n - x / m >= LIFT) strong.set(`${a}|${b}`, { a, b, n, share: before / n, lift: before / n - x / m });
    }
  // Umwege entfernen: X → Y fällt weg, wenn X → Z und Z → Y (Regel oder Spielbaum)
  const rel = (x: string, y: string) => strong.has(`${x}|${y}`) || isAncestor(x, y);
  const edges = [...strong.values()]
    .filter((e) => !ids.some((z) => z !== e.a && z !== e.b && rel(e.a, z) && rel(z, e.b)))
    .sort((x, y) => y.lift - x.lift)
    .slice(0, MAX_EDGES);
  return { start, nodes, edges, times };
}
