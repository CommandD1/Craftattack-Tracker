import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { REVIEW_DIR } from "../core/reviewDir";

/**
 * Rekonstruierte Oberwelt (Hintergrund der Weltkarte) aus ~/craftattack-stats/scripts/chat/export-welt.mjs:
 * REVIEW_DIR/welt/index.json und je Kachel welt/<Stufe>_<x>_<z>.png (Stufe 1: 512 Blöcke, Stufe 8: 4096 Blöcke je Kachel).
 * Gebaut nur aus Bildern, die älter als 14 Tage waren.
 */
const DIR = join(REVIEW_DIR, "welt");
let index: { mtime: number; data: { one: string[]; eight: string[] } | null } | null = null;

export async function loadWorldTiles(): Promise<{ one: string[]; eight: string[] } | null> {
  const mtime = await stat(join(DIR, "index.json")).then((s) => s.mtimeMs, () => 0);
  if (index?.mtime !== mtime) index = { mtime, data: mtime ? (JSON.parse(await readFile(join(DIR, "index.json"), "utf8").catch(() => "null")) as { one: string[]; eight: string[] } | null) : null };
  return index.data;
}

/** Eine Kachel; name = <Stufe>_<x>_<z> */
export async function readWorldTile(name: string): Promise<Buffer | null> {
  if (!/^(1|8)_-?\d{1,4}_-?\d{1,4}$/.test(name)) return null;
  return readFile(join(DIR, `${name}.png`)).catch(() => null);
}
