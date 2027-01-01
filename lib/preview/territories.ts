import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { REVIEW_DIR } from "../core/reviewDir";
import { processShared } from "@/lib/core/processShared";

/**
 * Gebiete der Spieler (Ebene der Weltkarte, /weltkarte?ebene=gebiete) aus ~/craftattack-stats/scripts/orte/export-gebiete.py → REVIEW_DIR/gebiete.json.
 * Gebiet = 64er-Felder, in denen ein Spieler an ≥ 2 Tagen verweilt (Minimap-Koordinaten, keine Durchreise) und die Mehrheit stellt.
 * Bauplätze = vor dem Start (10.10.) auf der Karte eingezeichnete Wunschgebiete, aus einem Stream-Bild auf Weltkoordinaten gelegt;
 * Umriss als Zeilen-Läufe im Bild (r = [v, u0, u1, …], Welt x = (u − ox)·s, z = (v − oy)·s), x0…z1 = umgebendes Rechteck.
 */
export type Claim = { n: string; r: number[]; x0: number; z0: number; x1: number; z1: number; who: string[]; real: [string, number, number][] };
export type TerritoryData = {
  cell: number;
  cells: [number, number, string][];
  regions: { p: string; x: number; z: number; n: number; pts: number; days: number; w: [string, number][] }[];
  viertel: [string, number, number, number, number][];
  places: [string, number, number, string][];
  geo: { s: number; ox: number; oy: number };
  claims: Claim[];
};

const FILE = join(REVIEW_DIR, "gebiete.json");
const M = processShared("preview/territories", () => ({ cache: null as { mtime: number; data: TerritoryData | null } | null }));

/** Stand der Gebiete (ms, 0 = keine Datei) */
export const territoriesAt = () => stat(FILE).then((s) => s.mtimeMs, () => 0);

export async function loadTerritories(): Promise<TerritoryData | null> {
  const mtime = await territoriesAt();
  if (M.cache?.mtime !== mtime) {
    const data = mtime ? (JSON.parse(await readFile(FILE, "utf8").catch(() => "null")) as TerritoryData | null) : null;
    M.cache = { mtime, data };
  }
  return M.cache.data;
}
