import { momentHref } from "@/lib/media/momentHref";
import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { getDb } from "../core/db";
import { isValidDay } from "../core/days";
import { REVIEW_DIR } from "../core/reviewDir";
import { processShared } from "@/lib/core/processShared";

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
  /** je Spieler: gezeigte Nachrichten, davon „liege wie“, Tage, aktivster Tag [Tag, Nachrichten], einige Nachrichten */
  players: Record<string, { n: number; liege: number; days: number; best: [string, number]; some: { t: number; x: string }[] }>;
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

// Ein Eintrag, neu gelesen, wenn sich die Datei ändert (Spielerseiten fragen oft)
const M = processShared("chat/ingameChat", () => ({
  index: null as { mtime: number; data: ChatIndex | null } | null,
}));
export async function loadChatIndex(): Promise<ChatIndex | null> {
  const mtime = await stat(join(DIR, "M.index.json")).then((s) => s.mtimeMs, () => 0);
  if (M.index?.mtime !== mtime) M.index = { mtime, data: await read<ChatIndex>("M.index.json") };
  return M.index.data;
}

/** Von diesen VODs die, die Twitch noch hat (der Tracker sieht vorhandene VODs mehrmals täglich; gelöscht wird nach 60 Tagen) */
async function aliveVods(ids: string[]): Promise<Set<string>> {
  const r = await (await getDb()).query<{ id: string }>(`select id from twitch_vods where id = any($1) and fetched_at > now() - interval '30 hours'`, [ids]);
  return new Set(r.rows.map((x) => x.id));
}

/** Je Liste von VOD-Stellen der erste Link, der noch geht; sind alle VODs weg, die erste Stelle über /moment (YouTube oder Clip) */
export async function vodLinks(spots: VodSpot[][]): Promise<({ href: string; by: string } | null)[]> {
  const alive = await aliveVods([...new Set(spots.flat().map((s) => s[0]))]);
  return spots.map((list) => {
    const s = list.find(([id]) => alive.has(id));
    if (s) return { href: `https://www.twitch.tv/videos/${s[0]}?t=${s[1]}s`, by: s[2] };
    const f = list.find(([id]) => !id.startsWith("live-"));
    return f ? { href: momentHref(f[0], f[1]), by: f[2] } : null;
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
