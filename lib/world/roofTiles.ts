import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { REVIEW_DIR } from "../core/reviewDir";
import { processShared } from "@/lib/core/processShared";

/**
 * Netherdecke aus Minimap-Bildern (~/craftattack-stats/scripts/chat/export-decke.mjs): REVIEW_DIR/decke/index.json und je Kachel
 * decke/<Stufe>_<x>_<z>.png (Stufe 1: 512 Blöcke, 1 px/Block; Stufe 8: 4096 Blöcke), durchsichtig, wo kein Bild war.
 */
const DIR = join(REVIEW_DIR, "decke");
/** v = Stand des Exports (Teil der Kachel-Adressen) */
export type RoofTiles = { one: string[]; eight: string[]; v: number };
const M = processShared("world/roofTiles", () => ({ index: null as { mtime: number; data: RoofTiles | null } | null }));

export async function loadRoofTiles(): Promise<RoofTiles | null> {
  const mtime = await stat(join(DIR, "index.json")).then((s) => s.mtimeMs, () => 0);
  if (M.index?.mtime !== mtime) {
    const idx = mtime ? (JSON.parse(await readFile(join(DIR, "index.json"), "utf8").catch(() => "null")) as { one: string[]; eight: string[] } | null) : null;
    M.index = { mtime, data: idx && { one: idx.one, eight: idx.eight, v: Math.round(mtime / 1000) % 1e7 } };
  }
  return M.index.data;
}

/** Eine Kachel; name = <Stufe>_<x>_<z> */
export async function readRoofTile(name: string): Promise<Buffer | null> {
  if (!/^(1|8)_-?\d{1,4}_-?\d{1,4}$/.test(name)) return null;
  return readFile(join(DIR, `${name}.png`)).catch(() => null);
}
