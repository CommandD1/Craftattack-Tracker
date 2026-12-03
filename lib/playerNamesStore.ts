import "server-only";
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { getDb } from "./db";
import { cleanMc, normName, type PersonRow, type PlayerNameEntry, type PlayerNames } from "./playerNames";

/**
 * Gepflegte Spitznamen und Abkürzungen der Teilnehmer: FACE_REVIEW_DIR/player-names.json (schreibt die Seite
 * /vorschau/<key>/namen). Gelesen von der Namenserkennung (lib/playerNames.ts) in der Fan-Suche (lib/youtubeFans.ts,
 * der Tracker setzt nach einer Änderung die Teilnehmer aller gespeicherten Fan-Titel neu) und der CA-Prüfung.
 */
const DIR = process.env.FACE_REVIEW_DIR ?? join(homedir(), "craftattack-stats", "review");
export const PLAYER_NAMES_FILE = join(DIR, "player-names.json");

export async function loadPlayerNames(): Promise<PlayerNames> {
  try {
    const raw = JSON.parse(await readFile(PLAYER_NAMES_FILE, "utf8")) as Record<string, Partial<PlayerNameEntry>>;
    const out: PlayerNames = {};
    for (const [id, e] of Object.entries(raw)) out[id] = { nick: e.nick ?? [], abbr: e.abbr ?? [], off: e.off ?? [], mc: e.mc ?? [] };
    return out;
  } catch {
    return {};
  }
}

/** Änderungszeit der Datei (ms) oder 0 */
export async function playerNamesMtime(): Promise<number> {
  try {
    return (await stat(PLAYER_NAMES_FILE)).mtimeMs;
  } catch {
    return 0;
  }
}

const clean = (l: unknown): string[] =>
  Array.isArray(l) ? [...new Set(l.filter((x): x is string => typeof x === "string").map((x) => normName(x)).filter((x): x is string => !!x))].slice(0, 30) : [];

let chain: Promise<unknown> = Promise.resolve();
/** Eintrag eines Spielers ersetzen (leer = löschen); gibt den gespeicherten Eintrag zurück */
export function savePlayerNames(id: string, value: { nick?: unknown; abbr?: unknown; off?: unknown; mc?: unknown }): Promise<PlayerNameEntry> {
  const run = chain.then(async () => {
    const all = await loadPlayerNames();
    const mc = Array.isArray(value.mc) ? [...new Set(value.mc.filter((x): x is string => typeof x === "string").map(cleanMc).filter((x): x is string => !!x))].slice(0, 5) : [];
    const e: PlayerNameEntry = { nick: clean(value.nick), abbr: clean(value.abbr), off: clean(value.off), mc };
    if (!e.nick.length && !e.abbr.length && !e.off.length && !mc.length) delete all[id];
    else all[id] = e;
    const sorted = Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)));
    const tmp = `${PLAYER_NAMES_FILE}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(sorted, null, 1));
    await rename(tmp, PLAYER_NAMES_FILE);
    return e;
  });
  chain = run.catch(() => {});
  return run;
}

export interface PersonInfo {
  id: string;
  /** Profilname auf craftattack.one */
  name: string;
  login: string | null;
  /** Ingame-Name (Minecraft), neuester aus dem Feed von craftattack.one; null = unbekannt */
  mc: string | null;
}
/** Teilnehmer mit Profilname, Twitch-Login und Ingame-Name (wie scripts/chat/lib.mjs roster() in ~/craftattack-stats) */
export async function loadPeople(): Promise<PersonInfo[]> {
  const db = await getDb();
  const { rows } = await db.query<PersonInfo>(
    `SELECT p.id, p.name, p.twitch_login AS login, f.mc
       FROM players p
       LEFT JOIN (SELECT DISTINCT ON (data->'player'->>'id') data->'player'->>'id' AS id, data->'player'->>'minecraft' AS mc
                    FROM feed_items WHERE data->'player'->>'minecraft' IS NOT NULL
                   ORDER BY data->'player'->>'id', at DESC) f ON f.id = p.id
      WHERE p.tracked_seconds > 0
      ORDER BY lower(p.name)`,
  );
  return rows;
}
export const personRows = (people: PersonInfo[]): PersonRow[] => people.map((p) => [p.id, p.name, p.login, p.mc]);
