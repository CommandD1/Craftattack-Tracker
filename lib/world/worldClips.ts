import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { processShared } from "../core/processShared";
import { REVIEW_DIR } from "../core/reviewDir";

/**
 * Twitch-Clips auf der Weltkarte (review/weltkarte-clips.json aus ~/craftattack-stats/scripts/chat/export-clips.mjs):
 * Position im Clip abgelesen (e = 0) oder aus den Kartenpunkten davor/danach gemittelt (e = Unsicherheit in Blöcken).
 * Nur öffentliche Clip-Daten (ID, Titel, Aufrufe), keine Ersteller. Erst beim Einschalten der Ebene geladen.
 */
/** [ID, Spieler, Zeit s, x, z, Dimension, Unsicherheit, Aufrufe, Titel] */
export type ClipPin = [string, string, number, number, number, number, number, number, string];
export type ClipLayer = { made: string; clips: ClipPin[] };

const FILE = join(REVIEW_DIR, "weltkarte-clips.json");
// Eine Kopie (~0,5 MB) je Prozess, neu bei geänderter Datei
const M = processShared("world/clips", () => ({ cache: null as { mtime: number; data: ClipLayer | null } | null }));

export async function loadClipLayer(chosen: string[]): Promise<ClipLayer | null> {
  const mtime = await stat(FILE).then((s) => s.mtimeMs, () => 0);
  if (M.cache?.mtime !== mtime) {
    const data = mtime ? (JSON.parse(await readFile(FILE, "utf8").catch(() => "null")) as ClipLayer | null) : null;
    M.cache = { mtime, data };
  }
  const d = M.cache.data;
  if (!d) return null;
  if (!chosen.length) return d;
  const want = new Set(chosen);
  return { made: d.made, clips: d.clips.filter((c) => want.has(c[1])) };
}
