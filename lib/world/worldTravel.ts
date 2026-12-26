import "server-only";
import { gunzipSync } from "node:zlib";
import { publicWorld } from "./worldMap";
import { berlinDay } from "../core/berlin";
import { processShared } from "@/lib/core/processShared";

/**
 * „Unterwegs“ (/unterwegs): Auswertung der öffentlichen Weltkarten-Punkte je Spieler – Zeit je
 * Dimension und Höhe, Strecke, Basis und Lieblingsorte, und wo sich Spieler getroffen haben.
 *
 * Die Punkte kommen aus der Koordinatenanzeige unter der Minimap, etwa jede Minute ein Bild (Median 60 s), nur solange
 * der Spieler live war. Treffen deshalb nur aus der Nähe: beide Spieler in derselben Dimension, höchstens MEET_BLOCKS
 * auseinander und höchstens MEET_SECONDS zeitlich versetzt. Voicechat-Gruppen sagen dazu nichts – die sind gerade für
 * Gespräche über große Entfernung da, nahe Spieler hören sich auch ohne Gruppe.
 */

/** Ein Messpunkt zählt für die Zeit bis zum nächsten, höchstens so viele Sekunden (sonst Lücke im Stream) */
const MAX_STEP = 120;
/** Erster Punkt eines Streams und Punkte nach einer Lücke zählen so viele Sekunden */
const FIRST_STEP = 60;
/** Schneller als das (Blöcke je Sekunde) ist kein Weg, sondern Teleport, Portal oder Lesefehler */
const MAX_SPEED = 40;
/** Rastergröße für Orte in Blöcken */
export const CELL = 64;
/** Treffen: höchstens so weit auseinander (Blöcke) und so weit zeitlich versetzt (Sekunden) */
export const MEET_BLOCKS = 48;
const MEET_SECONDS = 60;
/** Gemeinsamer Ort (Spawn, Einkaufsstraße …): so viele Spieler je mindestens HOT_MIN Sekunden */
const HOT_PLAYERS = 8;
const HOT_MIN = 600;
/** Basis: Ort an mindestens so vielen Tagen und so vielen Sekunden */
const BASE_DAYS = 3;
const BASE_MIN = 3600;

export const HEIGHT_BANDS = ["unter 0", "0 bis 50", "50 bis 100", "über 100"] as const;
/** Höhenprofil der Oberwelt: Felder zu Y_STEP Blöcken ab Y_MIN */
export const Y_MIN = -64;
export const Y_STEP = 8;
export const Y_BINS = 48;
/** Entfernung von der Basis (Oberwelt, Blöcke): Obergrenzen der Stufen, die letzte ist offen */
export const FAR_STEPS = [64, 250, 500, 1000, 2500, 5000] as const;
/** Stunde in Berlin (Sommerzeit bis 25.10.2026, ab 28.3.2027) für Sekunden seit 1970 */
const berlinOff = (sec: number) => (sec < 1_792_890_000 || sec >= 1_806_195_600 ? 7200 : 3600);
const berlinHour = (sec: number) => Math.floor(((sec + berlinOff(sec)) % 86_400) / 3600);
const band = (y: number) => (y < 0 ? 0 : y < 50 ? 1 : y < 100 ? 2 : 3);

export interface Place {
  /** Mitte der gemessenen Punkte im Rasterfeld */
  x: number;
  z: number;
  hours: number;
  days: number;
  /** Gemeinsamer Ort vieler Spieler (Spawn o. Ä.) */
  hot: boolean;
}

export interface TravelPlayer {
  id: string;
  /** Beobachtete Zeit (Stunden) gesamt und je Dimension (Oberwelt, Nether, End) */
  hours: number;
  dims: [number, number, number];
  /** Oberwelt: Stunden je Höhenband (HEIGHT_BANDS) */
  heights: [number, number, number, number];
  /** Strecke in Blöcken je Dimension (Luftlinie zwischen den Messpunkten) */
  blocks: [number, number, number];
  /** Tage mit Punkten */
  days: number;
  base: Place | null;
  /** Die meistbesuchten Orte der Oberwelt (bis 5), Basis zuerst */
  places: Place[];
  /** Oberwelt: Stunden je Höhenfeld (Y_MIN + i·Y_STEP) */
  yHist: number[];
  /** Stunden je Stunde des Tages (Berlin) und Dimension: [h·3 + dim] */
  hourDims: number[];
  /** Stunden je Tag ab `from` (Index = Tage seit dem ersten Tag) und Dimension: [d·3 + dim] */
  dayDims: number[];
  /** Oberwelt: Stunden je Entfernung von der Basis (FAR_STEPS, dazu „weiter“) */
  far: number[];
  /** Tage (Berlin, YYYY-MM-DD) mit Punkten, für die Tagesauswahl der Weltkarte */
  berlinDays: string[];
}

export interface Meet {
  a: string;
  b: string;
  hours: number;
  days: number;
  /** Tag (YYYY-MM-DD, Berlin), an dem sie am längsten zusammen waren */
  day: string;
  /** Wo am meisten (Oberwelt, Nether oder End) */
  x: number;
  z: number;
  dim: number;
}

export interface Hotspot {
  x: number;
  z: number;
  players: number;
  hours: number;
}

export interface WorldTravel {
  /** Letzter öffentlicher Punkt (Sekunden) */
  until: number;
  from: number;
  players: TravelPlayer[];
  meets: Meet[];
  hotspots: Hotspot[];
}

const M = processShared("world/worldTravel", () => ({
  cached: null as { key: Buffer; value: WorldTravel } | null,
}));

export async function getWorldTravel(): Promise<WorldTravel | null> {
  const w = await publicWorld();
  if (!w) return null;
  if (M.cached?.key === w.gz) return M.cached.value;
  const value = compute(w.index.players.map((p) => p.id), gunzipSync(w.gz), w.index.n, w.index.from, w.index.until);
  M.cached = { key: w.gz, value };
  return value;
}

const cellKey = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

interface CellAcc {
  t: number;
  sx: number;
  sz: number;
  n: number;
  days: Set<number>;
}
const addCell = (m: Map<string, CellAcc>, k: string, x: number, z: number, dt: number, day: number) => {
  let c = m.get(k);
  if (!c) m.set(k, (c = { t: 0, sx: 0, sz: 0, n: 0, days: new Set() }));
  c.t += dt;
  c.sx += x;
  c.sz += z;
  c.n++;
  c.days.add(day);
};

function compute(ids: string[], buf: Buffer, n: number, from: number, until: number): WorldTravel {
  // Spalten wie in lib/world/worldMap.ts: u32 t · i32 x · i32 z · i16 y · u16 VOD · u8 Spieler · u8 Dimension
  const ab = new Uint8Array(buf).buffer; // Kopie: eigener, ausgerichteter Speicher für die Spalten
  let o = 0;
  const col = <T>(C: new (b: ArrayBuffer, off: number, len: number) => T, w: number) => {
    const a = new C(ab, o, n);
    o += n * w;
    return a;
  };
  const t = col(Uint32Array, 4), x = col(Int32Array, 4), z = col(Int32Array, 4), y = col(Int16Array, 2), vod = col(Uint16Array, 2), pl = col(Uint8Array, 1), dim = col(Uint8Array, 1);

  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => pl[a] - pl[b] || t[a] - t[b]);
  const dt = new Float32Array(n);
  const acc = ids.map(() => ({
    secs: 0,
    dims: [0, 0, 0] as [number, number, number],
    heights: [0, 0, 0, 0] as [number, number, number, number],
    blocks: [0, 0, 0] as [number, number, number],
    days: new Set<number>(),
    cells: new Map<string, CellAcc>(),
    yHist: new Float64Array(Y_BINS),
    hourDims: new Float64Array(72),
    dayDims: new Map<number, [number, number, number]>(),
    bdays: new Set<number>(),
  }));
  for (let k = 0; k < order.length; k++) {
    const i = order[k], j = k ? order[k - 1] : -1, p = acc[pl[i]];
    const same = j >= 0 && pl[j] === pl[i] && vod[j] === vod[i];
    const gap = same ? t[i] - t[j] : Infinity;
    dt[i] = gap <= MAX_STEP ? gap : FIRST_STEP;
    const day = Math.floor(t[i] / 86_400);
    p.secs += dt[i];
    p.dims[dim[i]] += dt[i];
    p.days.add(day);
    p.hourDims[berlinHour(t[i]) * 3 + dim[i]] += dt[i];
    p.bdays.add(Math.floor((t[i] + berlinOff(t[i])) / 86_400));
    const dd = p.dayDims.get(day) ?? p.dayDims.set(day, [0, 0, 0]).get(day)!;
    dd[dim[i]] += dt[i];
    if (gap <= MAX_STEP && gap > 0 && dim[j] === dim[i]) {
      const s = Math.hypot(x[i] - x[j], z[i] - z[j]);
      if (s / gap <= MAX_SPEED) p.blocks[dim[i]] += s;
    }
    if (dim[i] === 0) {
      p.heights[band(y[i])] += dt[i];
      p.yHist[Math.min(Y_BINS - 1, Math.max(0, Math.floor((y[i] - Y_MIN) / Y_STEP)))] += dt[i];
      addCell(p.cells, cellKey(x[i], z[i]), x[i], z[i], dt[i], day);
    }
  }

  // Gemeinsame Orte: Rasterfelder, in denen viele Spieler je mindestens HOT_MIN waren
  const hotCount = new Map<string, { players: number; t: number; sx: number; sz: number; n: number }>();
  for (const p of acc)
    for (const [k, c] of p.cells) {
      let h = hotCount.get(k);
      if (!h) hotCount.set(k, (h = { players: 0, t: 0, sx: 0, sz: 0, n: 0 }));
      if (c.t >= HOT_MIN) h.players++;
      h.t += c.t;
      h.sx += c.sx;
      h.sz += c.sz;
      h.n += c.n;
    }
  const hot = new Set([...hotCount].filter(([, h]) => h.players >= HOT_PLAYERS).map(([k]) => k));
  const hotspots: Hotspot[] = [...hotCount]
    .filter(([k]) => hot.has(k))
    .map(([, h]) => ({ x: Math.round(h.sx / h.n), z: Math.round(h.sz / h.n), players: h.players, hours: h.t / 3600 }))
    .sort((a, b) => b.players - a.players || b.hours - a.hours);

  const day0 = Math.floor(from / 86_400);
  const nDays = Math.max(1, Math.floor(until / 86_400) - day0 + 1);
  const place = (k: string, c: CellAcc): Place => ({ x: Math.round(c.sx / c.n), z: Math.round(c.sz / c.n), hours: c.t / 3600, days: c.days.size, hot: hot.has(k) });
  const players: TravelPlayer[] = acc
    .map((p, i) => {
      const cells = [...p.cells].sort((a, b) => b[1].t - a[1].t);
      // Basis: kein gemeinsamer Ort, an den meisten Tagen, dann die meiste Zeit
      const cand = cells.filter(([k, c]) => !hot.has(k) && c.days.size >= BASE_DAYS && c.t >= BASE_MIN).sort((a, b) => b[1].days.size - a[1].days.size || b[1].t - a[1].t)[0];
      const base = cand ? place(cand[0], cand[1]) : null;
      const places = [...(cand ? [cand] : []), ...cells.filter((c) => c !== cand).slice(0, cand ? 4 : 5)].map(([k, c]) => place(k, c));
      return {
        id: ids[i],
        hours: p.secs / 3600,
        dims: p.dims.map((s) => s / 3600) as [number, number, number],
        heights: p.heights.map((s) => s / 3600) as [number, number, number, number],
        blocks: p.blocks.map(Math.round) as [number, number, number],
        days: p.days.size,
        base,
        places,
        yHist: [...p.yHist].map((v) => v / 3600),
        hourDims: [...p.hourDims].map((v) => v / 3600),
        dayDims: Array.from({ length: nDays * 3 }, (_, k) => (p.dayDims.get(day0 + Math.floor(k / 3))?.[k % 3] ?? 0) / 3600),
        far: new Array<number>(FAR_STEPS.length + 1).fill(0),
        berlinDays: [...p.bdays].sort((a, b) => a - b).map((d) => new Date(d * 86_400_000).toISOString().slice(0, 10)),
      };
    })
    .filter((p) => p.hours > 0)
    .sort((a, b) => b.hours - a.hours);
  // Entfernung von der Basis: zweiter Durchlauf über die Oberwelt-Punkte
  const byId = new Map(players.map((p) => [p.id, p]));
  for (let i = 0; i < n; i++) {
    if (dim[i] !== 0) continue;
    const p = byId.get(ids[pl[i]]);
    if (!p?.base) continue;
    const d = Math.hypot(x[i] - p.base.x, z[i] - p.base.z);
    let k = FAR_STEPS.findIndex((s) => d < s);
    if (k < 0) k = FAR_STEPS.length;
    p.far[k] += dt[i] / 3600;
  }

  // Treffen: je Punkt von a der zeitlich nächste passende Punkt von b (beide Listen nach Zeit sortiert)
  const byPlayer = new Map<number, number[]>();
  for (const i of order) {
    let l = byPlayer.get(pl[i]);
    if (!l) byPlayer.set(pl[i], (l = []));
    l.push(i);
  }
  const lower = (l: number[], v: number) => {
    let lo = 0, hi = l.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (t[l[m]] < v) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  const meets: Meet[] = [];
  const lists = [...byPlayer];
  for (let u = 0; u < lists.length; u++)
    for (let v = u + 1; v < lists.length; v++) {
      const [pa, la] = lists[u], [pb, lb] = lists[v];
      if (t[la[0]] > t[lb[lb.length - 1]] + MEET_SECONDS || t[lb[0]] > t[la[la.length - 1]] + MEET_SECONDS) continue;
      let secs = 0;
      const days = new Set<number>();
      // Zeit je Berliner Tag (ungefähr: Winterzeit), dazu ein Zeitpunkt des Tages
      const perDay = new Map<number, { s: number; t: number }>();
      const where = new Map<string, CellAcc & { dim: number }>();
      for (const i of la) {
        for (let m = lower(lb, t[i] - MEET_SECONDS); m < lb.length && t[lb[m]] <= t[i] + MEET_SECONDS; m++) {
          const j = lb[m];
          if (dim[j] !== dim[i] || Math.hypot(x[i] - x[j], z[i] - z[j]) > MEET_BLOCKS) continue;
          secs += dt[i];
          const day = Math.floor(t[i] / 86_400);
          days.add(day);
          const bd = Math.floor((t[i] + 3600) / 86_400);
          const pd = perDay.get(bd);
          if (pd) pd.s += dt[i];
          else perDay.set(bd, { s: dt[i], t: t[i] });
          const k = `${dim[i]}:${cellKey(x[i], z[i])}`;
          let c = where.get(k);
          if (!c) where.set(k, (c = { t: 0, sx: 0, sz: 0, n: 0, days: new Set(), dim: dim[i] }));
          c.t += dt[i];
          c.sx += x[i];
          c.sz += z[i];
          c.n++;
          break;
        }
      }
      if (!secs) continue;
      const top = [...where.values()].sort((a, b) => b.t - a.t)[0];
      const best = [...perDay.values()].sort((u, w) => w.s - u.s)[0];
      meets.push({ a: ids[pa], b: ids[pb], hours: secs / 3600, days: days.size, day: berlinDay(best.t * 1000), x: Math.round(top.sx / top.n), z: Math.round(top.sz / top.n), dim: top.dim });
    }
  meets.sort((a, b) => b.hours - a.hours);
  return { from, until, players, meets, hotspots };
}
