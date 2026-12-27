import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { REVIEW_DIR } from "../core/reviewDir";
import { processShared } from "@/lib/core/processShared";

/**
 * Rekonstruierte Oberwelt (Hintergrund der Weltkarte) aus ~/craftattack-stats/scripts/chat/export-welt.mjs:
 * REVIEW_DIR/welt/index.json und je Kachel welt/<Stufe>_<x>_<z>.png (Stufe 1: 512 Blöcke, Stufe 8: 4096 Blöcke je Kachel).
 * Dazu welt/waypoints.json: Waypoints der Spieler; welt/vorkarte.png + .json: Karte vom Start (Bauplatz-Karte 10.10. ohne Linien,
 * 1 Bildpunkt = s Blöcke, linke obere Ecke bei x/z) als Grund unter den Kacheln, wo die Minimaps nichts zeigen.
 */
const DIR = join(REVIEW_DIR, "welt");
export interface WorldWaypoint {
  p: string;
  x: number;
  z: number;
  n: number;
  c: string;
  from: string;
  to: string;
}
export type WorldUnder = { x: number; z: number; s: number };
/** v = Stand des Exports (Teil der Kachel-Adressen, damit Browser nach einem neuen Export nicht alte Kacheln zeigen) */
type Data = { one: string[]; eight: string[]; waypoints: WorldWaypoint[]; under: WorldUnder | null; v: number };
const M = processShared("world/worldTiles", () => ({
  index: null as { mtime: number; data: Data | null } | null,
}));

const readJson = async <T>(name: string, fallback: T): Promise<T> => JSON.parse(await readFile(join(DIR, name), "utf8").catch(() => "null")) ?? fallback;

export async function loadWorldTiles(): Promise<Data | null> {
  // Kacheln und Karte vom Start zählen beide (der Welt-Export tauscht den ganzen Ordner)
  const at = (f: string) => stat(join(DIR, f)).then((s) => s.mtimeMs, () => 0);
  const [mi, mu] = await Promise.all([at("index.json"), at("vorkarte.json")]);
  const mtime = mi && mi + mu;
  if (M.index?.mtime !== mtime) {
    const idx = mtime ? await readJson<{ one: string[]; eight: string[] } | null>("index.json", null) : null;
    const under = await readJson<WorldUnder | null>("vorkarte.json", null);
    M.index = { mtime, data: idx && { ...idx, v: Math.round(mtime / 1000) % 1e7, waypoints: await readJson<WorldWaypoint[]>("waypoints.json", []), under: under && { x: under.x, z: under.z, s: under.s } } };
  }
  return M.index.data;
}

/** Eine Kachel; name = <Stufe>_<x>_<z> */
export async function readWorldTile(name: string): Promise<Buffer | null> {
  if (name !== "vorkarte" && !/^(1|8)_-?\d{1,4}_-?\d{1,4}$/.test(name)) return null;
  return readFile(join(DIR, `${name}.png`)).catch(() => null);
}
