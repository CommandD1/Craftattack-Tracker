import { REVIEW_DIR } from "../core/reviewDir";
import "server-only";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { asRecord, jsonStore } from "../core/jsonStore";
import { getDb } from "../core/db";
import { cleanMc, normName, type PersonRow, type PlayerNameEntry, type PlayerNames } from "./playerNames";

export const PLAYER_NAMES_FILE = join(REVIEW_DIR, "player-names.json");

const store = jsonStore<PlayerNames>(
  PLAYER_NAMES_FILE,
  (raw) => {
    const out: PlayerNames = {};
    for (const [id, e] of Object.entries(asRecord<Partial<PlayerNameEntry>>(raw))) out[id] = { nick: e.nick ?? [], abbr: e.abbr ?? [], off: e.off ?? [], mc: e.mc ?? [] };
    return out;
  },
  () => ({}),
);
export const loadPlayerNames = store.read;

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

/** Eintrag eines Spielers ersetzen (leer = löschen); gibt den gespeicherten Eintrag zurück */
export async function savePlayerNames(id: string, value: { nick?: unknown; abbr?: unknown; off?: unknown; mc?: unknown }): Promise<PlayerNameEntry> {
  const mc = Array.isArray(value.mc) ? [...new Set(value.mc.filter((x): x is string => typeof x === "string").map(cleanMc).filter((x): x is string => !!x))].slice(0, 5) : [];
  const e: PlayerNameEntry = { nick: clean(value.nick), abbr: clean(value.abbr), off: clean(value.off), mc };
  await store.update((all) => {
    if (!e.nick.length && !e.abbr.length && !e.off.length && !mc.length) delete all[id];
    else all[id] = e;
    return Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)));
  });
  return e;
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
