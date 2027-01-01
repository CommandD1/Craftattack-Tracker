import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { connection } from "next/server";
import { REVIEW_DIR } from "../core/reviewDir";
import { processShared } from "@/lib/core/processShared";

/**
 * Weltkarte aus den gelesenen Minimap-Koordinaten (~/craftattack-stats/scripts/chat/export-worldmap.mjs).
 * Öffentlich ohne Verzögerung: Die Positionen waren im Stream zu sehen (bis 14.12.2026 erst nach 14 Tagen). Mit
 * `PUBLIC_DELAY_DAYS` > 0 ließe sich wieder verzögern.
 */
export interface WorldIndex {
  at: string;
  /** Anzahl Punkte */
  n: number;
  /** erster und letzter Punkt (Sekunden) */
  from: number;
  until: number;
  /** Punkte in Oberwelt, Nether, End */
  perDim: [number, number, number];
  players: { id: string; n: number }[];
  /** [VOD-ID, Beginn in Sekunden] */
  vods: [string, number][];
  /** Netherportale [Oberwelt x, z, Nether x, z, Durchgänge, Spieler], Endportale [x, z, Durchgänge, Spieler] (export-worldmap.mjs) */
  portals?: { nether: number[][]; end: number[][] };
}

export const PUBLIC_DELAY_DAYS = 0;
const INDEX = join(REVIEW_DIR, "weltkarte.json");
const POINTS = join(REVIEW_DIR, "weltkarte.bin.gz");

export async function loadWorldIndex(): Promise<WorldIndex | null> {
  try {
    return JSON.parse(await readFile(INDEX, "utf8")) as WorldIndex;
  } catch {
    return null;
  }
}

/** Die Punkte selbst, gzip; Aufbau siehe Export-Skript (Spalten t, x, z, y, vod, player, dim; 18 Byte je Punkt) */
export const readWorldPoints = () => readFile(POINTS).catch(() => null);

// Öffentliche Fassung: ein Eintrag, neu gebaut bei neuer Datei oder neuem Tag (Grenze rückt täglich weiter)
const M = processShared("world/worldMap", () => ({
  cached: null as { key: string; index: WorldIndex; gz: Buffer } | null,
}));

/** Punkte der öffentlichen Karte: alle, oder bei PUBLIC_DELAY_DAYS > 0 nur ältere (bis Mitternacht UTC des Stichtags) */
export async function publicWorld(): Promise<World | null> {
  await connection(); // hängt von der Uhrzeit ab: nur zur Anfrage, nie beim Build
  return worldNow();
}

export type World = { index: WorldIndex; gz: Buffer };

/** Stand der Punkte-Datei (ms, 0 = keine) */
export const worldVersion = () => stat(POINTS).then((s) => s.mtimeMs, () => 0);

/** Wie `publicWorld`, für Hintergrund-Jobs im Tracker (ohne Anfrage) */
export async function worldNow(): Promise<World | null> {
  const cut = PUBLIC_DELAY_DAYS > 0 ? Math.floor(Date.now() / 86_400_000 - PUBLIC_DELAY_DAYS) * 86_400 : Infinity;
  const mtime = await worldVersion();
  const key = `${mtime}:${cut}`;
  if (M.cached?.key === key) return M.cached;
  const [index, raw] = await Promise.all([loadWorldIndex(), readWorldPoints()]);
  if (!index || !raw) return null;
  const buf = gunzipSync(raw);
  const n = index.n;
  if (buf.length !== n * 18) return null;
  const cols = [4, 4, 4, 2, 2, 1, 1];
  const t = new Uint32Array(buf.buffer, buf.byteOffset, n);
  const keep: number[] = [];
  for (let i = 0; i < n; i++) if (t[i] < cut) keep.push(i);
  const m = keep.length;
  const out = Buffer.alloc(m * 18);
  let src = 0, dst = 0;
  for (const w of cols) {
    for (let j = 0; j < m; j++) buf.copy(out, dst + j * w, src + keep[j] * w, src + keep[j] * w + w);
    src += n * w;
    dst += m * w;
  }
  const pl = out.subarray(16 * m, 17 * m), dim = out.subarray(17 * m, 18 * m), tt = new Uint32Array(out.buffer, out.byteOffset, m);
  const perDim: [number, number, number] = [0, 0, 0];
  const per = new Array<number>(index.players.length).fill(0);
  let from = Infinity, until = 0;
  for (let j = 0; j < m; j++) {
    perDim[dim[j]]++;
    per[pl[j]]++;
    from = Math.min(from, tt[j]);
    until = Math.max(until, tt[j]);
  }
  M.cached = { key, index: { ...index, n: m, from, until, perDim, players: index.players.map((p, i) => ({ ...p, n: per[i] })) }, gz: gzipSync(out) };
  return M.cached;
}
