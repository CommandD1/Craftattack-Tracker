import "server-only";
import { gunzipSync } from "node:zlib";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";
import { publicWorld } from "./worldMap";
import { TOUR } from "./serverTour";
import { getWorldTravel } from "./worldTravel";

/**
 * Markierungen auf der Weltkarte: Tode (Ort = letzte gelesene Position des Spielers kurz davor) und Basen (aus
 * /unterwegs: Ort an den meisten Tagen, kein gemeinsamer Ort wie der Spawn).
 */

/** Position höchstens so lange vor dem Tod (Sekunden); die Koordinaten werden etwa jede Minute gelesen */
const BEFORE = 150;
/** … oder so kurz danach (Zeit des Tods aus dem Feed ist auf einige Sekunden genau) */
const AFTER = 20;
/** Tod ohne Nachricht so nah an einem mit Nachricht: derselbe */
const DUP_S = 5 * 60;

export interface DeathMark {
  /** Ereignis-ID (/ereignis/…) */
  id: string;
  p: string;
  x: number;
  y: number;
  z: number;
  dim: number;
  /** Sekunden */
  t: number;
  text: string;
}
export interface BaseMark {
  p: string;
  x: number;
  z: number;
  /** Beobachtete Zeit an der Basis (nur wenn die Positionen sie bestätigen) */
  hours: number | null;
  days: number | null;
  /** tour = Marker auf Gustafs Karte (Servertour 12.11.), pos = nur aus den Positionen */
  src: "tour" | "pos";
  note?: string;
}

/** Berechnete Basis so nah am Marker der Servertour: dieselbe (Zeit und Tage gelten für den Marker) */
const SAME_BASE = 150;

/**
 * Basen: Marker der Servertour (sichere Zuordnung, je Spieler der erste) vor der berechneten Basis – die liegt sonst
 * mitunter bei einem Nachbarn, den der Spieler oft besucht. Spieler ohne Marker behalten die berechnete.
 */
export function mergeBases(computed: { p: string; x: number; z: number; hours: number; days: number }[]): BaseMark[] {
  const tour = new Map<string, BaseMark>();
  for (const [, , x, z, p, sure, , note] of TOUR) if (p && sure === 2 && !tour.has(p)) tour.set(p, { p, x, z, hours: null, days: null, src: "tour", note });
  const out: BaseMark[] = [];
  for (const c of computed) {
    const t = tour.get(c.p);
    if (!t) out.push({ ...c, src: "pos" });
    else if (Math.hypot(c.x - t.x, c.z - t.z) <= SAME_BASE) Object.assign(t, { hours: c.hours, days: c.days });
  }
  return [...tour.values(), ...out];
}
export interface WorldMarks {
  deaths: DeathMark[];
  bases: BaseMark[];
}

const swr = createSwrCache("world/marks", { maxEntries: 2 });

export async function getWorldMarks(): Promise<WorldMarks | null> {
  const w = await publicWorld();
  if (!w) return null;
  const travel = await getWorldTravel();
  return swr("marks", 10 * 60_000, async () => {
    const db = await getDb();
    const rows = (
      await db.query<{ id: string; player: string; t: number; text: string | null }>(
        `SELECT e.id, e.player, extract(epoch FROM coalesce((e.meta->>'feedAt')::timestamptz,
                  (SELECT v.created_at + make_interval(secs => (e.meta->>'vodOffset')::float8) FROM twitch_vods v WHERE v.id = e.meta->>'vodId'), e.at))::float8 AS t,
                e.meta->>'deathMessage' AS text
           FROM events e WHERE e.type = 'death' AND e.player IS NOT NULL`,
      )
    ).rows;
    return { deaths: locate(rows, w.index.players.map((p) => p.id), gunzipSync(w.gz), w.index.n), bases: mergeBases((travel?.players ?? []).flatMap((p) => (p.base ? [{ p: p.id, x: p.base.x, z: p.base.z, hours: p.base.hours, days: p.base.days }] : []))) };
  });
}

function locate(rows: { id: string; player: string; t: number; text: string | null }[], ids: string[], buf: Buffer, n: number): DeathMark[] {
  // Spalten wie in lib/world/worldMap.ts: u32 t · i32 x · i32 z · i16 y · u16 VOD · u8 Spieler · u8 Dimension
  const ab = new Uint8Array(buf).buffer;
  const t = new Uint32Array(ab, 0, n), x = new Int32Array(ab, 4 * n, n), z = new Int32Array(ab, 8 * n, n), y = new Int16Array(ab, 12 * n, n);
  const pl = new Uint8Array(ab, 16 * n, n), dim = new Uint8Array(ab, 17 * n, n);
  const byPlayer = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const id = ids[pl[i]];
    let l = byPlayer.get(id);
    if (!l) byPlayer.set(id, (l = []));
    l.push(i);
  }
  for (const l of byPlayer.values()) l.sort((a, b) => t[a] - t[b]);
  // Tode ohne Nachricht kommen aus dem Zähler der Statistik; meist gibt es denselben Tod auch aus Feed oder Chat mit
  // Nachricht – dann nur diesen
  const withMsg = new Map<string, number[]>();
  for (const r of rows) if (r.text) (withMsg.get(r.player) ?? withMsg.set(r.player, []).get(r.player)!).push(r.t);
  const twin = (r: { player: string; t: number }) => withMsg.get(r.player)?.some((x) => Math.abs(x - r.t) <= DUP_S) ?? false;
  const out: DeathMark[] = [];
  for (const r of rows) {
    if (!r.text && twin(r)) continue;
    const l = byPlayer.get(r.player);
    if (!l || !Number.isFinite(r.t)) continue;
    // letzter Punkt bis t + AFTER
    let lo = 0, hi = l.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (t[l[m]] <= r.t + AFTER) lo = m + 1;
      else hi = m;
    }
    const i = lo > 0 ? l[lo - 1] : -1;
    if (i < 0 || t[i] < r.t - BEFORE) continue;
    out.push({ id: r.id, p: r.player, x: x[i], y: y[i], z: z[i], dim: dim[i], t: Math.round(r.t), text: r.text ?? "" });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Ort eines Tods (für die Ereignisseite), oder null */
export async function getDeathMark(id: string): Promise<DeathMark | null> {
  return (await getWorldMarks())?.deaths.find((d) => d.id === id) ?? null;
}
