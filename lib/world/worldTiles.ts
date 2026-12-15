import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { REVIEW_DIR } from "../core/reviewDir";
import { processShared } from "@/lib/core/processShared";

/**
 * Rekonstruierte Oberwelt (Hintergrund der Weltkarte) aus ~/craftattack-stats/scripts/chat/export-welt.mjs:
 * REVIEW_DIR/welt/M.index.json und je Kachel welt/<Stufe>_<x>_<z>.png (Stufe 1: 512 Blöcke, Stufe 8: 4096 Blöcke je Kachel).
 * Dazu welt/waypoints.json: Waypoints der Spieler.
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
type Data = { one: string[]; eight: string[]; waypoints: WorldWaypoint[] };
const M = processShared("world/worldTiles", () => ({
  index: null as { mtime: number; data: Data | null } | null,
}));

const readJson = async <T>(name: string, fallback: T): Promise<T> => JSON.parse(await readFile(join(DIR, name), "utf8").catch(() => "null")) ?? fallback;

export async function loadWorldTiles(): Promise<Data | null> {
  const mtime = await stat(join(DIR, "M.index.json")).then((s) => s.mtimeMs, () => 0);
  if (M.index?.mtime !== mtime) {
    const idx = mtime ? await readJson<{ one: string[]; eight: string[] } | null>("M.index.json", null) : null;
    M.index = { mtime, data: idx && { ...idx, waypoints: await readJson<WorldWaypoint[]>("waypoints.json", []) } };
  }
  return M.index.data;
}

/** Eine Kachel; name = <Stufe>_<x>_<z> */
export async function readWorldTile(name: string): Promise<Buffer | null> {
  if (!/^(1|8)_-?\d{1,4}_-?\d{1,4}$/.test(name)) return null;
  return readFile(join(DIR, `${name}.png`)).catch(() => null);
}
