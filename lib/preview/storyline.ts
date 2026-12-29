import "server-only";
import { getAllSessions } from "../players/sessions";
import { getState } from "../core/store";
import { dayStart, shiftDay } from "../core/days";
import { pointsBetween } from "../world/worldNear";
import { MEET_BLOCKS } from "../world/worldTravel";
import { mergeVoice, readVoice } from "@/app/treffpunkt/data";
import { createSwrCache } from "../core/swrCache";

/**
 * Gemeinsam-Linien (/vorschau/<key>/linien): ein Tag, jeder Spieler eine Linie von links nach rechts. Wer zusammen ist,
 * läuft nebeneinander; Gruppen liegen als Band hinter den Linien.
 *
 * Zusammen heißt: in derselben Voicechat-Gruppe (aus den Aufnahmen, wie /treffpunkt) oder nah beieinander in der Welt
 * (dieselbe Dimension, höchstens MEET_BLOCKS auseinander, Koordinaten aus den Minimaps wie /unterwegs). Beides gibt es nur,
 * solange jemand mit Anzeige im Bild live war; Linien ohne Band heißen deshalb nicht sicher „allein“.
 *
 * Raster 5 Minuten. Jeder Spieler hat eine feste Heimat-Spur (häufige Partner nebeneinander); je Feld rücken Gruppen
 * um ihre mittlere Heimat zusammen. Wer an dem Tag nie in einer Gruppe war, bekommt keine Linie.
 */
const SLOT_MIN = 5;
export const SLOTS = 1440 / SLOT_MIN;
/** Koordinatenpunkt gilt so lange um seinen Zeitpunkt (Sekunden) */
const POS_TOL = 150;
/** mindestens so viele Felder (je 5 Min.) in einer Gruppe, sonst keine Linie */
const MIN_TOGETHER = 3;
/** Abstand zwischen Gruppen (Spuren) */
const GAP = 0.6;

export interface StoryGroup {
  /** Feld, Höhe oben und unten (Spuren), Art: 1 Voicechat, 2 Welt, 3 beides */
  s: number;
  y0: number;
  y1: number;
  k: number;
}
export interface Storyline {
  day: string;
  players: { id: string; name: string }[];
  /** Höhe (Spur) je Spieler und Feld, -1 = nicht online */
  y: number[][];
  groups: StoryGroup[];
  /** Gruppen-Art je Spieler und Feld als Ziffernfolge (0 allein) */
  kind: string[];
  /** Spuren insgesamt */
  lanes: number;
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

  // Je Feld: Einheiten (Gruppe oder einzeln) an ihre mittlere Heimat, Überlappungen mit möglichst wenig Verschiebung
  // auflösen (Pool-Adjacent-Violators). Ohne Drift, weil jedes Feld wieder von den festen Heimat-Spuren ausgeht.
  const y: number[][] = ids.map(() => new Array<number>(SLOTS).fill(-1));
  const gk: number[][] = ids.map(() => new Array<number>(SLOTS).fill(0));
  const groups: StoryGroup[] = [];
  let lanes = 0;
  for (let k = 0; k < SLOTS; k++) {
    const units = unitsAt[k]
      .map((u) => ({ m: u.m.filter((i) => kept.has(i)).sort((a, b) => home[a] - home[b]), kind: u.kind }))
      .filter((u) => u.m.length)
      .map((u) => ({ ...u, t: u.m.reduce((s, i) => s + home[i], 0) / u.m.length - (u.m.length - 1) / 2 }))
      .sort((a, b) => a.t - b.t);
    // Versatz c: Platz, den die Einheiten davor brauchen
    let c = 0;
    const off: number[] = [];
    units.forEach((u, n) => {
      if (n) c += (units[n - 1].m.length > 1 || u.m.length > 1 ? GAP : 0);
      off.push(c);
      c += u.m.length;
    });
    const blocks: { v: number; w: number; n: number }[] = [];
    units.forEach((u, n) => {
      blocks.push({ v: u.t - off[n], w: u.m.length, n: 1 });
      while (blocks.length > 1 && blocks.at(-2)!.v > blocks.at(-1)!.v) {
        const b2 = blocks.pop()!, b1 = blocks.pop()!;
        blocks.push({ v: (b1.v * b1.w + b2.v * b2.w) / (b1.w + b2.w), w: b1.w + b2.w, n: b1.n + b2.n });
      }
    });
    let n = 0;
    for (const b of blocks)
      for (let j = 0; j < b.n; j++, n++) {
        const u = units[n];
        const top = Math.max(0, b.v) + off[n];
        u.m.forEach((i, q) => {
          y[i][k] = top + q;
          gk[i][k] = u.kind;
        });
        if (u.m.length > 1) groups.push({ s: k, y0: top, y1: top + u.m.length - 1, k: u.kind });
        lanes = Math.max(lanes, top + u.m.length);
      }
  }
  const order = keep.sort((a, b) => home[a] - home[b]);
  return {
    day,
    players: order.map((i) => ({ id: ids[i], name: state.players[ids[i]]!.name })),
    y: order.map((i) => y[i].map((v) => Math.round(v * 10) / 10)),
    kind: order.map((i) => gk[i].join("")),
    groups,
    lanes: Math.ceil(lanes),
    alone: P - keep.length,
  };
}
