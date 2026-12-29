import "server-only";
import { getAllSessions } from "../players/sessions";
import { createSwrCache } from "../core/swrCache";

/**
 * Anziehung (/vorschau/<key>/anziehung): Wer zieht wen auf den Server, wer kommt gemeinsam, wer ist zusammen online und
 * wer geht, wenn ein anderer kommt – jeweils im Vergleich zu den normalen Spielzeiten beider Spieler.
 *
 * Grundlage sind die Sitzungen (Join/Leave), auf 5-Minuten-Felder gerastert; Lücken unter 5 Minuten (Verbindung kurz weg)
 * zählen als eine Sitzung. Der Vergleichswert („erwartet“) entsteht, indem die Zeiten von B um eine bis drei Wochen
 * verschoben werden (±7, ±14, ±21 Tage): Wochentag, Uhrzeit und wie aktiv B in der Zeit war bleiben gleich, nur der
 * Zusammenhang mit A fällt weg. Beobachtet / erwartet ist die Stärke; Paare mit wenig Daten bleiben blass.
 */
const SLOT = 5 * 60_000;
const DAY = 288;
/** Lücken darunter verbinden zwei Sitzungen */
const JOIN_GAP = 5 * 60_000;
/** Nur Spieler mit so vielen Stunden auf dem Server */
const MIN_HOURS = 20;
/** Mitziehen / Abstoßen: innerhalb so vieler Felder nach dem Join (30 Min) */
const WINDOW = 6;
/** Gemeinsam kommen: Joins höchstens so viele Felder auseinander (10 Min) */
const CO = 2;
const SHIFTS = [-21, -14, -7, 7, 14, 21].map((d) => d * DAY);

export const ATTR_MODES = ["mit", "kommen", "zusammen", "weg"] as const;
export type AttrMode = (typeof ATTR_MODES)[number];

export interface Attraction {
  /** Spieler, die meisten Stunden zuerst */
  players: string[];
  hours: number[];
  /** Je Art flach [a·P + b]: beobachtet, erwartet, Gelegenheiten (Joins von a bzw. Online-Felder von a) */
  o: Record<AttrMode, Float32Array>;
  e: Record<AttrMode, Float32Array>;
  n: Record<AttrMode, Uint32Array>;
  from: number;
  to: number;
}

const swr = createSwrCache("preview/attraction", { maxEntries: 1, idleMs: 6 * 3600_000 });

export function getAttraction(): Promise<Attraction | null> {
  return swr("all", 3 * 3600_000, compute);
}

/** Bits zählen */
function pop(v: number): number {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

async function compute(): Promise<Attraction | null> {
  const sessions = await getAllSessions();
  const now = Date.now();
  const by = new Map<string, [number, number][]>();
  for (const s of sessions) {
    const a = Date.parse(s.start), b = s.end ? Date.parse(s.end) : now;
    if (!(b > a)) continue;
    (by.get(s.player) ?? by.set(s.player, []).get(s.player)!).push([a, b]);
  }
  let t0 = Infinity, t1 = 0;
  for (const [p, l] of by) {
    l.sort((x, y) => x[0] - y[0]);
    const m: [number, number][] = [];
    for (const [a, b] of l) {
      const last = m[m.length - 1];
      if (last && a - last[1] < JOIN_GAP) last[1] = Math.max(last[1], b);
      else m.push([a, b]);
    }
    by.set(p, m);
    t0 = Math.min(t0, m[0][0]);
    t1 = Math.max(t1, m[m.length - 1][1]);
  }
  if (!by.size) return null;
  // Raster ab Mitternacht UTC, damit Tagesverschiebungen auf ganze 32-Bit-Wörter fallen (288 = 9 · 32)
  t0 = Math.floor(t0 / 86_400_000) * 86_400_000;
  const N = Math.ceil((t1 - t0) / SLOT / DAY) * DAY;
  const W = N / 32;

  const hoursOf = (l: [number, number][]) => l.reduce((s, [a, b]) => s + b - a, 0) / 3600_000;
  const players = [...by.keys()].filter((p) => hoursOf(by.get(p)!) >= MIN_HOURS).sort((a, b) => hoursOf(by.get(b)!) - hoursOf(by.get(a)!));
  const P = players.length;
  const on: Uint8Array[] = [], bits: Uint32Array[] = [], joins: number[][] = [], cnt: number[] = [];
  for (const p of players) {
    const v = new Uint8Array(N), w = new Uint32Array(W), j: number[] = [];
    for (const [a, b] of by.get(p)!) {
      const s0 = Math.floor((a - t0) / SLOT), s1 = Math.min(N, Math.ceil((b - t0) / SLOT));
      for (let s = s0; s < s1; s++) {
        v[s] = 1;
        w[s >> 5] |= 1 << (s & 31);
      }
      j.push(s0);
    }
    on.push(v);
    bits.push(w);
    joins.push(j);
    cnt.push(v.reduce((x, y) => x + y, 0));
  }

  const mk = () => Object.fromEntries(ATTR_MODES.map((m) => [m, new Float32Array(P * P)])) as Record<AttrMode, Float32Array>;
  const o = mk(), e = mk();
  const n = Object.fromEntries(ATTR_MODES.map((m) => [m, new Uint32Array(P * P)])) as Record<AttrMode, Uint32Array>;
  const at = (v: Uint8Array, s: number) => (s >= 0 && s < N ? v[s] : -1);

  /** Joins von a mit B um k verschoben: [mit, kommen, weg] als [Treffer, Gelegenheiten] */
  function joinStats(a: number, B: Uint8Array, k: number): number[] {
    let mo = 0, mn = 0, co = 0, cn = 0, wo = 0, wn = 0;
    for (const s of joins[a]) {
      const b0 = at(B, s + k);
      if (b0 < 0) continue;
      if (b0 === 0) {
        mn++;
        for (let d = 1; d <= WINDOW; d++) if (at(B, s + k + d) === 1) { mo++; break; }
      } else if (at(B, s + k - 1) === 1) {
        wn++;
        for (let d = 1; d <= WINDOW; d++) if (at(B, s + k + d) === 0) { wo++; break; }
      }
      // gemeinsam kommen: B war kurz vorher nicht da und kommt im Fenster ±CO
      if (at(B, s + k - CO - 1) === 0) {
        cn++;
        for (let d = -CO; d <= CO; d++) if (at(B, s + k + d) === 1 && at(B, s + k + d - 1) === 0) { co++; break; }
      }
    }
    return [mo, mn, co, cn, wo, wn];
  }

  /** Gemeinsame Felder von a und b (b um k Felder verschoben) und Felder von a, für die b verschoben existiert */
  function overlap(a: number, b: number, k: number): [number, number] {
    const A = bits[a], B = bits[b], kw = k / 32;
    let ov = 0, valid = 0;
    for (let i = 0; i < W; i++) {
      const j = i + kw;
      if (j < 0 || j >= W) continue;
      valid += pop(A[i]);
      ov += pop(A[i] & B[j]);
    }
    return [ov, valid];
  }

  for (let a = 0; a < P; a++)
    for (let b = 0; b < P; b++) {
      if (a === b) continue;
      const i = a * P + b;
      const obs = joinStats(a, on[b], 0);
      const sum = [0, 0, 0, 0, 0, 0];
      for (const k of SHIFTS) joinStats(a, on[b], k).forEach((v, x) => (sum[x] += v));
      const set = (m: AttrMode, x: number) => {
        o[m][i] = obs[x];
        n[m][i] = obs[x + 1];
        e[m][i] = sum[x + 1] ? (sum[x] / sum[x + 1]) * obs[x + 1] : 0;
      };
      set("mit", 0);
      set("kommen", 2);
      set("weg", 4);
      if (a < b) {
        const [ov] = overlap(a, b, 0);
        let so = 0, sv = 0;
        for (const k of SHIFTS) {
          const [x, y] = overlap(a, b, k);
          so += x;
          sv += y;
        }
        const ex = sv ? (so / sv) * cnt[a] : 0;
        for (const j of [i, b * P + a]) {
          o.zusammen[j] = ov;
          e.zusammen[j] = ex;
          n.zusammen[j] = cnt[a];
        }
      }
    }
  // gemeinsam kommen ist ungerichtet: beide Richtungen zusammenlegen
  for (let a = 0; a < P; a++)
    for (let b = a + 1; b < P; b++) {
      const i = a * P + b, j = b * P + a;
      const oo = o.kommen[i] + o.kommen[j], ee = e.kommen[i] + e.kommen[j], nn = n.kommen[i] + n.kommen[j];
      o.kommen[i] = o.kommen[j] = oo / 2;
      e.kommen[i] = e.kommen[j] = ee / 2;
      n.kommen[i] = n.kommen[j] = nn;
    }
  return { players, hours: players.map((p) => Math.round(hoursOf(by.get(p)!))), o, e, n, from: t0, to: t1 };
}

/** Stärke: beobachtet / erwartet, mit +1 geglättet (wenige Fälle springen nicht auf ×5) */
export const lift = (o: number, e: number) => (o + 1) / (e + 1);
/** Wie deutlich die Abweichung ist (grob wie ein z-Wert) */
export const sure = (o: number, e: number) => Math.abs(o - e) / Math.sqrt(e + 1);
