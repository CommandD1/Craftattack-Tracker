import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getDb } from "../core/db";
import { isValidDay } from "../core/days";
import { REVIEW_DIR } from "../core/reviewDir";

/** VOD-Stelle: [VOD, Sekunde, Streamer] */
type VodSpot = [string, number, string];

/** Eintrag im Chat, wie ihn ~/craftattack-stats/scripts/chat/export-ingame-chat.mjs schreibt */
interface RawEntry {
  i: string;
  t: number;
  p: string;
  /** c = Nachricht, d = Tod, a = Fortschritt */
  k: "c" | "d" | "a";
  /** Nachricht, Fortschritt-ID oder Anzahl der Tode */
  x: string;
  v: VodSpot[];
  /** Nachricht ist „liege wie“ */
  l?: 1;
  /** i ist ein Ereignis des Trackers */
  e?: 1;
}

export interface ChatIndex {
  made: string;
  days: { day: string; n: number; players: number; deaths: number; advs: number; hours: number[] }[];
  liege: {
    n: number;
    players: number;
    share: number;
    waves: number;
    big: number;
    top: { p: string; n: number; share: number }[];
    first: { p: string; t: number; v: VodSpot[] }[];
    byDay: { day: string; n: number; all: number }[];
    byHour: { n: number; all: number }[];
    biggest: { t: number; until: number; es: { p: string; t: number }[]; v: VodSpot[] }[];
    leaves: { after: number; before: number };
  };
}

/** Eintrag mit höchstens einem VOD-Link (nur, wenn es das VOD noch gibt) */
export interface ChatEntry extends Omit<RawEntry, "v"> {
  href?: string;
  /** Streamer, in dessen VOD der Link führt */
  by?: string;
}

const DIR = join(REVIEW_DIR, "ingame-chat");
const read = async <T>(file: string): Promise<T | null> => {
  try {
    return JSON.parse(await readFile(join(DIR, file), "utf8")) as T;
  } catch {
    return null;
  }
};

export const loadChatIndex = () => read<ChatIndex>("index.json");

/** Von diesen VODs die, die Twitch noch hat (der Tracker sieht vorhandene VODs mehrmals täglich; gelöscht wird nach 60 Tagen) */
async function aliveVods(ids: string[]): Promise<Set<string>> {
  const r = await (await getDb()).query<{ id: string }>(`select id from twitch_vods where id = any($1) and fetched_at > now() - interval '30 hours'`, [ids]);
  return new Set(r.rows.map((x) => x.id));
}

/** Je Liste von VOD-Stellen der erste Link, der noch geht */
export async function vodLinks(spots: VodSpot[][]): Promise<({ href: string; by: string } | null)[]> {
  const alive = await aliveVods([...new Set(spots.flat().map((s) => s[0]))]);
  return spots.map((list) => {
    const s = list.find(([id]) => alive.has(id));
    return s ? { href: `https://www.twitch.tv/videos/${s[0]}?t=${s[1]}s`, by: s[2] } : null;
  });
}

export async function loadChatDay(day: unknown): Promise<ChatEntry[] | null> {
  if (!isValidDay(day)) return null;
  const raw = await read<RawEntry[]>(`${day}.json`);
  if (!raw) return null;
  const links = await vodLinks(raw.map((e) => e.v));
  return raw.map(({ v, ...e }, n) => {
    void v;
    return { ...e, ...links[n] };
  });
}
