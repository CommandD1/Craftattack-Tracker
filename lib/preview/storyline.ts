import "server-only";
import { getAllSessions } from "../players/sessions";
import { getState } from "../core/store";
import { dayStart, shiftDay } from "../core/days";
import { pointsBetween } from "../world/worldNear";
import { MEET_BLOCKS } from "../world/worldTravel";
import { mergeVoice, readVoice } from "@/app/treffpunkt/data";
import { createSwrCache } from "../core/swrCache";

/**
 * Gemeinsam-Linien (/vorschau/<key>/linien): ein Tag, jeder Spieler eine Linie von links nach rechts; wer zusammen ist,
 * trägt die Farbe seiner Gruppe.
 *
 * Zusammen heißt: in derselben Voicechat-Gruppe (aus den Aufnahmen, wie /treffpunkt) oder nah beieinander in der Welt
 * (dieselbe Dimension, höchstens MEET_BLOCKS auseinander, Koordinaten aus den Minimaps wie /unterwegs). Beides gibt es nur,
 * solange jemand mit Anzeige im Bild live war; Linien ohne Band heißen deshalb nicht sicher „allein“.
 *
 * Raster 5 Minuten. Jeder Spieler hat eine feste Spur (häufige Partner nebeneinander), Linien bewegen sich nie; eine
 * Gruppe färbt die Linien ihrer Mitglieder in ihrer Farbe. Wer an dem Tag nie in einer Gruppe war, bekommt keine Linie.
 */
const SLOT_MIN = 5;
export const SLOTS = 1440 / SLOT_MIN;
/** Koordinatenpunkt gilt so lange um seinen Zeitpunkt (Sekunden) */
const POS_TOL = 150;
/** mindestens so viele Felder (je 5 Min.) in einer Gruppe, sonst keine Linie */
const MIN_TOGETHER = 3;
/** so viele Gruppenfarben */
export const COLORS = 8;

export interface StoryGroup {
  /** Farbe 0 … COLORS-1, Art: 1 Voicechat, 2 Welt, 3 beides (über die ganze Dauer) */
  c: number;
  k: number;
  /** Mitglieder (Index in players), erstes und letztes Feld */
  m: number[];
  s0: number;
  s1: number;
}
export interface Storyline {
  day: string;
  players: { id: string; name: string }[];
  /** je Spieler und Feld: Gruppe (Index in groups), -1 allein online, -2 nicht online */
  g: number[][];
  groups: StoryGroup[];
  /** online, aber nie in einer Gruppe (ohne Linie) */
  alone: number;
}

const swr = createSwrCache("preview/storyline", { maxEntries: 6, idleMs: 30 * 60_000 });

export function getStoryline(day: string): Promise<Storyline | null> {
  return swr(day, 10 * 60_000, () => compute(day));
}

async function compute(day: string): Promise<Storyline | null> {
  const t0 = dayStart(day);
  const t1 = t0 + 1440 * 60_000;
  const [prev, own, sessions, state] = await Promise.all([readVoice(shiftDay(day, -1)), readVoice(day), getAllSessions(), getState()]);
  const now = Date.now();
  const slotOf = (ms: number) => Math.floor((ms - t0) / (SLOT_MIN * 60_000));

  const online = new Map<string, Uint8Array>();
  for (const s of sessions) {
    const a = Date.parse(s.start), b = s.end ? Date.parse(s.end) : now;
    if (b <= t0 || a >= t1 || !state.players[s.player]) continue;
    const v = online.get(s.player) ?? online.set(s.player, new Uint8Array(SLOTS)).get(s.player)!;
    for (let k = Math.max(0, slotOf(a)); k < Math.min(SLOTS, Math.ceil((b - t0) / (SLOT_MIN * 60_000))); k++) v[k] = 1;
  }
  // kurze Lücken (eine Feldbreite) schließen
  for (const v of online.values()) for (let k = 1; k < SLOTS - 1; k++) if (!v[k] && v[k - 1] && v[k + 1]) v[k] = 1;
  if (!online.size) return null;
  const ids = [...online.keys()];
  const P = ids.length;
  const idx = new Map(ids.map((id, i) => [id, i]));

  // Voicechat-Gruppe je Spieler und Feld (Minuten 0–1439 des Kalendertags)
  const voice = ids.map(() => new Int32Array(SLOTS).fill(-1));
  const merged = mergeVoice(t0, [prev, own]);
  for (const [p, list] of Object.entries(merged.rows)) {
    const i = idx.get(p);
    if (i === undefined) continue;
    for (const [a, b, g] of list) for (let k = Math.floor(a / SLOT_MIN); k <= Math.floor(b / SLOT_MIN) && k < SLOTS; k++) voice[i][k] = g;
  }
  // Position je Spieler und Feld (Mitte des Felds)
  const pts = await pointsBetween(t0 / 1000 - POS_TOL, t1 / 1000 + POS_TOL);
  const pos: ([number, number, number] | null)[][] = ids.map(() => new Array<[number, number, number] | null>(SLOTS).fill(null));
  for (const [p, list] of pts) {
    const i = idx.get(p);
    if (i === undefined) continue;
    let j = 0;
    for (let k = 0; k < SLOTS; k++) {
      const mid = t0 / 1000 + (k + 0.5) * SLOT_MIN * 60;
      while (j + 1 < list.length && Math.abs(list[j + 1][0] - mid) <= Math.abs(list[j][0] - mid)) j++;
      if (Math.abs(list[j][0] - mid) <= POS_TOL) pos[i][k] = [list[j][1], list[j][2], list[j][3]];
    }
  }

  // Gruppen je Feld (Union-Find), Art je Wurzel
  const unitsAt: { m: number[]; kind: number }[][] = [];
  const aff = ids.map(() => new Float64Array(P));
  for (let k = 0; k < SLOTS; k++) {
    const here = ids.map((_, i) => i).filter((i) => online.get(ids[i])![k]);
    const parent = new Int32Array(P).map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const kind = new Int32Array(P);
    const link = (a: number, b: number, bit: number) => {
      const ra = find(a), rb = find(b);
      if (ra !== rb) {
        parent[ra] = rb;
        kind[rb] |= kind[ra];
      }
      kind[find(b)] |= bit;
    };
    for (let u = 0; u < here.length; u++)
      for (let w = u + 1; w < here.length; w++) {
        const a = here[u], b = here[w];
        if (voice[a][k] >= 0 && voice[a][k] === voice[b][k]) link(a, b, 1);
        const pa = pos[a][k], pb = pos[b][k];
        if (pa && pb && pa[2] === pb[2] && Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) <= MEET_BLOCKS) link(a, b, 2);
      }
    const byRoot = new Map<number, number[]>();
    for (const i of here) (byRoot.get(find(i)) ?? byRoot.set(find(i), []).get(find(i))!).push(i);
    const units = [...byRoot.entries()].map(([r, m]) => ({ m, kind: m.length > 1 ? kind[r] : 0 }));
    for (const u of units) for (const a of u.m) for (const b of u.m) if (a !== b) aff[a][b]++;
    unitsAt.push(units);
  }

  // Nur wer heute mindestens MIN_TOGETHER Felder in einer Gruppe war, bekommt eine Linie; der Rest zählt nur
  const together = aff.map((r) => r.reduce((s, v) => Math.max(s, v), 0));
  const keep = ids.map((_, i) => i).filter((i) => together[i] >= MIN_TOGETHER);
  const kept = new Set(keep);
  // Feste Heimat-Spur je Spieler: Kette nach gemeinsamer Zeit, damit häufige Partner nebeneinander liegen
  const home = new Float64Array(P).fill(NaN);
  const left = new Set(keep);
  let rank = 0;
  while (left.size) {
    let cur = [...left].reduce((a, b) => (together[b] > together[a] ? b : a));
    for (;;) {
      left.delete(cur);
      home[cur] = rank++;
      let best = -1;
      for (const j of left) if (aff[cur][j] > 0 && (best < 0 || aff[cur][j] > aff[cur][best])) best = j;
      if (best < 0) break;
      cur = best;
    }
  }

  // Gruppen über die Felder verfolgen: eine Gruppe behält ihre Nummer (und Farbe), solange sie Mitglieder mit dem Feld
  // davor teilt; zerfällt sie, behält der größere Teil sie. Farben: keine zwei gleichzeitig gleich, sonst die am
  // längsten unbenutzte.
  const g: number[][] = ids.map(() => new Array<number>(SLOTS).fill(-2));
  const groups: StoryGroup[] = [];
  const lastUse = new Array<number>(COLORS).fill(-1e9);
  let before = new Map<number, Set<number>>();
  for (let k = 0; k < SLOTS; k++) {
    for (const u of unitsAt[k]) for (const i of u.m) if (kept.has(i)) g[i][k] = -1;
    const units = unitsAt[k].map((u) => ({ m: u.m.filter((i) => kept.has(i)), kind: u.kind })).filter((u) => u.m.length > 1).sort((a, b) => b.m.length - a.m.length);
    const next = new Map<number, Set<number>>();
    const activeColors = new Set([...before.keys()].map((id) => groups[id].c));
    for (const u of units) {
      let best = -1, bo = 0;
      for (const [id, mem] of before) {
        if (next.has(id)) continue;
        const o = u.m.filter((i) => mem.has(i)).length;
        if (o > bo) [best, bo] = [id, o];
      }
      if (best < 0) {
        const free = [...Array(COLORS).keys()].filter((c) => !activeColors.has(c) && ![...next.keys()].some((id) => groups[id].c === c));
        const pool = free.length ? free : [...Array(COLORS).keys()];
        const c = pool.reduce((x, y) => (lastUse[y] < lastUse[x] ? y : x));
        best = groups.push({ c, k: 0, m: [], s0: k, s1: k }) - 1;
      }
      const gr = groups[best];
      gr.k |= u.kind;
      gr.s1 = k;
      for (const i of u.m) if (!gr.m.includes(i)) gr.m.push(i);
      lastUse[gr.c] = k;
      next.set(best, new Set(u.m));
      for (const i of u.m) g[i][k] = best;
    }
    before = next;
  }
  // einzelne Lücken (ein Feld) in einer Gruppe schließen, damit Linien nicht flackern
  for (const row of g) for (let k = 1; k < SLOTS - 1; k++) if (row[k] === -1 && row[k - 1] >= 0 && row[k - 1] === row[k + 1]) row[k] = row[k - 1];

  const order = keep.sort((a, b) => home[a] - home[b]);
  const lane = new Map(order.map((i, n) => [i, n]));
  return {
    day,
    players: order.map((i) => ({ id: ids[i], name: state.players[ids[i]]!.name })),
    g: order.map((i) => g[i]),
    groups: groups.map((gr) => ({ ...gr, m: gr.m.map((i) => lane.get(i)!).sort((a, b) => a - b) })),
    alone: P - keep.length,
  };
}
