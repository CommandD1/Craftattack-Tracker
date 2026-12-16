import "server-only";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";
import type { TrackerState } from "../core/types";

/**
 * Twitch-Streamer-Regal („My Streamer Shelf“ auf der Kanal-Startseite): wen ein Streamer auf Twitch empfiehlt.
 * Schnappschüsse von Hand per scripts/twitch-shelf.mjs (Tabelle twitch_shelf); hier der neueste, auf Spieler
 * abgebildet. Das Regal pflegt der Streamer selbst (oder lässt Team-Mitglieder automatisch einsetzen).
 */

export interface Shelf {
  /** Zeitpunkt des Schnappschusses (ms), null = noch keiner */
  at: number | null;
  /** Spieler-ID → empfohlene Spieler (Reihenfolge wie im Regal), ohne Team-Mitglieder */
  recommends: Map<string, string[]>;
  /** Spieler-ID → Spieler, die ihn empfehlen (ohne Team-Mitglieder) */
  recommendedBy: Map<string, string[]>;
  /** Spieler-ID → empfohlene Spieler aus demselben Twitch-Team (oft Management, wenig aussagekräftig) */
  teamRecs: Map<string, string[]>;
  /** Spieler mit Regal (auch ohne Teilnehmer darin) */
  withShelf: Set<string>;
  /** Login → Anzahl Empfehlungen außerhalb der Teilnehmer (Gäste usw.) */
  others: Map<string, string[]>;
}

const swr = createSwrCache("twitch/shelf", { maxEntries: 2 });

async function loadRaw(): Promise<{ at: number | null; rows: { login: string; target: string; team: boolean }[] }> {
  const db = await getDb();
  try {
    const r = await db.query<{ at: Date; login: string; target: string; team: boolean }>(
      `SELECT at, login, target, team FROM twitch_shelf WHERE at = (SELECT max(at) FROM twitch_shelf) ORDER BY login, pos`,
    );
    return { at: r.rows[0]?.at.getTime() ?? null, rows: r.rows };
  } catch {
    return { at: null, rows: [] };
  }
}

export async function getShelf(state: TrackerState): Promise<Shelf> {
  const raw = await swr("shelf", 10 * 60_000, loadRaw);
  const byLogin = new Map<string, string>();
  for (const p of Object.values(state.players)) {
    if (p.twitchLogin) byLogin.set(p.twitchLogin.toLowerCase(), p.id);
  }
  const recommends = new Map<string, string[]>();
  const recommendedBy = new Map<string, string[]>();
  const teamRecs = new Map<string, string[]>();
  const withShelf = new Set<string>();
  const others = new Map<string, string[]>();
  for (const r of raw.rows) {
    const from = byLogin.get(r.login);
    const to = byLogin.get(r.target);
    if (from) withShelf.add(from);
    if (!to) {
      if (from) others.set(r.target, [...(others.get(r.target) ?? []), from]);
      continue;
    }
    if (!from || from === to) continue;
    if (r.team) {
      teamRecs.set(from, [...(teamRecs.get(from) ?? []), to]);
      continue;
    }
    recommends.set(from, [...(recommends.get(from) ?? []), to]);
    recommendedBy.set(to, [...(recommendedBy.get(to) ?? []), from]);
  }
  return { at: raw.at, recommends, recommendedBy, teamRecs, withShelf, others };
}

/** Anteil, mit dem eine Empfehlung im selben Twitch-Team zählt (Management setzt Kollegen oft automatisch ein) */
export const TEAM_SHELF_FACTOR = 0.2;

/** Paare aus dem Regal für das Netz: [a, b, a empfiehlt b, b empfiehlt a] mit a < b; 1 = eigene Wahl, TEAM_SHELF_FACTOR = Team */
export async function shelfPairs(state: TrackerState): Promise<[string, string, number, number][]> {
  const { recommends, teamRecs } = await getShelf(state);
  const m = new Map<string, [string, string, number, number]>();
  const add = (src: Map<string, string[]>, v: number) => {
    for (const [x, list] of src)
      for (const y of list) {
        const [a, b] = x < y ? [x, y] : [y, x];
        const k = `${a}|${b}`;
        const e = m.get(k) ?? m.set(k, [a, b, 0, 0]).get(k)!;
        if (x === a) e[2] = Math.max(e[2], v);
        else e[3] = Math.max(e[3], v);
      }
  };
  add(recommends, 1);
  add(teamRecs, TEAM_SHELF_FACTOR);
  return [...m.values()];
}
