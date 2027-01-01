import { REVIEW_DIR } from "../core/reviewDir";
import "server-only";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { jsonStore } from "../core/jsonStore";

const DAYS = join(REVIEW_DIR, "voice-days");
const FIXES = join(REVIEW_DIR, "voice-fixes.json");

/** Langer Konflikt (ab 15 min, Export stündlich): strittige Spieler, Minuten ab 06:00, weitere Beteiligte */
export type VoiceLongConflict = { p: string[]; a: number; b: number; with: string[] };
export type VoiceDayInfo = { day: string; frames: number; withGroup: number; streamers?: number; heads?: number; open?: number; long?: VoiceLongConflict[] };
export type VoiceIndex = { made: string; days: VoiceDayInfo[]; players: Record<string, { name: string; face: string | null }> };
/** Kopf in einer Liste: [Spieler-ID | null, Art p/i/o/j/x, 0 | 1 = von Hand | 2 = per Mehrheit der anderen Streamer korrigiert] */
export type VoiceHead = [string | null, "p" | "i" | "o" | "j" | "x", 0 | 1 | 2];
/** Abschnitt: [von s, bis s, Liste (-1 = keine), VOD, erstes Segment, größte Abweichung je Platz, Gesichts-ID je Platz] */
export type VoiceRun = [number, number, number, string, number, number[], (number | null)[]];
export type VoiceDay = { day: string; start: number; made: string; lists: VoiceHead[][]; streamers: Record<string, VoiceRun[]>; fixes: string[] };
/** Gesicht eines unbekannten Kopfs: [8×8 RGB base64, Gesichtsgruppe, Status, Spieler] */
export type VoiceFaces = Record<string, [string, number | null, string | null, string | null]>;

export type VoiceFix = {
  id: string;
  day: string;
  streamer: string;
  /** Zeitraum in ms */
  from: number;
  until: number;
  /** run = nur dieser Platz in diesem Abschnitt, day = alle Sichtungen dieses Kopfs beim Streamer an dem Tag */
  scope: "run" | "day";
  slot: number;
  was: { i: string | null; u: number | null };
  /** Spieler-ID, "-" = kein Kopf, "?" = fremd */
  to: string;
  at: string;
};

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (d: unknown): d is string => typeof d === "string" && DAY_RE.test(d);

export async function loadVoiceIndex(): Promise<VoiceIndex | null> {
  try {
    return JSON.parse(await readFile(join(DAYS, "index.json"), "utf8")) as VoiceIndex;
  } catch {
    return null;
  }
}

/** Rohdatei eines Tages (<tag>.json oder <tag>-faces.json) als Text, ohne sie zu parsen */
export async function readVoiceDayFile(day: string, faces: boolean): Promise<string | null> {
  if (!isDay(day)) return null;
  try {
    return await readFile(join(DAYS, `${day}${faces ? "-faces" : ""}.json`), "utf8");
  } catch {
    return null;
  }
}

const fixStore = jsonStore<VoiceFix[]>(
  FIXES,
  (raw) => {
    if (!Array.isArray(raw)) throw new Error("keine JSON-Liste");
    return raw as VoiceFix[];
  },
  () => [],
);
export const loadVoiceFixes = fixStore.read;

export const addVoiceFix = (fix: Omit<VoiceFix, "id" | "at">) => fixStore.update((all) => [...all, { ...fix, id: randomUUID().slice(0, 8), at: new Date().toISOString() }]);
export const removeVoiceFix = (id: string) => fixStore.update((all) => all.filter((f) => f.id !== id));
