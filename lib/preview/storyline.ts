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
 * Raster 5 Minuten. Anordnung je Feld: Gruppen zusammenhängend, nach der mittleren Höhe ihrer Mitglieder im Feld davor,
 * damit Linien möglichst gerade laufen; zwischen Gruppen eine Lücke.
 */
const SLOT_MIN = 5;
export const SLOTS = 1440 / SLOT_MIN;
/** Koordinatenpunkt gilt so lange um seinen Zeitpunkt (Sekunden) */
const POS_TOL = 150;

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
  /** Spuren insgesamt */
  lanes: number;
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

  const y: number[][] = ids.map(() => new Array<number>(SLOTS).fill(-1));
  const groups: StoryGroup[] = [];
  let prevY = new Float64Array(P).fill(NaN);
  let lanes = 0;
  for (let k = 0; k < SLOTS; k++) {
    const here = ids.map((_, i) => i).filter((i) => online.get(ids[i])![k]);
    // Gruppen per Union-Find; Art je Wurzel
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
    const key = (i: number) => (Number.isNaN(prevY[i]) ? 1e9 + i : prevY[i]);
    const list = [...byRoot.entries()].map(([r, m]) => {
      m.sort((a, b) => key(a) - key(b));
      const known = m.filter((i) => !Number.isNaN(prevY[i]));
      return { r, m, at: known.length ? known.reduce((s, i) => s + prevY[i], 0) / known.length : 1e9 + m[0] };
    });
    list.sort((a, b) => a.at - b.at);
    const next = new Float64Array(P).fill(NaN);
    // erst die Gruppen mit bekannten Mitgliedern auf ihre bisherige Höhe, dann neue in die oberste freie Lücke
    const taken: [number, number][] = [];
    const place = (g: (typeof list)[number], top: number) => {
      g.m.forEach((i, n) => {
        y[i][k] = top + n;
        next[i] = top + n;
      });
      taken.push([top, top + g.m.length - 1]);
      if (g.m.length > 1) groups.push({ s: k, y0: top, y1: top + g.m.length - 1, k: kind[g.r] });
    };
    let lane = 0;
    for (const g of list.filter((g) => g.at < 1e9)) {
      const top = Math.max(taken.length ? lane + (g.m.length > 1 || taken.at(-1)![1] > taken.at(-1)![0] ? 0.6 : 0) : 0, Math.round(g.at - (g.m.length - 1) / 2));
      place(g, top);
      lane = top + g.m.length;
    }
    const free = (top: number, n: number) => taken.every(([a, b]) => top + n - 1 + 1 <= a || top >= b + 1 + (n > 1 || b > a ? 0.6 : 0));
    for (const g of list.filter((g) => g.at >= 1e9)) {
      let top = 0;
      while (!free(top, g.m.length)) top++;
      place(g, top);
      lane = Math.max(lane, top + g.m.length);
    }
    lane = Math.max(lane, ...taken.map(([, b]) => b + 1));
    lanes = Math.max(lanes, lane);
    prevY = next;
  }
  const order = ids.map((_, i) => i).sort((a, b) => state.players[ids[a]]!.name.localeCompare(state.players[ids[b]]!.name, "de"));
  return {
    day,
    players: order.map((i) => ({ id: ids[i], name: state.players[ids[i]]!.name })),
    y: order.map((i) => y[i].map((v) => Math.round(v * 10) / 10)),
    groups,
    lanes,
  };
}
