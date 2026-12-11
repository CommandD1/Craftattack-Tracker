import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { REVIEW_DIR } from "../core/reviewDir";

/** Weltkarte aus den gelesenen Minimap-Koordinaten (~/craftattack-stats/scripts/chat/export-worldmap.mjs) */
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
}

export async function loadWorldIndex(): Promise<WorldIndex | null> {
  try {
    return JSON.parse(await readFile(join(REVIEW_DIR, "weltkarte.json"), "utf8")) as WorldIndex;
  } catch {
    return null;
  }
}

/** Die Punkte selbst, gzip; Aufbau siehe Export-Skript */
export const readWorldPoints = () => readFile(join(REVIEW_DIR, "weltkarte.bin.gz")).catch(() => null);
